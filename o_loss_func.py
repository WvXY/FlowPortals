from collections import defaultdict
from itertools import pairwise, product
from math import hypot, inf, prod

import numpy as np

from g_primitives import Point


def traffic_loss_func(path):
    return sum(hypot(a.x - b.x, a.y - b.y) for a, b in pairwise(path))


loss_func = traffic_loss_func


def mean_path_loss(layout, samples):
    """Mean length of reachable, disjoint sample pairs for single-door runs."""
    if len(samples) % 2:
        raise ValueError("Expected an even number of sample points")
    paths = layout.find_paths(zip(samples[::2], samples[1::2]))
    lengths = [traffic_loss_func(path) for path in paths if path]
    return sum(lengths) / len(lengths) if lengths else float("inf")


def flow_loss(layout, samples, *, system):
    """Multi-door objective: successive trips plus weighted entrance access."""
    return evaluate_flow(layout, samples, system=system)[0]


def _door_masks(groups):
    """Try one opening per repeated pair, including consecutive crossings."""
    choices = []
    for doors in groups.values():
        if len(doors) < 2:
            continue
        sides = {e for d in doors for e in (d.opening, d.opening.twin)}
        choices.append([sides - {d.opening, d.opening.twin} for d in doors])
    if not choices:
        return
    # One-at-a-time masks can miss a good route through two successive
    # walls. Try joint masks when small; bound growth on larger plans.
    if prod(map(len, choices)) <= 16:
        for combination in product(*choices):
            yield set().union(*combination)
    else:
        for masks in choices:
            yield from masks


def _parallel_paths(layout, trips, groups):
    """Compare actual funnel lengths, retaining the unrestricted route too."""
    paths = layout.find_paths(trips)
    for blocked in _door_masks(groups):
        for i, path in enumerate(layout.find_paths(trips, blocked=blocked)):
            if path and (
                not paths[i]
                or traffic_loss_func(path) < traffic_loss_func(paths[i])
            ):
                paths[i] = path
    return paths


def evaluate_flow(layout, samples, *, system):
    """Return the score and the same traffic paths used to compute it."""
    if len(samples) < 2:
        raise ValueError("Expected at least two sample points")
    entrance = None
    groups = defaultdict(list)
    destinations = []
    for door in system.ecs.doors.values():
        pos = system.ratio_to_xy(door, door.ratio)
        if door.need_optimization:
            pair = frozenset(door.rooms)
            groups[pair].append(door)
            destinations.append((pair, Point(pos)))
        else:
            # Keep the legacy entrance offset when it stays on the correct
            # side of the wall. Other wall orientations may point outside.
            entrance = Point(pos - [0, 0.01])
            if not layout.is_inside_face(entrance, door.bind_edge.face):
                entrance = Point(pos)
    if entrance is None:
        raise ValueError("Flow loss requires a fixed entrance")

    trips = list(pairwise(samples))
    traffic_count = len(trips)
    trips.extend((entrance, end) for _, end in destinations)
    paths = _parallel_paths(layout, trips, groups)
    # A disconnected plan must not win by dropping trips or walking through
    # walls. Keep the original normalization for every feasible placement.
    if any(path is None for path in paths):
        return inf, []
    traffic_paths = paths[:traffic_count]
    traffic = sum(map(traffic_loss_func, traffic_paths))
    # A connection counts once even when it has multiple openings.
    nearest = {}
    for (pair, _), path in zip(
        destinations, paths[traffic_count:], strict=True
    ):
        nearest[pair] = min(nearest.get(pair, inf), traffic_loss_func(path))
    access = sum(distance / len(nearest) for distance in nearest.values())
    return traffic / (len(samples) / 2) + 2 * access, traffic_paths


def entrance_loss_func(doors, target_dist=0.1):
    """Pairwise penalty for doors closer than the target distance."""
    loss = 0
    for d in doors:
        for dd in doors:
            if d == dd:
                continue
            dist = np.linalg.norm(d.xy - dd.xy)
            if dist < target_dist:
                loss += (target_dist - dist) ** 2
    return loss
