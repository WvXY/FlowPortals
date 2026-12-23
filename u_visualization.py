import matplotlib.pyplot as plt
import numpy as np
from matplotlib.collections import LineCollection, PolyCollection


class Visualizer:
    def __init__(self, dpi=None):
        self.fig, self.ax = None, None
        self.init_plt(dpi if dpi else 200)

    # Basic Functions
    def init_plt(self, dpi=200):
        self.fig, self.ax = plt.subplots(dpi=dpi)

    def set_axis(self, title=None, axis_off=False):
        self.ax.set_aspect("equal", adjustable="box")

        if title:
            self.ax.set_title(title)
        if axis_off:
            self.ax.set_axis_off()

        return self

    def show(self):
        plt.show()

    def save(self, path):
        self.fig.savefig(path)

    def clear(self):
        self.ax.clear()
        return self

    def get_fig(self):
        return self.fig

    def get_axis(self):
        return self.ax

    # ----------------------------------------------------------------------#
    # Draw Functions
    def draw_point(self, point, c="r", s=60, m="o"):
        if isinstance(point, (np.ndarray, list, tuple)):
            self.ax.scatter(point[0], point[1], color=c, s=s, marker=m)
        else:
            self.ax.scatter(point.x, point.y, color=c, s=s, marker=m)
        return self

    def draw_mesh(self, mesh, debug_text=""):
        # One artist per layer rather than one per triangle, edge and vertex.
        triangles = [[v.xy for v in face.verts] for face in mesh.faces]
        walls = [
            (edge.ori.xy, edge.to.xy)
            for edge in mesh.get_block_edges()
            if edge.is_outer or edge.eid < edge.twin.eid
        ]
        self.ax.add_collection(
            PolyCollection(
                triangles,
                facecolors="#eef3f6",
                edgecolors="#c8d5dd",
                linewidths=0.55,
            )
        )
        self.ax.add_collection(
            LineCollection(
                walls,
                colors="#253d4e",
                linewidths=2,
                capstyle="round",
                zorder=2,
            )
        )
        if mesh.vertices:
            xs, ys = zip(*(v.xy for v in mesh.vertices))
            self.ax.scatter(xs, ys, c="#253d4e", s=10, zorder=3)
        self.ax.autoscale_view()

        if debug_text:
            self.draw_infos(
                mesh,
                f="f" in debug_text,
                e="e" in debug_text,
                v="v" in debug_text,
            )

        return self

    # for floor plan layout
    def draw_room(self, room, c="k", lw=0.01):
        """Deprecating"""
        for f in room.faces:
            if f is None:
                continue
            vxs = [n.x for n in f.verts]
            vys = [n.y for n in f.verts]
            self.ax.fill(
                vxs,
                vys,
                c,
                alpha=0.2,
            )
            # self.ax.scatter(vxs, vys, c="k", s=16, marker="o")

        center = room.get_center()
        self.ax.text(center[0], center[1], str(room.rid), fontsize=16, c="b")
        walls = room.get_wall_edges()
        for e in walls:
            self.ax.plot(
                [e.ori.x, e.to.x],
                [e.ori.y, e.to.y],
                c="k",
                lw=1.6,
            )
        return self

    def draw_door(self, door, c="#db5c24", lw=3):
        if not door.is_active:
            return self
        if not door.need_optimization:
            edge = door.bind_edge
            pos = edge.ori.xy + edge.get_dir() * door.e_len * door.ratio
            self.ax.scatter(*pos, c="#1262a3", marker="s", s=60, zorder=4)
        else:
            a, b = door.verts
            self.ax.plot([a.x, b.x], [a.y, b.y], color=c, lw=lw, zorder=4)
        return self

    def draw_connection(self, fp, c="g", lw=2):
        if fp.adj_m is None:
            fp.set_room_connections()

        for i in range(len(fp.adj_m)):
            r0 = fp.get_by_rid(i)
            c0 = r0.get_center()
            for j in range(i + 1, len(fp.adj_m)):
                if fp.adj_m[i, j] == 1:
                    r1 = fp.get_by_rid(j)
                    c1 = r1.get_center()
                    self.ax.plot(
                        [c0[0], c1[0]],
                        [c0[1], c1[1]],
                        "-.",
                        c=c,
                        lw=lw,
                    )
                    self.ax.scatter(*c0, c="b", s=40, marker="s")
                    self.ax.scatter(*c1, c="b", s=40, marker="s")

        return self

    def draw_floor_plan(self, fp, doors=None, draw_connection=False):
        """Deprecating"""
        self.fig, self.ax = plt.subplots()

        for room in fp.rooms:
            self.draw_room(room)

        if draw_connection:
            self.draw_connection(fp)

        if doors:
            for door in doors:
                self.draw_door(door)
        return self

    # ----------------------------------------------------------------------#
    # Debug Draw Functions

    def draw_infos(self, mesh, f=False, e=False, v=False, fontsize=8):
        if f:
            for face in mesh.faces:
                self.ax.text(
                    *face.center, str(face.fid), fontsize=fontsize, c="k"
                )

        if e:
            for edge in mesh.edges:
                if edge.twin and edge.twin.eid < edge.eid:
                    continue
                label = (
                    f"{edge.eid}/{edge.twin.eid}"
                    if edge.twin
                    else str(edge.eid)
                )
                self.ax.text(
                    *edge.get_mid(),
                    label,
                    fontsize=fontsize - 2,
                    horizontalalignment="center",
                    verticalalignment="center",
                    c="r" if edge.is_blocked else "g",
                )

        if v:
            for vertex in mesh.vertices:
                self.ax.text(
                    vertex.x,
                    vertex.y,
                    str(vertex.vid),
                    fontsize=fontsize,
                    horizontalalignment="right",
                    verticalalignment="top",
                    c="m",
                )

        return self

    def draw_half_edges(self, half_edges, c="c", lw=0.01):
        for e in half_edges:
            x, y = e.ori.x, e.ori.y
            dx, dy = e.to.x - e.ori.x, e.to.y - e.ori.y
            self.ax.arrow(
                x, y, dx, dy, width=lw, color=c, length_includes_head=True
            )
        return self

    def draw_tri_half_edges(self, triangle, c="c", lw=0.01, scale=0.8):
        # Calculate the centroid of the triangle
        verts = triangle.verts
        centroid_x = sum(v.x for v in verts) / 3
        centroid_y = sum(v.y for v in verts) / 3

        # Shrink vertices toward the centroid
        shrunk_verts = []
        for v in verts:
            shrunk_x = centroid_x + (v.x - centroid_x) * scale
            shrunk_y = centroid_y + (v.y - centroid_y) * scale
            shrunk_verts.append((shrunk_x, shrunk_y))

        # Draw the edges of the shrunk triangle
        for i in range(3):
            x, y = shrunk_verts[i]
            dx, dy = (
                shrunk_verts[(i + 1) % 3][0] - x,
                shrunk_verts[(i + 1) % 3][1] - y,
            )
            self.ax.arrow(
                x, y, dx, dy, width=lw, color=c, length_includes_head=True
            )
        return self

    # for paths
    def draw_linepath(self, path, linetype="-", c="k", s=60, a=1, lw=2):
        if path is None:
            return self

        if isinstance(path[0], np.ndarray):
            self.ax.plot(
                [n[0] for n in path],
                [n[1] for n in path],
                linetype,
                c=c,
                lw=lw,
                alpha=a,
            )
        else:
            self.ax.plot(
                [n.x for n in path],
                [n.y for n in path],
                linetype,
                c=c,
                lw=lw,
                alpha=a,
            )
        return self

    def draw_tripath(self, tripath):
        if tripath is None:
            return self

        for f in tripath:
            if not f:
                continue
            self.ax.fill(
                [n.x for n in f.verts],
                [n.y for n in f.verts],
                "y",
                alpha=0.3,
            )
        return self
