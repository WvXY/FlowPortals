"""Read-only rendering of a mutable floor plan in plan or axonometric view."""

from itertools import pairwise

import numpy as np
from matplotlib.collections import LineCollection, PolyCollection
from matplotlib.colors import to_rgba

FLOW = "#42f2cc"
DOOR = "#ffb454"
ENTRY = "#c5a0ff"
INK = "#ecf5fb"
MUTED = "#8ea7ba"
MONO = "DejaVu Sans Mono"


def _trail(points, phase):
    """Clip a fading trail to the routed polyline, retaining every corner."""
    lengths = np.linalg.norm(np.diff(points, axis=0), axis=1)
    distance = np.r_[0, np.cumsum(lengths)]
    head = phase * distance[-1]
    tail = max(0, head - 56)
    stops = np.linspace(tail, head, 12)
    bends = distance[(distance > tail) & (distance < head)]
    if len(bends):
        stops = np.sort(np.concatenate((stops, bends)))
    trail = np.column_stack(
        [np.interp(stops, distance, axis) for axis in points.T]
    )
    return trail, np.clip((stops[1:] - tail) / 56, 0, 1)


class FloorScene:
    """The axes use a fixed 1000 × 650 drawing area in both projections."""

    def __init__(
        self, ax, system, samples, *, flat=False, mesh=False, debug=False
    ):
        self.ax = ax
        self.system = system
        self.layout = system.fp
        self.debug = debug
        self.id_mode = "All IDs"
        self.mesh = mesh or debug
        self.flow = not debug
        self.labels = []
        self.label_size = 8
        ax.set(xlim=(0, 1000), ylim=(0, 650), aspect="equal")
        ax.set_axis_off()
        # Select actual consecutive trips, not synthetic points or random draws.
        trips = list(pairwise(samples))
        indices = np.linspace(0, len(trips) - 1, min(26, len(trips)), dtype=int)
        self.trips = [trips[i] for i in indices]

        def lines(color, width, z, alpha=1):
            layer = LineCollection(
                [],
                colors=color,
                linewidths=width,
                capstyle="round",
                joinstyle="round",
                zorder=z,
                alpha=alpha,
            )
            return ax.add_collection(layer, autolim=False)

        def polygons(color, z):
            layer = PolyCollection(
                [],
                facecolors=color,
                edgecolors="none",
                antialiased=False,
                zorder=z,
            )
            return ax.add_collection(layer, autolim=False)

        def dots(color, size, z, alpha=1, marker="o"):
            return ax.scatter(
                [],
                [],
                s=size,
                c=color,
                zorder=z,
                marker=marker,
                linewidths=0,
                alpha=alpha,
            )

        self.grid = lines("#294455", 0.55, 0, 0.38)
        self.crosses = lines("#577d8e", 0.7, 0, 0.55)
        self.shadow = lines("#030912", 24, 1, 0.62)
        self.base = polygons("#1a394e", 2)
        self.floors = polygons("#193449", 3)
        self.triangles = lines("#7097ae", 0.65, 4, 0.42)
        self.routes = lines(FLOW, 0.95, 5, 0.32)
        self.tails = lines(FLOW, 1.8, 6, None)
        self.glow = dots(FLOW, 125, 7, 0.16)
        self.particles = dots("#b4ffec", 15, 8)
        self.wall_sides = polygons("#416077", 9)
        self.walls = lines("#c8dfea", 2.7, 10)
        self.wall_light = lines("#edfaff", 0.65, 11)
        self.portal = polygons("#ffae3f", 12)
        self.portal.set_alpha(0.37)
        self.door_glow = lines(DOOR, 13, 12, 0.23)
        self.door_light = lines(DOOR, 4.2, 13)
        self.jambs = dots("#ffe2a5", 20, 14)
        self.beacon = dots(ENTRY, 510, 15, 0.17)
        self.entry = dots(ENTRY, 138, 16, marker="D")
        self.entry_core = dots("#fffaff", 26, 17, marker="D")
        self.leaders = lines(MUTED, 0.6, 19, 0.9)
        self.set_projection(flat)

    def set_projection(self, flat, angle=-27):
        self.flat = flat
        self.angle = angle
        angle = np.deg2rad(0 if flat else angle)
        c, s = np.cos(angle), np.sin(angle)
        self.transform = np.array([[c, s], [-s, c]])
        if not flat:
            self.transform[:, 1] *= 0.73
        self.rise = np.array([0, 0 if flat else 13])
        vertices = np.array([v.xy for v in self.layout.verts]) @ self.transform
        lo, hi = vertices.min(axis=0), vertices.max(axis=0)
        self.scale = min(850 / (hi[0] - lo[0]), 526 / (hi[1] - lo[1]))
        self.center = (hi + lo) / 2
        # Registration grid follows the plan, including the view rotation.
        step = 0.1
        ticks = np.arange(-2, 3, step)
        grid = [[(i, -2), (i, 3)] for i in ticks] + [
            [(-2, i), (3, i)] for i in ticks
        ]
        self.grid.set_segments(self.project(grid))
        marks = self.project([(x, y) for x in ticks[::3] for y in ticks[::3]])
        self.crosses.set_segments(
            np.concatenate(
                [
                    marks[:, None, :] + [[-3, 0], [3, 0]],
                    marks[:, None, :] + [[0, -3], [0, 3]],
                ]
            )
        )

    def project(self, xy):
        return (np.asarray(xy) @ self.transform - self.center) * self.scale + [
            500,
            323,
        ]

    def draw(self, frame):
        faces = list(self.layout.faces)
        triangles = self.project([[v.xy for v in face.verts] for face in faces])
        self.floors.set_verts(triangles)
        surfaces = [
            "#19354a",
            "#1f4055",
            "#132d43",
            "#203c52",
            "#173146",
            "#22445a",
        ]
        self.floors.set_facecolors(
            [surfaces[f.room.rid % len(surfaces)] for f in faces]
        )
        self.triangles.set_visible(self.mesh)
        if self.mesh:
            self.triangles.set_segments(triangles[:, [0, 1, 2, 0]])

        walls = [
            e
            for e in self.layout.edges
            if e.is_blocked and (e.is_outer or e.eid < e.twin.eid)
        ]
        segments = self.project([(e.ori.xy, e.to.xy) for e in walls])
        outside = segments[[e.is_outer for e in walls]]
        self.shadow.set_segments(outside - self.rise * 1.18)
        self.base.set_verts(
            np.concatenate((outside, outside[:, ::-1] - self.rise), axis=1)
        )
        self.wall_sides.set_verts(
            np.concatenate((segments, segments[:, ::-1] + self.rise), axis=1)
        )
        # Side faces catch different amounts of light as the plan rotates.
        directions = segments[:, 1] - segments[:, 0]
        self.wall_sides.set_facecolors(
            [
                (
                    ("#59758a" if dx * dy < 0 else "#3d5970")
                    if e.is_outer
                    else "#38556e"
                )
                for e, (dx, dy) in zip(walls, directions)
            ]
        )
        self.walls.set_segments(segments + self.rise)
        self.walls.set_linewidths([3.4 if e.is_outer else 2.1 for e in walls])
        self.wall_light.set_segments(outside + self.rise + [0, 1])
        self._draw_doors(frame)
        self._draw_trips(frame)
        if self.debug:
            self._draw_ids()

    def _draw_doors(self, frame):
        openings, entrances = [], []
        for door in self.system.ecs.doors.values():
            if not door.is_active:
                continue
            if door.need_optimization:
                openings.append([v.xy for v in door.verts])
            else:
                entrances.append(self.system.ratio_to_xy(door, door.ratio))
        doors = self.project(np.asarray(openings).reshape(-1, 2, 2))
        self.portal.set_verts(
            np.concatenate((doors, doors[:, ::-1] + self.rise), axis=1)
        )
        self.door_glow.set_segments(doors)
        self.door_light.set_segments(doors)
        self.jambs.set_offsets(doors.reshape(-1, 2))
        entries = self.project(np.asarray(entrances).reshape(-1, 2)) + self.rise
        for layer in (self.beacon, self.entry, self.entry_core):
            layer.set_offsets(entries)
        self.beacon.set_sizes([540 + 160 * np.sin(frame * 0.21)])

    def _draw_trips(self, frame):
        for layer in (self.routes, self.tails, self.glow, self.particles):
            layer.set_visible(self.flow)
        if not self.flow:
            return
        routes, segments, alphas, heads = [], [], [], []
        for i, path in enumerate(self.layout.find_paths(self.trips)):
            if not path or len(path) < 2:
                continue
            route = self.project([p.xy for p in path])
            routes.append(route)
            phase = (frame / (60 + i % 5 * 7) + i * 0.618) % 1
            trail, opacity = _trail(route, phase)
            segments.extend(pairwise(trail))
            alphas.extend(opacity)
            heads.append(trail[-1])
        self.routes.set_segments(routes)
        self.tails.set_segments(segments)
        colors = np.tile(to_rgba(FLOW), (len(alphas), 1))
        colors[:, 3] = alphas
        self.tails.set_colors(colors)
        for layer in (self.glow, self.particles):
            layer.set_offsets(np.asarray(heads).reshape(-1, 2))

    def cycle_ids(self):
        modes = ("All IDs", "Edges", "Faces", "Vertices")
        self.id_mode = modes[(modes.index(self.id_mode) + 1) % len(modes)]

    def _draw_ids(self):
        labels = []
        if self.id_mode in ("All IDs", "Vertices"):
            for v in sorted(self.layout.verts, key=lambda v: v.vid):
                labels.append((v.xy, f"V{v.vid}", DOOR, -12))
        if self.id_mode in ("All IDs", "Faces"):
            for f in sorted(self.layout.faces):
                labels.append((f.center, f"F{f.fid}", FLOW, 0))
        if self.id_mode in ("All IDs", "Edges"):
            for e in sorted(self.layout.edges, key=lambda e: e.eid):
                if not e.twin or e.eid < e.twin.eid:
                    text = f"{e.eid}/{e.twin.eid}" if e.twin else str(e.eid)
                    labels.append((e.get_mid(), text, INK, 0))
        while len(self.labels) < len(labels):
            self.labels.append(
                self.ax.text(
                    0,
                    0,
                    "",
                    family=MONO,
                    fontsize=self.label_size,
                    ha="center",
                    va="center",
                    zorder=20,
                    bbox={
                        "facecolor": "#09131e",
                        "edgecolor": "none",
                        "pad": 1.4,
                        "alpha": 0.88,
                    },
                )
            )
        for label in self.labels[len(labels) :]:
            label.set_visible(False)
        # Prefer the exact anchor, moving crowded IDs to the nearest free
        # monospaced label slot. A leader preserves the geometry association.
        occupied = np.zeros((650, 1000), dtype=bool)
        for x, y in np.vstack(
            (self.jambs.get_offsets(), self.entry.get_offsets())
        ).astype(int):
            occupied[y - 7 : y + 8, x - 8 : x + 9] = True
        leaders = []
        for label, (pos, text, color, dy) in zip(self.labels, labels):
            anchor = self.project(pos)
            x, y = np.rint(anchor).astype(int)
            half = 4 * len(text) + 4
            for dx, offset in _LABEL_OFFSETS:
                cx, cy = x + dx, y + dy + offset
                if not (half <= cx < 1000 - half and 9 <= cy < 641):
                    continue
                slot = occupied[cy - 9 : cy + 9, cx - half : cx + half]
                if not slot.any():
                    slot[:] = True
                    label.set(
                        visible=True, text=text, color=color, position=(cx, cy)
                    )
                    if dx or offset:
                        leaders.append((anchor, (cx, cy)))
                    break
            else:
                label.set_visible(False)
        self.leaders.set_segments(leaders)


_LABEL_OFFSETS = sorted(
    [(x * 24, y * 18) for x in range(-8, 9) for y in range(-10, 11)],
    key=lambda xy: xy[0] ** 2 + xy[1] ** 2,
)
