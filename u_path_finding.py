import heapq
from math import inf

import numpy as np

from g_primitives import Face


def euclidean_distance(a, b):
    return np.linalg.norm(a.xy - b.xy)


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
