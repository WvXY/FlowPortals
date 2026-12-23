"""Headless editor model. Public coordinates are metres, with Y increasing down."""

import json
from collections import defaultdict
from itertools import combinations, pairwise
from math import dist, fsum, isfinite
from pathlib import Path

import numpy as np

from e_setup import build_layout, create_door_system, load_case
from g_primitives import Point
from o_loss_func import evaluate_flow, traffic_loss_func
from o_optimizer import (
    DEFAULT_DIFFERENCE,
    DEFAULT_RATE,
    METHODS,
    make_optimizer,
)
from s_door_component import DoorComponent
from s_door_system import DoorSystem
from s_ecs import ECS
from u_obj_loader import UObjData, _indices

# Select shipped templates by identifier, never by a path supplied by a client.
_EXAMPLES = {
    file.stem: file
    for file in (Path(__file__).resolve().parent / "examples").glob("*.json")
    if file.is_file() and not file.is_symlink()
}
_MAX_WALLS = 128
_MAX_ROOMS = 32
_MAX_DOORS = 32
_MIN_DOOR_GAP = 0.2  # metres of solid wall between nominal openings
_SETTINGS = {
    # Default, minimum, maximum
    "iterations": (200, 1, 1000),
    "samples": (100, 2, 1000),
    "seed": (0, 0, 99999),
    "sigma": (0.05, 0.001, 0.2),
    "decay": (0.99, 0.9, 1),
    "temperature": (0.01, 0.0001, 1),
    "cooling": (0.99, 0.9, 1),
    "learning_rate": (DEFAULT_RATE, 0.0001, 1),
    "difference_step": (DEFAULT_DIFFERENCE, 0.000001, 0.1),
}


def _number(value, field, low=-1e6, high=1e6):
    if type(value) not in (float, int) or not low <= value <= high:
        raise ValueError(f"{field} must be a number from {low} to {high}.")
    return value


def _options(settings):
    if settings is None:
        settings = {}
    allowed = _SETTINGS.keys() | {"method"}
    if not isinstance(settings, dict) or not settings.keys() <= allowed:
        raise ValueError("Invalid optimizer settings.")
    method = settings.get("method", "mcmc")
    if method not in METHODS:
        raise ValueError("Choose mcmc, gd or adam.")
    options = {"method": method}
    for key, (default, low, high) in _SETTINGS.items():
        value = _number(settings.get(key, default), key, low, high)
        if isinstance(default, int) and type(value) is not int:
            raise ValueError(f"{key} must be a whole number.")
        options[key] = value
    return options


def _name(value):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 120:
        raise ValueError("Names must contain 1–120 characters.")
    return value.strip()


def _items(values, field, limit):
    if not isinstance(values, (tuple, list)) or len(values) > limit:
        raise ValueError(f"Expected a list of up to {limit} {field}.")
    return values


def _point(value):
    if not isinstance(value, (tuple, list)) or len(value) != 2:
        raise ValueError("Use two coordinates [x, y] for each point.")
    return tuple(round(_number(n, "Coordinate"), 8) for n in value)


def import_obj(text, name):
    """Read an in-memory Wavefront line drawing, without loading referenced files."""
    if not isinstance(text, str) or len(text) > 262144:
        raise ValueError("Supply OBJ text up to 256 KiB.")
    vertices, edges = [], []
    for line, raw in enumerate(text.splitlines(), start=1):
        fields = raw.partition("#")[0].split()
        if not fields:
            continue
        kind, *args = fields
        if kind == "v":
            if len(args) < 3 or len(vertices) >= 512:
                raise ValueError(
                    "Use up to 512 OBJ vertices with XYZ coordinates."
                )
            try:
                vertices.append(
                    [_number(float(x), "Coordinate") for x in args[:3]]
                )
            except ValueError as exc:
                raise ValueError(f"Invalid OBJ vertex on line {line}.") from exc
        elif kind == "l":
            if len(args) < 2 or len(edges) + len(args) - 1 > _MAX_WALLS:
                raise ValueError(
                    f"Use OBJ lines with up to {_MAX_WALLS} walls in total."
                )
            try:
                edges.extend(pairwise(_indices(args, len(vertices))))
            except ValueError as exc:
                raise ValueError(f"Invalid OBJ index on line {line}.") from exc
    if len(edges) < 3:
        raise ValueError(
            "Include vertices (v) and lines (l) forming a closed boundary."
        )
    dx, dy, dz = np.ptp(vertices, axis=0)
    if min(dy, dz) > 1e-7:
        raise ValueError("OBJ walls must be flat in the XZ or XY plane.")
    points = [[x, z if dz > dy else y] for x, y, z in vertices]
    if (
        not dx
        or not max(dy, dz)
        or any(points[a] == points[b] for a, b in edges)
    ):
        raise ValueError("Draw a closed plan with no zero-length walls.")
    return {
        "name": _name(name),
        "walls": [[points[a], points[b]] for a, b in edges],
    }


def example(index):
    """Load a fresh editable template or project a configured benchmark case."""
    if isinstance(index, str) and index in _EXAMPLES:
        return json.loads(_EXAMPLES[index].read_text(encoding="utf-8"))
    if type(index) is not int or index not in range(3):
        raise ValueError("Choose a plan from the examples gallery.")
    layout, config = load_case(index)
    points = np.array([vertex.xy for vertex in layout.verts])
    scale = 14 / np.ptp(points, axis=0).max()
    origin = [points[:, 0].min(), points[:, 1].max()]

    def screen(xy):
        return ((xy - origin) * [scale, -scale]).round(8).tolist()

    walls = [
        [screen(e.ori.xy), screen(e.to.xy)]
        for e in sorted(layout.get_block_edges(), key=lambda e: e.eid)
        if e.is_outer or e.eid < e.twin.eid
    ]
    system = create_door_system(layout, config)
    plan = {"name": config.file_name, "walls": walls, "doors": []}
    for door in system.ecs.doors.values():
        at = screen(system.ratio_to_xy(door, door.ratio))
        if door.need_optimization:
            plan["doors"].append({"at": at, "width": float(door.d_len * scale)})
        else:
            plan["entrance"] = at
    return plan


def _cross(a, b, p):
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])


def _walls(raw):
    """Build a planar graph before CDT: shared vertices, no overlapping constraints."""
    cuts = {}
    for wall in _items(raw, "walls", _MAX_WALLS):
        if not isinstance(wall, (tuple, list)) or len(wall) != 2:
            raise ValueError("Each wall needs a start and an end point.")
        a, b = sorted(map(_point, wall))
        if dist(a, b) < 1e-4:
            raise ValueError("Remove zero-length walls.")
        cuts[a, b] = {a, b}

    for (a, b), (c, d) in combinations(cuts, 2):
        # Endpoints on another wall include T joints and collinear overlaps.
        for p, q, r in ((a, b, c), (a, b, d), (c, d, a), (c, d, b)):
            if p < r < q and abs(_cross(p, q, r)) <= 1e-7 * dist(p, q):
                cuts[p, q].add(r)
        u, v = _cross(a, b, c), _cross(a, b, d)
        s, t = _cross(c, d, a), _cross(c, d, b)
        if u * v < 0 and s * t < 0 and not cuts[a, b].intersection(cuts[c, d]):
            joint = tuple(
                round(x + s / (s - t) * (y - x), 8) for x, y in zip(a, b)
            )
            cuts[a, b].add(joint)
            cuts[c, d].add(joint)

    # Merge degree-two collinear vertices left by erasing a partition.
    graph = defaultdict(set)
    for points in cuts.values():
        for a, b in pairwise(sorted(points)):
            graph[a].add(b)
            graph[b].add(a)
    for p in list(graph):
        if len(graph[p]) == 2:
            a, b = graph[p]
            if abs(_cross(a, b, p)) <= 1e-7 * dist(a, b):
                graph[a].remove(p)
                graph[b].remove(p)
                graph[a].add(b)
                graph[b].add(a)
                del graph[p]
    segments = sorted((a, b) for a in graph for b in graph[a] if a < b)
    if not 3 <= len(segments) <= _MAX_WALLS:
        raise ValueError(
            f"Use a closed plan with 3–{_MAX_WALLS} wall segments."
        )
    if any(dist(a, b) < 1e-4 for a, b in combinations(graph, 2)):
        raise ValueError("Two wall joints are too close together.")
    return segments


class _Floor:
    """Keep the editable wall geometry separate from temporary door cuts."""

    def __init__(self, raw_walls):
        segments = _walls(raw_walls)
        vertices = sorted({p for segment in segments for p in segment})
        ids = {p: i for i, p in enumerate(vertices)}
        indices = [(ids[a], ids[b]) for a, b in segments]
        coords = np.array(vertices, dtype=float)
        self.scale = float(np.ptp(coords, axis=0).max())
        self.origin = np.array([coords[:, 0].min(), coords[:, 1].max()])
        if self.scale > 1000:
            raise ValueError("The plan must be at most 1000 m across.")
        if (
            max(abs(_cross(vertices[0], vertices[-1], p)) for p in vertices)
            < 1e-7
        ):
            raise ValueError("Draw a closed boundary with a nonzero area.")
        try:
            self.layout = build_layout(UObjData(self.normal(coords), indices))
        except RuntimeError as exc:
            raise ValueError(
                "Check the boundary for overlapping walls or gaps."
            ) from exc
        if len(self.layout.rooms) > _MAX_ROOMS:
            raise ValueError(f"Use at most {_MAX_ROOMS} rooms.")
        blocked = {
            (e.ori.vid, e.to.vid): e for e in self.layout.get_block_edges()
        }
        self.edges = [
            blocked.get((a, b)) or blocked.get((b, a)) for a, b in indices
        ]
        if not self.layout.rooms or None in self.edges:
            raise ValueError(
                "Close the outer boundary and keep all partitions inside."
            )
        self.walls = []
        for (a, b), e in zip(segments, self.edges):
            wall = {"a": list(a), "b": list(b), "rooms": [e.face.room.rid]}
            if e.is_outer:
                dx, dy = e.get_dir()
                wall["inward"] = [-float(dy), -float(dx)]
            else:
                wall["rooms"].append(e.twin.face.room.rid)
            self.walls.append(wall)

    def normal(self, xy):
        return (xy - self.origin) / [self.scale, -self.scale]

    def screen(self, xy):
        return (self.origin + xy * [self.scale, -self.scale]).round(8).tolist()

    def rooms(self, labels):
        names = {}
        for label in _items(
            [] if labels is None else labels, "labels", _MAX_ROOMS
        ):
            if label is None:
                continue
            if not isinstance(label, dict) or "at" not in label:
                raise ValueError("Each label needs a position.")
            at = _point(label["at"])
            # A new wall may pass through a previous label. Don't attach it
            # to an arbitrary side of that wall or leave text on the divider.
            point = self.normal(at)
            face = self.layout.get_point_inside_face(Point(point))
            if not face or any(
                e.is_blocked and abs(_cross(e.ori.xy, e.to.xy, point)) < 1e-12
                for e in face.edges
            ):
                continue
            name = label.get("name")
            if name is None:
                name = f"Room {face.room.rid + 1}"
            names.setdefault(face.room, (list(at), _name(name)))
        rooms = []
        for room in sorted(self.layout.rooms, key=lambda r: r.rid):
            faces = sorted(room.faces, key=lambda f: f.fid)
            if room in names:
                at, name = names[room]
            else:
                center = Point(room.get_center())
                if not any(
                    self.layout.is_inside_face(center, face) for face in faces
                ):
                    center.xy = max(faces, key=lambda f: f.area).center
                at, name = self.screen(center.xy), f"Room {room.rid + 1}"
            rooms.append(
                {
                    "id": room.rid,
                    "name": name,
                    "at": at,
                    "area": fsum(f.area for f in faces) * self.scale**2,
                    "triangles": [
                        [self.screen(v.xy) for v in f.verts] for f in faces
                    ],
                }
            )
        return rooms

    def snap(self, at, width=0):
        """Project onto the nearest valid part of a wall, allowing 3 cm of error."""
        p = self.normal(_point(at))
        best, match = float("inf"), None
        for edge in self.edges:
            if width and (
                edge.is_outer or edge.face.room is edge.twin.face.room
            ):
                continue
            if not width and not edge.is_outer:
                continue
            length = edge.get_length()
            if length <= width + 1e-10:
                continue
            margin = width / (2 * length)
            ratio = (p - edge.ori.xy) @ edge.get_dir() / length
            ratio = min(max(ratio, margin), 1 - margin)
            gap = dist(p, edge.ori.xy + edge.get_dir() * ratio * length)
            if gap < best:
                best, match = gap, (edge, ratio)
        return match if best * self.scale <= 0.03 else None


def _doors(floor, system, raw, entrance, connect):
    # Components joined by doors (distinct from rooms that merely share a wall).
    group = {r: r.rid for r in floor.layout.rooms}
    doors = []

    def add(edge, ratio, width, hinge=1, swing=1):
        left, right = edge.face.room, edge.twin.face.room
        if len(doors) >= _MAX_DOORS:
            raise ValueError(f"Use at most {_MAX_DOORS} doors.")
        before, after = group[right], group[left]
        for room, component in group.items():
            if component == before:
                group[room] = after
        door = DoorComponent(left, right, width / floor.scale)
        door.bind_edge, door.ratio, door.e_len = edge, ratio, edge.get_length()
        system.ecs.add_door_component(door)
        doors.append({"width": width, "hinge": hinge, "swing": swing})

    for spec in _items(raw, "doors", _MAX_DOORS):
        if not isinstance(spec, dict) or "at" not in spec:
            raise ValueError("Each door needs a position.")
        width = _number(spec.get("width", 0.9), "Door width", 0.05, 100)
        signs = [spec.get(key, 1) for key in ("hinge", "swing")]
        if any(type(n) is not int or n not in (-1, 1) for n in signs):
            raise ValueError("Door hinge and swing must be 1 or -1.")
        match = floor.snap(spec["at"], width / floor.scale)
        if match:
            add(*match, width, *signs)
        elif not connect:
            raise ValueError(
                "Place the door on a shared wall with room for its width."
            )
    if connect:
        for edge in sorted(floor.edges, key=lambda e: -e.get_length()):
            if (
                edge.is_inner
                and group[edge.face.room] != group[edge.twin.face.room]
            ):
                width = min(0.9, float(edge.get_length() * floor.scale * 0.8))
                if width >= 0.05:
                    add(edge, 0.5, width)
        if entrance is None:
            edge = max(
                floor.layout.get_outer_walls(), key=lambda e: e.get_length()
            )
            entrance = floor.screen(edge.get_mid())
    if entrance is not None:
        match = floor.snap(entrance)
        if not match:
            raise ValueError("Place the entrance on an exterior wall.")
        edge, ratio = match
        fixed = DoorComponent(None, None)
        fixed.need_optimization = False
        fixed.bind_edge, fixed.ratio, fixed.e_len = (
            edge,
            ratio,
            edge.get_length(),
        )
        system.ecs.add_door_component(fixed)
        entrance = floor.screen(system.ratio_to_xy(fixed, ratio))

    message = ""
    if len(group) < 2:
        message = "Divide the plan into rooms, then add a door."
    elif len(set(group.values())) > 1:
        message = "Add doors to connect all rooms."
    elif entrance is None:
        message = "Add an entrance on an exterior wall."
    return doors, entrance, message


def _samples(layout, count, rng):
    # Uniform by area, without unbounded rejection sampling on thin plans.
    # Sample before door cuts so editing a placement never changes the trips.
    faces = sorted(layout.faces, key=lambda f: f.fid)
    areas = np.array([f.area for f in faces])
    chosen = rng.choice(faces, size=count, p=areas / areas.sum())
    points = []
    for face, (u, v) in zip(chosen, rng.random((count, 2))):
        a, b, c = face.verts
        if u + v > 1:
            u, v = 1 - u, 1 - v
        points.append(Point(a.xy + u * (b.xy - a.xy) + v * (c.xy - a.xy)))
    return points


class _Study:
    def __init__(self, plan, settings, connect):
        self.options = _options(settings)
        if (
            not isinstance(plan, dict)
            or "walls" not in plan
            or not isinstance(plan.get("furnished", False), bool)
            or not isinstance(connect, bool)
        ):
            raise ValueError(
                "Expected a floor plan with walls and optional furnishings."
            )
        floor = self.floor = _Floor(plan.get("walls"))
        rooms = floor.rooms(plan.get("labels", []))
        rng = np.random.RandomState(self.options["seed"])
        system = self.system = DoorSystem(
            ECS(), floor.layout, rng=rng, min_gap=_MIN_DOOR_GAP / floor.scale
        )
        doors, entrance, message = _doors(
            floor, system, plan.get("doors", []), plan.get("entrance"), connect
        )
        self.plan = {
            "name": _name(plan.get("name", "Untitled plan")),
            "walls": [[w["a"], w["b"]] for w in floor.walls],
            "doors": doors,
            "entrance": entrance,
            "labels": [{"at": r["at"], "name": r["name"]} for r in rooms],
            "furnished": plan.get("furnished", False),
        }
        self.result = {
            "plan": self.plan,
            "walls": floor.walls,
            "rooms": rooms,
            "message": message,
            "metrics": None,
            "routes": [],
            "traffic": [],
        }
        if not message:
            self.samples = _samples(floor.layout, self.options["samples"], rng)
            trips = len(self.samples) - 1
            self.preview = np.linspace(
                0, trips - 1, min(10, trips), dtype=int
            ).tolist()
            system.activate_all()
        else:
            system.prepare_walls()

    def optimizer(self, objective):
        opts = self.options
        return make_optimizer(
            self.floor.layout,
            self.system,
            objective,
            self.samples,
            method=opts["method"],
            temperature=opts["temperature"],
            cooling=opts["cooling"],
            sigma_decay=opts["decay"],
            learning_rate=opts["learning_rate"],
            difference_step=opts["difference_step"],
        )

    def positions(self):
        return [
            self.floor.screen(self.system.ratio_to_xy(door, door.ratio))
            for door in self.system.ecs.doors.values()
            if door.need_optimization
        ]

    def routes(self, paths):
        if not paths:
            return []
        return [
            [self.floor.screen(p.xy) for p in paths[i]] for i in self.preview
        ]

    def snapshot(self):
        floor = self.floor
        for spec, at in zip(self.plan["doors"], self.positions(), strict=True):
            spec["at"] = at
        if not self.result["message"]:
            score, paths = evaluate_flow(
                floor.layout, self.samples, system=self.system
            )
            if not isfinite(score):
                raise ValueError(
                    "Unable to route all trips. Check door and entrance positions."
                )
            traffic = sum(map(traffic_loss_func, paths))
            # Invert flow_loss's historical weighting to recover true mean access.
            self.result["metrics"] = {
                "score": score,
                "walk": floor.scale * traffic / len(paths),
                "access": floor.scale
                * (score / 2 - traffic / len(self.samples)),
            }
            # Complete trips for static heatmaps; playback keeps just the
            # representative routes so long runs remain light enough to seek.
            self.result["traffic"] = [
                [floor.screen(p.xy) for p in path] for path in paths
            ]
            self.result["routes"] = [
                self.result["traffic"][i] for i in self.preview
            ]
        return self.result


def prepare(plan, settings=None, *, connect=False):
    """Validate, canonicalize and evaluate without mutating the editable input."""
    return _Study(plan, settings, connect).snapshot()


def optimize(plan, settings=None):
    """Stream one trial per update (not slope probes), then restore the best."""
    study = _Study(plan, settings, False)
    if study.result["message"]:
        raise ValueError(study.result["message"])
    options, system = study.options, study.system

    # Rejection immediately restores the old mesh. Copy the candidate and its
    # paths during scoring, while its door vertices are still in place.
    def evaluate(layout, samples):
        score, paths = evaluate_flow(layout, samples, system=system)
        frame.update(
            positions=study.positions(),
            routes=study.routes(paths),
            trial=score if isfinite(score) else None,
        )
        return score

    frame = {}
    optimizer = study.optimizer(evaluate)
    optimizer.init()
    if not isfinite(optimizer.best_score):
        raise ValueError("Check door and entrance positions before optimizing.")
    for step in range(1, options["iterations"] + 1):
        accepted_count = len(optimizer.losses)
        decay = options["decay"] ** (step - 1)
        if options["method"] == "mcmc":
            frame.update(
                temperature=optimizer.T, sigma=options["sigma"] * decay
            )
        else:
            frame.update(learning_rate=options["learning_rate"] * decay)
        optimizer.step(sigma=options["sigma"])
        yield {
            **frame,
            "step": step,
            "score": optimizer.best_score,
            "accepted": len(optimizer.losses) > accepted_count,
        }
    optimizer.end()
    yield {"result": study.snapshot()}
