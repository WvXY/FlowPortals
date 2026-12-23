import numpy as np

from g_mesh import Mesh
from g_primitives import Face, Point, Vertex
from u_path_finding import a_star


class NavMesh(Mesh):
    def find_tripath(self, start, end, dist_func=None):
        f_start = self.get_point_inside_face(start)
        f_end = self.get_point_inside_face(end)
        return a_star(f_start, f_end, dist_func)[0]

    def find_path(self, start: Point, end: Point, dist_func=None):
        """Find and simplify a route; unreachable endpoints return None."""
        return self.simplify(
            self.find_tripath(start, end, dist_func), start, end
        )

    def simplify(self, tripath, start: Point, end: Point):
        if tripath is None:
            return None
        return self.funnel_algorithm(tripath, start, end)

    def get_point_inside_face(self, point):
        for face in self.faces:
            if self.is_inside_face(point, face):
                return face
        return None

    def is_inside(self, point):
        return self.get_point_inside_face(point) is not None

    @staticmethod
    def is_inside_face(point: Point, face: Face):
        # Signed subareas avoid division by zero on degenerate triangles.
        a, b, c = face.verts
        area = triarea2(a, b, c)
        if area <= 0:
            return False
        tolerance = 1e-12 * area
        return (
            triarea2(a, b, point) >= -tolerance
            and triarea2(b, c, point) >= -tolerance
            and triarea2(c, a, point) >= -tolerance
        )

    def get_portals(self, tripath):
        portals = []
        for i in range(len(tripath) - 1):
            e = tripath[i].get_shared_edge(tripath[i + 1])
            left, right = e.ori, e.to
            if left is None or right is None:
                print("Error: portal is None")
                continue
            portals.append((left, right))
        return portals

    def funnel_algorithm(self, tripath, start: Vertex, end: Vertex):
        raw_portals = self.get_portals(tripath)
        portals = raw_portals + [(end, end)]

        path = [start]
        apex = left = right = start
        apex_index = left_index = right_index = 0

        i = 0
        while i < len(portals):
            left_pt, right_pt = portals[i]

            # right funnel side
            if triarea2(apex, right, right_pt) <= 0:
                if apex == right or triarea2(apex, left, right_pt) > 0:
                    right = right_pt
                    right_index = i
                else:
                    if path[-1] != left:
                        path.append(left)

                    apex = left
                    apex_index = left_index
                    left = right = apex
                    left_index = right_index = apex_index
                    i = apex_index + 1
                    continue

            # left funnel side
            if triarea2(apex, left, left_pt) >= 0:
                if apex == left or triarea2(apex, right, left_pt) < 0:
                    left = left_pt
                    left_index = i
                else:
                    if path[-1] != right:
                        path.append(right)

                    apex = right
                    apex_index = right_index
                    left = right = apex
                    left_index = right_index = apex_index
                    i = apex_index + 1
                    continue

            i += 1

        if path[-1] != end:
            path.append(end)

        return path


def triarea2(a, b, c):
    if isinstance(a, np.ndarray):
        return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    return (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)
