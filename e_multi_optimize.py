"""Optimize a configured layout, with or without the animation."""

from functools import partial

from e_setup import create_door_system, load_case, make_sample_points
from o_loss_func import flow_loss
from o_optimizer import MHOptimizer


def create_optimizer(case_id=0, *, seed=None, sigma_decay=None):
    """Build an independent run; optional overrides leave the TOML untouched."""
    layout, config = load_case(case_id)
    if seed is not None:
        config.random_seed = seed
    if sigma_decay is not None:
        config.sigma_decay = sigma_decay
    system = create_door_system(layout, config)
    samples = make_sample_points(layout, config.sample_size, rng=system.rng)
    objective = partial(flow_loss, system=system)
    optimizer = MHOptimizer(
        layout,
        system,
        objective,
        config.temperature,
        samples,
        sigma_decay=config.sigma_decay,
        rng=system.rng,
    )
    return optimizer, config


def optimization_frames(optimizer, config):
    """Advance once per iteration, then yield the restored best state."""
    optimizer.init()
    for iteration in range(1, config.iterations + 1):
        optimizer.step(sigma=config.sigma)
        yield iteration
    optimizer.end()
    yield None


def main(case_id=0):
    from matplotlib.animation import FuncAnimation

    from u_visualization import Visualizer

    optimizer, config = create_optimizer(case_id)
    vis = Visualizer()

    def draw_frame(iteration):
        vis.clear().draw_mesh(optimizer.layout)
        for door in optimizer.system.ecs.doors.values():
            vis.draw_door(door)
        title = (
            "Result"
            if iteration is None
            else (f"Iteration: {iteration} | Score: {optimizer.prev_score:.3f}")
        )
        vis.set_axis(
            title=f"{title} | Best Score: {optimizer.best_score:.3f}",
            axis_off=True,
        )
        return (vis.get_fig(),)

    # Matplotlib can initialize the figure more than once. Never step from
    # the draw callback or the initialization callback.
    animation = FuncAnimation(
        vis.get_fig(),
        draw_frame,
        frames=optimization_frames(optimizer, config),
        init_func=lambda: (),
        interval=100,
        repeat=False,
        cache_frame_data=False,
    )
    vis.show()
    return animation


if __name__ == "__main__":
    main()
