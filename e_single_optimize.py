"""Optimize a single door between the rooms of a closed-room fixture."""

import argparse

from e_setup import build_layout, make_sample_points, single_door_system
from o_loss_func import mean_path_loss
from o_optimizer import METHODS, make_optimizer
from u_obj_loader import UObjLoader
from u_visualization import Visualizer


def main(case_id=1, sample_size=200, iterations=100, *, method="mcmc"):
    data = UObjLoader.load(f"/assets/fp_closed_rooms_{case_id}.obj")
    layout = build_layout(data)
    system = single_door_system(layout)
    samples = make_sample_points(None, sample_size, rng=system.rng)
    # The single-door MCMC experiment uses constant temperature.
    optimizer = make_optimizer(
        layout, system, mean_path_loss, samples, method=method, cooling=1
    )
    best = optimizer.run(iterations, sigma=0.05)

    vis = Visualizer()
    vis.draw_mesh(layout, debug_text="e").set_axis(
        title=f"Best score: {best:.3f}", axis_off=True
    )
    for start, end in zip(samples[::10], samples[1::10]):
        path = layout.find_path(start, end)
        if path:
            vis.draw_linepath(path, c="g", lw=1)
        else:
            vis.draw_linepath([start, end], linetype="--", c="r", lw=1)
    vis.show()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--method", choices=METHODS, default="mcmc")
    main(**vars(parser.parse_args()))
