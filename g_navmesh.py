from heapq import heappop, heappush
from itertools import count
from math import hypot, inf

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
        """Shortest walking path, or funnel a custom face-cost corridor."""
        if dist_func is None:
            return self.find_paths([(start, end)])[0]
        return self.simplify(
            self.find_tripath(start, end, dist_func), start, end
        )

    def find_paths(self, pairs, *, blocked=(), centroid_baseline=False):
        """Route multiple pairs against the current mesh, in input order.

        Only unique corridors can be cached by face pair. In a loop the
        shortest route also depends on the endpoints inside the faces.
        `centroid_baseline` is for the historical shared-wall comparison only.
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

        route = corridor_finder(
            self.faces,
            portal=portal,
            blocked=blocked,
            tree_only=not centroid_baseline,
        )
        if route is None:
            graph = {
                f: [
                    (*portal(e), e.twin.face)
                    for e in f.edges
                    if e.twin and not e.is_blocked and e not in blocked
                ]
                for f in self.faces
            }
            return [
                _shortest_funnel(graph, locations[a], locations[b], a, b)
                for a, b in pairs
            ]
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
        i = 0
        while bend := _first_bend(path[-1], portals, i):
            corner, index = bend
            if path[-1] != corner:
                path.append(corner)
            i = index + 1
        if path[-1] != end:
            path.append(end)

        return _waypoints(path)


def _waypoints(path):
    # Equal-length funnels may touch different jambs along one straight wall.
    # Keep endpoints and turns, not intermediate collinear mesh vertices.
    points = []
    for c in path:
        while len(points) >= 2:
            a, b = points[-2:]
            if (
                _turn(a, b, c) != 0
                or (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])
                < 0
            ):
                break
            points.pop()
        points.append(c)
    return [p[2] for p in points]


def _first_bend(apex, portals, start=0):
    """Tighten the funnel until a leg crosses the other, forcing a turn."""
    left = right = apex
    li = ri = start
    for i in range(start, len(portals)):
        l, r = portals[i][:2]
        if _turn(apex, right, r) <= 0:
            if apex != right and _turn(apex, left, r) <= 0:
                return left, li
            right, ri = r, i
        if _turn(apex, left, l) >= 0:
            if apex != left and _turn(apex, right, l) >= 0:
                return right, ri
            left, li = l, i
    return None


def _shortest_funnel(graph, source, target, start, end):
    """Search branching funnels, charging only actual bends, never centroids.

    Until a funnel closes, its apex can see through the corridor. At a
    forced bend, restart at the limiting vertex in the face just entered.
    This shares continuations between corridors without jumping across walls
    that meet at the same vertex. Straight distance to the goal is a lower
    bound, so the first visible finish from a popped apex is optimal.
    """
    if source is None or target is None:
        return None
    if source is target:
        return [start] if start is end else [start, end]
    goal = _corner(end)
    frontier, costs, order = [], {}, count()

    def enqueue(face, apex, distance, path):
        key = face, apex[2]
        if distance >= costs.get(key, inf):
            return
        costs[key] = distance
        bound = distance + hypot(apex[0] - goal[0], apex[1] - goal[1])
        heappush(frontier, (bound, next(order), face, apex, distance, path))

    origin = _corner(start)
    enqueue(source, origin, 0.0, [origin])
    while frontier:
        _, _, home, apex, distance, path = heappop(frontier)
        if distance > costs[home, apex[2]]:
            continue
        stack = [(home, [], {home})]
        while stack:
            face, portals, visited = stack.pop()
            if face is target:
                bend = _first_bend(apex, portals + [(goal, goal)])
                if not bend or bend[1] == len(portals):
                    return _waypoints(path + [goal])
            else:
                bend = _first_bend(apex, portals)
            if bend:
                corner, i = bend
                length = hypot(corner[0] - apex[0], corner[1] - apex[1])
                enqueue(
                    portals[i][2], corner, distance + length, path + [corner]
                )
                continue
            for portal in graph[face]:
                l, r, neighbor = portal
                if neighbor in visited:
                    continue
                if not portals and apex in (l, r):
                    # Adjacent sectors at this vertex connect only via open sides.
                    enqueue(neighbor, apex, distance, path)
                else:
                    stack.append(
                        (neighbor, portals + [portal], visited | {neighbor})
                    )
    return None


def _corner(vertex):
    # Keep the object: distinct vertices can occupy the same coordinates.
    return float(vertex.pos[0]), float(vertex.pos[1]), vertex


def _turn(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])


def triarea2(a, b, c):
    if isinstance(a, Vertex):
        a, b, c = a.pos, b.pos, c.pos
    return _turn(a, b, c)
