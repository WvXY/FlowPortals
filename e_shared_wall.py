"""Compare fixed door counts across two-room layouts on paired held-out trips."""

import argparse
import csv
from concurrent.futures import ProcessPoolExecutor
from itertools import pairwise
from math import isclose
from statistics import median

import numpy as np

from o_loss_func import evaluate_flow, traffic_loss_func
from o_optimizer import METHODS
from u_studio import _Floor, _samples, _Study, example

# Outer dimensions, partition endpoints and entrance in metres (screen axes).
LAYOUTS = {
    "square": ((10, 5), ([5, 0], [5, 5]), [0, 2.5]),
    "deep": ((16, 3.6), ([8, 0], [8, 3.6]), [6.5, 3.6]),
    "long": ((6, 12), ([3, 0], [3, 12]), [1.5, 12]),
    "corridor": ((10, 7), ([0, 1.5], [10, 1.5]), [0, 0.75]),
    "sloped": ((10, 7), ([3, 0], [7, 7]), [2, 7]),
}


def study_plan(layout, count, width):
    if layout == "twin-studios":
        plan = example(layout)
    else:
        (w, h), wall, entrance = LAYOUTS[layout]
        corners = [[0, 0], [w, 0], [w, h], [0, h], [0, 0]]
        plan = {
            "name": layout,
            "walls": [*pairwise(corners), wall],
            "entrance": entrance,
        }
    a, b = np.array(plan["walls"][-1])
    plan["doors"] = [
        {"at": (a + (b - a) * (i + 0.5) / count).tolist(), "width": width}
        for i in range(count)
    ]
    return plan


def exact_walk(points, centers, width):
    """Exact two-convex-room walk in metres, with x=0 along the divider."""
    a, b = points[:-1], points[1:]
    lengths = np.linalg.norm(a - b, axis=1)
    cross = a[:, 0] * b[:, 0] < 0
    a, b = a[cross], b[cross]
    # Clamp the straight crossing to each walkable interval (95% of nominal
    # width in the mesh). The best constrained crossing is at that point.
    y = a[:, 1] - a[:, 0] * (b[:, 1] - a[:, 1]) / (b[:, 0] - a[:, 0])
    half = 0.95 * width / 2
    centers = np.asarray(centers)
    at = np.clip(y[:, None], centers - half, centers + half)
    via = np.hypot(a[:, :1], at - a[:, 1:]) + np.hypot(b[:, :1], at - b[:, 1:])
    lengths[cross] = via.min(axis=1)
    return lengths, cross


def run_case(
    count, width, objective, settings, held_out, *, name="twin-studios"
):
    plan = study_plan(name, count, width)
    study = _Study(plan, settings, False)
    system, layout = study.system, study.floor.layout
    opts = study.options

    def loss(mesh, samples):
        score, paths = evaluate_flow(mesh, samples, system=system)
        if objective == "walk" and paths:
            # Keep the traffic term's original scale and cooling schedule.
            return 2 * sum(map(traffic_loss_func, paths)) / len(samples)
        return score

    optimizer = study.optimizer(loss)
    best = optimizer.run(opts["iterations"], sigma=opts["sigma"])
    if not isclose(best, loss(layout, study.samples), rel_tol=1e-9):
        raise RuntimeError("The optimizer did not restore the best placement.")

    # Express the independent distance check in wall-local coordinates.
    # The oracle uses the original plan, not the cut mesh or its corridors.
    a, b = np.array(plan["walls"][-1])
    along = (b - a) / np.linalg.norm(b - a)
    normal = np.array([along[1], -along[0]])
    centers = sorted(
        round(float((p - a) @ along), 8) for p in study.positions()
    )
    points = np.array([p.xy for p in held_out])
    screen = study.floor.origin + points * [1, -1] * study.floor.scale
    expected, cross = exact_walk(
        (screen - a) @ np.column_stack((normal, along)), centers, width
    )
    score, paths = evaluate_flow(layout, held_out, system=system)
    lengths = np.array(list(map(traffic_loss_func, paths))) * study.floor.scale
    np.testing.assert_allclose(lengths, expected, rtol=0, atol=1e-7)
    access = score * study.floor.scale / 2 - lengths.sum() / len(held_out)
    legacy = layout.find_paths(pairwise(held_out), centroid_baseline=True)
    baseline = (
        np.array(list(map(traffic_loss_func, legacy))) * study.floor.scale
    )
    return {
        "method": opts["method"],
        "objective": objective,
        "doors": count,
        "width_m": width,
        "seed": opts["seed"],
        "centers_m": " ".join(map(str, centers)),
        "train_loss": best,
        "held_out_flow": score,
        "walk_m": lengths.mean(),
        "cross_m": lengths[cross].mean(),
        "access_m": access,
        "cross_trips": int(cross.sum()),
        "centroid_misses": int(np.sum(baseline > expected + 1e-7)),
    }


def benchmark(name, seeds, iterations, method="mcmc"):
    floor = _Floor(study_plan(name, 1, 0.9)["walls"])
    validation = _samples(floor.layout, 5001, np.random.RandomState(2026))
    width = 1.1 if name == "twin-studios" else 0.9
    # The single wide opening controls for total width of the two doors.
    cases = [(1, width), (2, width), (3, width), (1, 2 * width)]
    rows = []
    for objective in ("flow", "walk"):
        for count, span in cases:
            runs = [
                run_case(
                    count,
                    span,
                    objective,
                    {"seed": seed, "iterations": iterations, "method": method},
                    validation,
                    name=name,
                )
                for seed in range(seeds)
            ]
            rows.extend(runs)
            walk, cross, access, misses = [
                median(r[k] for r in runs)
                for k in ("walk_m", "cross_m", "access_m", "centroid_misses")
            ]
            print(
                f"{name:13} {objective:6} {count:2} x {span:.1f}    {walk:6.3f}   {cross:6.3f}   {access:6.3f}  {misses:6g}",
                flush=True,
            )
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--seeds",
        type=int,
        default=5,
        help="Number of paired training seeds, starting at 0",
    )
    parser.add_argument("--iterations", type=int, default=200)
    parser.add_argument("--method", choices=METHODS, default="mcmc")
    parser.add_argument(
        "--suite",
        action="store_true",
        help="Run five additional layouts with 0.9 m doors instead of Twin Studios",
    )
    parser.add_argument(
        "--csv", help="Write one row per run, including coordinates in metres"
    )
    args = parser.parse_args()
    if not 1 <= args.seeds <= 2026:
        parser.error("Use 1 to 2026 training seeds; seed 2026 is held out.")
    print(
        f"{args.method}: median held-out distances (m), 5000 trips; misses = longer centroid routes"
    )
    print("layout        target doors x width  walk    cross   access  misses")
    if args.suite:
        with ProcessPoolExecutor(max_workers=len(LAYOUTS)) as pool:
            jobs = {
                name: pool.submit(
                    benchmark, name, args.seeds, args.iterations, args.method
                )
                for name in LAYOUTS
            }
            rows = [
                dict(layout=name, **row)
                for name, job in jobs.items()
                for row in job.result()
            ]
    else:
        rows = benchmark(
            "twin-studios", args.seeds, args.iterations, args.method
        )
    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8") as stream:
            writer = csv.DictWriter(
                stream, fieldnames=rows[0].keys(), lineterminator="\n"
            )
            writer.writeheader()
            writer.writerows(rows)


if __name__ == "__main__":
    main()
