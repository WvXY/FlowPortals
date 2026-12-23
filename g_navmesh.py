import numpy as np

from g_mesh import Mesh
from g_primitives import Face, Point, Vertex
from u_path_finding import a_star, corridor_finder

_AREA_TOLERANCE = 1e-12
_POINT_FACE_BATCH_SIZE = 65_536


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

    def find_paths(self, pairs, *, blocked=()):
        """Route multiple pairs against the current mesh, in input order.

        Face locations, centroids and corridors are local to this call. A door
        can change both vertex positions and connectivity between evaluations.
        `blocked` masks both half-edges of alternative doors without mesh edits.
        """
        pairs = list(pairs)
        if not pairs:
            return []
        points = list(dict.fromkeys(p for pair in pairs for p in pair))
        locations = dict(zip(points, self.locate_points(points)))
        # Funnel tests are scalar. Unbox NumPy coordinates once per mesh
        # vertex rather than repeatedly indexing arrays at every turn.
        corners = {v: _corner(v) for v in self.verts}

        def portal(edge):
            return corners[edge.ori], corners[edge.to]

        route = corridor_finder(self.faces, portal=portal, blocked=blocked)
        corridors = {}
        paths = []
        for start, end in pairs:
            key = locations[start], locations[end]
            if key not in corridors:
                corridors[key] = route(*key)
            portals = corridors[key]
            paths.append(
                None if portals is None else self._funnel(portals, start, end)
            )
        return paths

    def locate_points(self, points):
        """Vectorized equivalent of get_point_inside_face for a batch."""
        # Door centers lie on two faces. Resolve ties in mesh creation order
        # like the browser, not set order (which depends on prior runs).
        faces = sorted(self.faces, key=lambda face: face.fid)
        if not faces or len(points) == 0:
            return [None] * len(points)
        triangles = np.array([[v.xy for v in f.verts] for f in faces])
        # Broadcast coordinates as (2, points, 1) against (2, faces).
        a, b, c = triangles.transpose(1, 2, 0)
        area = triarea2(a, b, c)
        threshold = -_AREA_TOLERANCE * area
        # Bound temporary memory when scoring many trips on a large mesh.
        chunk = max(1, _POINT_FACE_BATCH_SIZE // len(faces))
        result = []
        for offset in range(0, len(points), chunk):
            batch = points[offset : offset + chunk]
            p = np.array([point.xy for point in batch]).T[:, :, None]
            inside = (
                (area > 0)
                & (triarea2(a, b, p) >= threshold)
                & (triarea2(b, c, p) >= threshold)
                & (triarea2(c, a, p) >= threshold)
            )
            # argmax returns the first match, just like the scalar lookup.
            first = inside.argmax(axis=1)
            result.extend(
                faces[i] if row[i] else None for i, row in zip(first, inside)
            )
        return result

    def simplify(self, tripath, start: Point, end: Point):
        if tripath is None:
            return None
        return self.funnel_algorithm(tripath, start, end)

    def get_point_inside_face(self, point):
        for face in sorted(self.faces, key=lambda face: face.fid):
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
        tolerance = _AREA_TOLERANCE * area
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
        portals = [
            (_corner(a), _corner(b)) for a, b in self.get_portals(tripath)
        ]
        return self._funnel(portals, start, end)

    @staticmethod
    def _funnel(portals, start, end):
        if not portals:
            return [start] if start is end else [start, end]
        start, end = _corner(start), _corner(end)
        portals = portals + [(end, end)]
        path = [start]
        apex = left = right = start
        apex_index = left_index = right_index = 0

        i = 0
        while i < len(portals):
            left_pt, right_pt = portals[i]

            # right funnel side
            if _turn(apex, right, right_pt) <= 0:
                if apex == right or _turn(apex, left, right_pt) > 0:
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
            if _turn(apex, left, left_pt) >= 0:
                if apex == left or _turn(apex, right, left_pt) < 0:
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

        return [corner[2] for corner in path]


def _corner(vertex):
    # Keep the object: distinct vertices can occupy the same coordinates.
    return float(vertex.pos[0]), float(vertex.pos[1]), vertex


def _turn(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])


def triarea2(a, b, c):
    if isinstance(a, Vertex):
        a, b, c = a.pos, b.pos, c.pos
    return _turn(a, b, c)
