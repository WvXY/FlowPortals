from collections import defaultdict
from contextlib import contextmanager

import numpy as np

from s_shared_wall import SharedWall
from u_geometry import projection_on_edge, remove_vertex, split_half_edge


class DoorSystem:
    """Move doors on shared walls and keep the layout triangulation in sync."""

    def __init__(self, ecs, fp, *, rng=np.random, min_gap=0.0):
        if min_gap < 0 or not np.isfinite(min_gap):
            raise ValueError("Door clearance must be non-negative.")
        self.rng = rng
        self.ecs = ecs
        self.fp = fp
        self.min_gap = min_gap
        self.walls = {}
        self._cut_order = []
        self._previous = None

    def prepare_walls(self):
        """Validate the uncut layout, including incomplete editor plans."""
        if any(d.is_active for d in self.ecs.doors.values()):
            raise ValueError("Deactivate doors before preparing the walls.")
        self._previous = None
        by_edge = defaultdict(list)
        pairs = set()
        for door in self.ecs.doors.values():
            if not door.need_optimization:
                continue
            left, right = door.rooms
            if left is None or right is None or door.d_len <= 0:
                raise ValueError(
                    f"Expected two rooms and a positive length for {door}"
                )
            door.shared_edges = [
                edge
                for edge in left.get_shared_edges(right)
                if edge.get_length() > door.d_len
            ]
            if not door.shared_edges:
                raise ValueError(f"No shared wall fits {door}")
            if (
                door.bind_edge is not None
                and door.bind_edge not in door.shared_edges
            ):
                raise ValueError(f"Invalid starting wall for {door}")
            if door.bind_edge is None:
                door.bind_edge = door.shared_edges[0]
            edge = door.bind_edge
            by_edge[min((edge, edge.twin), key=lambda e: e.ori.vid)].append(
                door
            )
            pairs.add(frozenset(door.rooms))

        self.walls = {}
        self._cut_order = list(self.ecs.doors.values())
        if len(pairs) < sum(map(len, by_edge.values())):
            # Research mode: keep wall assignments and ordering fixed. Cut
            # from the far end so the original side contains every next jamb.
            self.walls = {
                edge: SharedWall(edge, doors, self.min_gap)
                for edge, doors in by_edge.items()
            }
            self._cut_order = [
                d for wall in self.walls.values() for d in reversed(wall.doors)
            ] + [d for d in self.ecs.doors.values() if not d.need_optimization]

    def activate_all(self):
        self.prepare_walls()
        for door in self._cut_order:
            self.activate(door)

    def deactivate_all(self):
        for door in reversed(self._cut_order):
            self.deactivate(door)

    def _movable_doors(self):
        return (
            door
            for door in self.ecs.doors.values()
            if door.need_optimization and door.is_active
        )

    def propose(self, sigma=0.1):
        if self.walls:
            self._slide_walls(sigma=sigma)
            return
        for door in self._movable_doors():
            self.step(door, sigma=sigma)

    def _slide_walls(self, *, sigma=None, delta=None):
        self._previous = self.get_states()
        for wall in self.walls.values():
            target = None
            if (
                delta is None
                and len(wall.doors) > 1
                and self.rng.random() < 0.75
            ):
                target = self.rng.choice(wall.doors)
            shift = self.rng.normal(0, sigma) if delta is None else delta
            wall.slide(shift, self._move_to, target)

    def move_all_by(self, delta):
        if self.walls:
            self._slide_walls(delta=delta)
            return
        for door in self._movable_doors():
            self.step(door, delta)

    def reject(self):
        if self.walls:
            if self._previous is not None:
                self.load_manually(*self._previous)
                self._previous = None
            return
        for door in self._movable_doors():
            self.manually_load_history(
                door, door.history["bind_edge"], door.history["ratio"]
            )

    @contextmanager
    def probe(self, door, delta):
        """Temporarily slide one door on its wall; yield the actual distance."""
        if not door.is_active or not door.need_optimization:
            raise ValueError("Only active, movable doors can be probed.")
        wall = self.walls.get(door.bind_edge)
        low, high = wall.limits(door) if wall else door.move_limit
        original = door.ratio
        ratio = min(high, max(low, original + delta / door.e_len))
        distance = (ratio - original) * door.e_len
        if abs(distance) <= 1e-12 or distance * delta <= 0:
            yield 0.0
            return
        try:
            self._move_to(door, ratio)
            yield distance
        finally:
            self._move_to(door, original)

    def project_ratios(self, ratios):
        """Keep a simultaneous update on its walls, in the original order."""
        doors = self.ecs.doors.values()
        targets = dict(zip(doors, ratios, strict=True))
        for wall in self.walls.values():
            if len(wall.doors) > 1:
                wall.project(targets)
        for door in self._movable_doors():
            low, high = door.move_limit
            targets[door] = min(high, max(low, targets[door]))
        return [targets[d] if d.need_optimization else d.ratio for d in doors]

    def load_manually(self, edges, ratios):
        if not len(edges) == len(ratios) == len(self.ecs.doors):
            raise ValueError("Expected one edge and ratio per door")
        if self.walls:
            if list(edges) != self.get_states()[0]:
                raise ValueError("Multi-door wall assignments are fixed.")
            positions = dict(zip(self.ecs.doors.values(), ratios))
            for wall in self.walls.values():
                wall.validate(positions)
            for door in self._movable_doors():
                self._move_to(door, positions[door])
            return
        for door, edge, ratio in zip(self.ecs.doors.values(), edges, ratios):
            self.manually_load_history(door, edge, ratio)

    def get_states(self):
        doors = self.ecs.doors.values()
        return [d.bind_edge for d in doors], [d.ratio for d in doors]

    def activate(self, door_comp):
        """Cut the opening, inheriting each new face's room from its side."""
        if door_comp.is_active:
            raise ValueError("Door is already active")
        if not door_comp.need_optimization:
            door_comp.is_active = True
            return  # The fixed entrance is a marker, not a mesh cut.

        if door_comp.ratio is None:
            door_comp.ratio = 0.5
        if door_comp.bind_edge is None:
            door_comp.bind_edge = door_comp.shared_edges[0]
        self._calc_bedge_cache(door_comp)
        low, high = door_comp.move_limit
        if not low <= door_comp.ratio <= high:
            raise ValueError(f"Door extends beyond its wall: {door_comp}")
        edge = door_comp.bind_edge
        owners = edge.face.room, edge.twin.face.room
        door_comp.verts, door_comp.edges, door_comp.faces = [], [], []
        # Cut the far jamb first so the original half-edge still contains
        # the near jamb. The second split creates the traversable segment.
        for position in self._cut_at(door_comp, door_comp.ratio):
            vertices, edges, faces = split_half_edge(edge, position)
            door_comp.verts.extend(vertices)
            door_comp.edges.extend(edges)
            door_comp.faces.extend(faces)
            for room, face in zip(owners, faces):
                room.add_face(face)

        opening = door_comp.opening = edges[0]
        opening.is_blocked = opening.twin.is_blocked = False
        door_comp.is_active = True
        self.sync_floor_plan(door_comp)

    def deactivate(self, door_comp):
        if not door_comp.is_active:
            return
        if not door_comp.need_optimization:
            door_comp.is_active = False
            return

        if self.walls:
            last = next(
                d
                for d in reversed(self._cut_order)
                if d.is_active and d.need_optimization
            )
            if last is not door_comp:
                raise ValueError(
                    "Undo shared wall cuts in reverse order with deactivate_all()."
                )

        # A later cut can touch a jamb of an earlier door. Undo dependent
        # cuts first, then put them back once both jambs have been removed.
        suspended = []
        neighbors = self.ecs.get_adjacent_doors(door_comp).copy()
        while any(len(v.half_edges) != 8 for v in door_comp.verts):
            if not neighbors:
                raise RuntimeError(
                    f"Cannot undo dependent cuts for {door_comp}"
                )
            neighbor = neighbors.pop()
            if neighbor.is_active:
                self.deactivate(neighbor)
                suspended.append(neighbor)

        for vertex in reversed(door_comp.verts):
            remove_vertex(vertex)
        for room in door_comp.rooms:
            room.remove_faces(door_comp.faces)
        door_comp.is_active = False
        door_comp.opening = None
        self.sync_floor_plan(door_comp)
        for neighbor in reversed(suspended):
            self.activate(neighbor)

    def step(self, door_comp, delta=None, sigma=0.1):
        if not door_comp.is_active or not door_comp.need_optimization:
            return
        if delta is None:
            delta = self.rng.normal(0, sigma)
        if self.walls:
            self._previous = self.get_states()
            self.walls[door_comp.bind_edge].slide(
                delta, self._move_to, door_comp
            )
            return
        door_comp.history.update(
            bind_edge=door_comp.bind_edge, ratio=door_comp.ratio
        )
        ratio = door_comp.ratio + delta / door_comp.e_len
        low, high = door_comp.move_limit
        if low <= ratio <= high:
            self._move_to(door_comp, ratio)
        else:
            self._to_next_edge(door_comp, forward=ratio > high)

    def _projection_to_edge(self, door_comp, loc):
        return projection_on_edge(door_comp.bind_edge, loc)

    def _direction(self, edge):
        wall = self.walls.get(edge)
        return wall.direction if wall else edge.get_dir()

    def xy_to_ratio(self, door_comp, pos):
        edge = door_comp.bind_edge
        return (pos - edge.ori.xy) @ self._direction(edge) / door_comp.e_len

    def ratio_to_xy(self, door_comp, ratio):
        edge = door_comp.bind_edge
        return edge.ori.xy + self._direction(edge) * ratio * door_comp.e_len

    def _cut_at(self, door_comp, ratio):
        offset = (
            self._direction(door_comp.bind_edge) * door_comp.d_len / 2 * 0.95
        )
        center = self.ratio_to_xy(door_comp, ratio)
        return center + offset, center - offset

    def _calc_bedge_cache(self, door_comp):
        # The unsplit length is needed even while the door is active.
        wall = self.walls.get(door_comp.bind_edge)
        door_comp.e_len = (
            wall.length if wall else door_comp.bind_edge.get_length()
        )
        margin = door_comp.d_len / (2 * door_comp.e_len)
        door_comp.move_limit = [margin, 1 - margin]

    def _move_to(self, door_comp, ratio):
        door_comp.ratio = ratio
        for vertex, position in zip(
            door_comp.verts, self._cut_at(door_comp, ratio)
        ):
            vertex.xy = position

    def _to_next_edge(self, door_comp, forward):
        self.deactivate(door_comp)
        current = door_comp.bind_edge
        vertex = current.to if forward else current.ori
        # Both orientations are in shared_edges. At a dead end, turn back
        # along the same wall using its opposite half-edge.
        door_comp.bind_edge = next(
            (
                edge
                for edge in door_comp.shared_edges
                if edge not in (current, current.twin)
                and (edge.ori if forward else edge.to) is vertex
            ),
            current.twin,
        )
        self._calc_bedge_cache(door_comp)
        door_comp.ratio = door_comp.move_limit[0 if forward else 1]
        self.activate(door_comp)

    def manually_load_history(self, door_comp, edge, ratio):
        if self.walls:
            raise ValueError(
                "Restore shared wall positions together with load_manually()."
            )
        if not door_comp.need_optimization:
            return
        if door_comp.is_active and door_comp.bind_edge is edge:
            self._move_to(door_comp, ratio)
            return
        self.deactivate(door_comp)
        door_comp.bind_edge = edge
        door_comp.ratio = ratio
        self.activate(door_comp)

    def sync_floor_plan(self, door_comp):
        update = self.fp.append if door_comp.is_active else self.fp.remove
        update(door_comp.verts, door_comp.edges, door_comp.faces)
