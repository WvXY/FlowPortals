"""Compare fixed door counts on Twin Studios using paired seeds and held-out trips."""

import argparse
import csv
from itertools import pairwise
from math import isclose
from statistics import median

import numpy as np

from o_loss_func import evaluate_flow, traffic_loss_func
from o_optimizer import MHOptimizer
from u_studio import _Floor, _samples, _Study, example

# A single wider opening controls for the added width of the second door.
CASES = [(1, 1.1), (2, 1.1), (3, 1.1), (1, 2.2)]


def twin_studios(count, width):
    plan = example("twin-studios")
    plan["doors"] = [
        {"at": [5, 6 * (i + 0.5) / count], "width": width} for i in range(count)
    ]
    return plan


def exact_walk(samples, centers, width):
    """Independent geometric oracle, specific to the two 5 m x 6 m rectangles."""
    # Coordinates in metres, positive Y down. No use of the cut mesh or A*.
    points = np.array([(10 * p.x, 6 - 10 * p.y) for p in samples])
    a, b = points[:-1], points[1:]
    lengths = np.linalg.norm(a - b, axis=1)
    cross = (a[:, 0] - 5) * (b[:, 0] - 5) < 0
    a, b = a[cross], b[cross]
    # Clamp the straight crossing to each walkable interval (95% of nominal
    # width in the mesh). The best constrained crossing is at that point.
    y = a[:, 1] + (5 - a[:, 0]) * (b[:, 1] - a[:, 1]) / (b[:, 0] - a[:, 0])
    half = 0.95 * width / 2
    centers = np.asarray(centers)
    at = np.clip(y[:, None], centers - half, centers + half)
    via = np.hypot(5 - a[:, :1], at - a[:, 1:]) + np.hypot(
        5 - b[:, :1], at - b[:, 1:]
    )
    lengths[cross] = via.min(axis=1)
    return lengths, cross


def run_case(count, width, objective, settings, held_out):
    study = _Study(twin_studios(count, width), settings, False)
    system, layout = study.system, study.floor.layout
    opts = study.options

    def loss(mesh, samples):
        score, paths = evaluate_flow(mesh, samples, system=system)
        if objective == "walk" and paths:
            # Keep the traffic term's original scale and cooling schedule.
            return 2 * sum(map(traffic_loss_func, paths)) / len(samples)
        return score

    optimizer = MHOptimizer(
        layout,
        system,
        loss,
        opts["temperature"],
        study.samples,
        cooling=opts["cooling"],
        sigma_decay=opts["decay"],
        rng=system.rng,
    )
    best = optimizer.run(opts["iterations"], sigma=opts["sigma"])
    if not isclose(best, loss(layout, study.samples), rel_tol=1e-9):
        raise RuntimeError("The optimizer did not restore the best placement.")

    centers = sorted(y for _, y in study.positions())
    expected, cross = exact_walk(held_out, centers, width)
    score, paths = evaluate_flow(layout, held_out, system=system)
    lengths = np.array(list(map(traffic_loss_func, paths))) * study.floor.scale
    np.testing.assert_allclose(lengths, expected, rtol=0, atol=1e-7)
    access = score * study.floor.scale / 2 - lengths.sum() / len(held_out)
    legacy = layout.find_paths(pairwise(held_out))
    baseline = (
        np.array(list(map(traffic_loss_func, legacy))) * study.floor.scale
    )
    return {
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--seeds",
        type=int,
        default=5,
        help="Number of paired training seeds, starting at 0",
    )
    parser.add_argument("--iterations", type=int, default=200)
    parser.add_argument(
        "--csv", help="Write one row per run, including coordinates in metres"
    )
    args = parser.parse_args()
    if not 1 <= args.seeds <= 2026:
        parser.error("Use 1 to 2026 training seeds; seed 2026 is held out.")
    floor = _Floor(example("twin-studios")["walls"])
    validation = _samples(floor.layout, 5001, np.random.RandomState(2026))
    rows = []
    print(
        "Median held-out distances (m), 5000 trips; misses = longer centroid routes"
    )
    print("objective  doors x width    walk    cross   access  misses")
    for objective in ("flow", "walk"):
        for count, width in CASES:
            runs = [
                run_case(
                    count,
                    width,
                    objective,
                    {"seed": seed, "iterations": args.iterations},
                    validation,
                )
                for seed in range(args.seeds)
            ]
            rows.extend(runs)
            values = [
                median(r[k] for r in runs)
                for k in ("walk_m", "cross_m", "access_m", "centroid_misses")
            ]
            print(
                f"{objective:9}  {count:3} x {width:.1f}   {values[0]:6.3f}   {values[1]:6.3f}   {values[2]:6.3f}  {values[3]:6g}",
                flush=True,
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
