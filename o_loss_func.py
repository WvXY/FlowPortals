from itertools import pairwise

import numpy as np

from g_primitives import Point


def traffic_loss_func(path):
    return sum(np.linalg.norm(a.xy - b.xy) for a, b in pairwise(path))


loss_func = traffic_loss_func


def mean_path_loss(layout, samples):
    """Mean length of reachable, disjoint sample pairs for single-door runs."""
    if len(samples) % 2:
        raise ValueError("Expected an even number of sample points")
    total = 0.0
    count = 0
    for start, end in zip(samples[::2], samples[1::2]):
        path = layout.find_path(start, end)
        if path:
            total += traffic_loss_func(path)
            count += 1
    return total / count if count else float("inf")


def flow_loss(layout, samples, *, system):
    """Multi-door objective: successive trips plus weighted entrance access."""
    if len(samples) < 2:
        raise ValueError("Expected at least two sample points")
    traffic = 0.0
    for start, end in pairwise(samples):
        path = layout.find_path(start, end)
        if path:
            traffic += traffic_loss_func(path)
    # Preserve the original experiment's normalization and entrance weight.
    traffic /= len(samples) / 2

    entrance = None
    destinations = []
    for door in system.ecs.doors.values():
        pos = system.ratio_to_xy(door, door.ratio)
        if door.need_optimization:
            destinations.append(Point(pos))
        else:
            entrance = Point(pos - [0, 0.01])
    if entrance is None:
        raise ValueError("Flow loss requires a fixed entrance")

    access = 0.0
    for end in destinations:
        path = layout.find_path(entrance, end)
        if path is None:
            path = [entrance, end]
        access += traffic_loss_func(path) / len(destinations)
    return traffic + 2 * access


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
