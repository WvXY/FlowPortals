"""Time the optimizer without rendering and score independent walking trips."""

import argparse
from math import isclose, isfinite
from statistics import median
from time import perf_counter

import numpy as np

from e_multi_optimize import create_optimizer
from e_setup import make_sample_points
from o_optimizer import METHODS
from u_loader import ULoader


def benchmark(
    case_id,
    *,
    repeat=1,
    seed=None,
    sigma=None,
    sigma_decay=None,
    method=None,
    iterations=None,
    learning_rate=None,
    difference_step=None,
    include_evaluations=False,
):
    """Time fresh runs with identical seeds, excluding setup and validation."""
    if repeat < 1:
        raise ValueError("repeat must be positive")
    if iterations is not None and iterations < 1:
        raise ValueError("iterations must be positive")
    times = []
    for _ in range(repeat):
        optimizer, config = create_optimizer(
            case_id,
            seed=seed,
            sigma_decay=sigma_decay,
            method=method,
            learning_rate=learning_rate,
            difference_step=difference_step,
        )
        if iterations is not None:
            config.iterations = iterations
        scale = config.sigma if sigma is None else sigma
        start = perf_counter()
        score = optimizer.run(config.iterations, sigma=scale)
        times.append(perf_counter() - start)
        restored = optimizer.f(optimizer.layout, optimizer.samples)
        if not isfinite(score) or not isclose(restored, score, rel_tol=1e-8):
            raise RuntimeError(
                f"Invalid or unrestored result for {config.file_name}"
            )

    # Use the same held-out trips for every proposal schedule and training seed.
    validation_seed = 2026 if config.random_seed != 2026 else 2027
    validation = make_sample_points(
        optimizer.layout, 1000, rng=np.random.RandomState(validation_seed)
    )
    held_out = optimizer.f(optimizer.layout, validation)
    if not isfinite(held_out):
        raise RuntimeError(
            f"Unreachable validation trip for {config.file_name}"
        )
    result = config.file_name, median(times), score, held_out
    if include_evaluations:
        return (*result, optimizer.evaluations)
    return result


def main():
    cases = ULoader.load_config().case_ids()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--case", type=int, choices=cases, help="Default: all cases"
    )
    parser.add_argument(
        "--repeat", type=int, default=1, help="Report median runtime"
    )
    parser.add_argument("--seed", type=int, help="Override the training seed")
    parser.add_argument(
        "--method",
        choices=(*METHODS, "all"),
        help="Compare all methods or override the configured method",
    )
    parser.add_argument("--iterations", type=int, help="Steps per run")
    parser.add_argument("--learning-rate", type=float, help="GD/Adam rate")
    parser.add_argument("--difference-step", type=float, help="Probe distance")
    parser.add_argument(
        "--sigma", type=float, help="Initial MCMC proposal scale"
    )
    parser.add_argument(
        "--sigma-decay",
        type=float,
        help="Proposal or learning rate decay per step",
    )
    args = parser.parse_args()
    if args.repeat < 1 or (args.iterations is not None and args.iterations < 1):
        parser.error("--repeat and --iterations must be positive")
    print(
        f"{'Case':<20} {'Method':<6} {'Evals':>6} {'Seconds':>9} {'Best':>10} {'Held-out':>10}"
    )
    for case in cases if args.case is None else [args.case]:
        method = args.method or ULoader.get_config(case).method
        for choice in METHODS if method == "all" else [method]:
            name, seconds, score, held_out, evaluations = benchmark(
                case,
                include_evaluations=True,
                repeat=args.repeat,
                seed=args.seed,
                sigma=args.sigma,
                sigma_decay=args.sigma_decay,
                method=choice,
                iterations=args.iterations,
                learning_rate=args.learning_rate,
                difference_step=args.difference_step,
            )
            print(
                f"{name:<20} {choice:<6} {evaluations:6} {seconds:9.3f} {score:10.6f} {held_out:10.6f}",
                flush=True,
            )


if __name__ == "__main__":
    main()
