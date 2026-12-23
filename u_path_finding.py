import heapq
from math import dist, inf

from g_primitives import Face


def euclidean_distance(a, b):
    return dist(a.xy, b.xy)


def corridor_finder(faces):
    """Prepare a face-to-face router for one fixed mesh state.

    In a connected, acyclic mesh there's exactly one corridor per pair.
    Otherwise retain A* and compute each face's centroid only once.
    """
    tree = _root_tree(faces)
    if tree is not None:
        parents, depths = tree

        def route(start, end):
            if start is None or end is None:
                return None
            left, right = [], []
            while start is not end:
                if depths[start] >= depths[end]:
                    left.append(start)
                    start = parents[start]
                else:
                    right.append(end)
                    end = parents[end]
            return left + [start] + right[::-1]

        return route

    centers = {face: tuple(face.center) for face in faces}

    def distance(a, b):
        return dist(centers[a], centers[b])

    return lambda start, end: a_star(start, end, distance)[0]


def _root_tree(faces):
    if not faces:
        return None
    root = next(iter(faces))
    parents = {root: None}
    depths = {root: 0}
    stack = [root]
    while stack:
        face = stack.pop()
        for edge in face.edges:
            if edge.twin is None or edge.is_blocked:
                continue
            neighbor = edge.twin.face
            if edge.twin.is_blocked:
                return None  # Not an undirected passage.
            if neighbor is parents[face]:
                continue
            if neighbor in parents:
                return None  # Cycle: corridor choice requires a search.
            parents[neighbor] = face
            depths[neighbor] = depths[face] + 1
            stack.append(neighbor)
    return (parents, depths) if len(parents) == len(faces) else None


def a_star(start: Face | None, end: Face | None, dist_func=None):
    """Find an unblocked face path and its cost, or (None, inf)."""
    if start is None or end is None:
        return None, inf

    distance = dist_func or euclidean_distance
    frontier = [(0, start, 0)]
    parents = {}
    costs = {start: 0}

    while frontier:
        _, current, cost = heapq.heappop(frontier)
        if cost > costs[current]:
            continue  # Superseded by a better route to this face.
        if current == end:
            path = [end]
            while current in parents:
                current = parents[current]
                path.append(current)
            return path[::-1], cost

        for edge in current.edges:
            if edge.is_blocked or edge.twin is None:
                continue
            neighbor = edge.twin.face
            candidate = cost + distance(current, neighbor)
            if candidate < costs.get(neighbor, inf):
                parents[neighbor] = current
                costs[neighbor] = candidate
                priority = candidate + distance(neighbor, end)
                heapq.heappush(frontier, (priority, neighbor, candidate))

    return None, inf
