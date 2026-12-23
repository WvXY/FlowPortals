import heapq
from dataclasses import dataclass
from itertools import pairwise
from math import dist, inf

from g_primitives import Face


def euclidean_distance(a, b):
    return dist(a.xy, b.xy)


@dataclass(slots=True, eq=False)
class _Branch:
    face: Face
    parent: "_Branch | None" = None
    depth: int = 0
    up: object = None
    down: object = None


def corridor_finder(faces, *, portal=None, blocked=(), tree_only=False):
    """Route faces, optionally returning oriented portal data instead of faces.

    On trees, store both crossing directions once, not once per trip. Keep
    all state local to this evaluation: a proposal can change the mesh.
    """
    tree = _root_tree(faces, portal, blocked)
    if tree is not None:

        def route(start, end):
            if start is None or end is None:
                return None
            a, b = tree[start], tree[end]
            left, right = [], []
            while a is not b:
                if a.depth >= b.depth:
                    left.append(a.up)
                    a = a.parent
                else:
                    right.append(b.down)
                    b = b.parent
            if portal is None:
                left.append(a.face)
            left.extend(reversed(right))
            return left

        return route

    if tree_only:
        return None  # More than one corridor may connect the same faces.
    centers = {face: tuple(face.center) for face in faces}

    def distance(a, b):
        return dist(centers[a], centers[b])

    def route(start, end):
        path = a_star(start, end, distance, blocked=blocked)[0]
        if path is None or portal is None:
            return path
        return [portal(a.get_shared_edge(b)) for a, b in pairwise(path)]

    return route


def _root_tree(faces, portal, blocked):
    if not faces:
        return None
    root = _Branch(next(iter(faces)))
    nodes = {root.face: root}
    stack = [root]
    while stack:
        node = stack.pop()
        for edge in node.face.edges:
            if edge.twin is None or edge.is_blocked or edge in blocked:
                continue
            neighbor = edge.twin.face
            if edge.twin.is_blocked:
                return None  # Not an undirected passage.
            if node.parent is not None and neighbor is node.parent.face:
                continue
            if neighbor in nodes:
                return None  # Cycle: corridor choice requires a search.
            child = _Branch(neighbor, node, node.depth + 1)
            if portal is None:
                child.up = child.down = neighbor
            else:
                child.up, child.down = portal(edge.twin), portal(edge)
            nodes[neighbor] = child
            stack.append(child)
    return nodes if len(nodes) == len(faces) else None


def a_star(start: Face | None, end: Face | None, dist_func=None, *, blocked=()):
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
            if edge.is_blocked or edge.twin is None or edge in blocked:
                continue
            neighbor = edge.twin.face
            candidate = cost + distance(current, neighbor)
            if candidate < costs.get(neighbor, inf):
                parents[neighbor] = current
                costs[neighbor] = candidate
                priority = candidate + distance(neighbor, end)
                heapq.heappush(frontier, (priority, neighbor, candidate))

    return None, inf
