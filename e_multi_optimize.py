"""Optimize a configured layout, with or without the animation."""

from functools import partial

from e_setup import create_door_system, load_case, make_sample_points
from o_loss_func import flow_loss
from o_optimizer import make_optimizer


def create_optimizer(
    case_id=0,
    *,
    seed=None,
    sigma_decay=None,
    method=None,
    learning_rate=None,
    difference_step=None,
):
    """Build an independent run; optional overrides leave the TOML untouched."""
    layout, config = load_case(case_id)
    if seed is not None:
        config.random_seed = seed
    if sigma_decay is not None:
        config.sigma_decay = sigma_decay
    if method is not None:
        config.method = method
    if learning_rate is not None:
        config.learning_rate = learning_rate
    if difference_step is not None:
        config.difference_step = difference_step
    system = create_door_system(layout, config)
    samples = make_sample_points(layout, config.sample_size, rng=system.rng)
    objective = partial(flow_loss, system=system)
    optimizer = make_optimizer(
        layout,
        system,
        objective,
        samples,
        method=config.method,
        temperature=config.temperature,
        sigma_decay=config.sigma_decay,
        learning_rate=config.learning_rate,
        difference_step=config.difference_step,
    )
    return optimizer, config


def optimization_frames(optimizer, config, *, include_initial=False):
    """Advance once per iteration, then yield the restored best state."""
    optimizer.init()
    if include_initial:
        yield 0
    for iteration in range(1, config.iterations + 1):
        optimizer.step(sigma=config.sigma)
        yield iteration
    optimizer.end()
    yield None


def main(
    case_id=0,
    *,
    output=None,
    fps=20,
    flat=False,
    mesh=False,
    orbit=False,
    iterations=None,
    method=None,
    learning_rate=None,
    difference_step=None,
):
    # Keep Matplotlib out of the headless optimizer and benchmark imports.
    from u_dashboard import Dashboard

    optimizer, config = create_optimizer(
        case_id,
        method=method,
        learning_rate=learning_rate,
        difference_step=difference_step,
    )
    if iterations is not None:
        config.iterations = iterations
    view = Dashboard(
        optimizer.system, config, optimizer, flat=flat, mesh=mesh, orbit=orbit
    )
    frames = optimization_frames(optimizer, config, include_initial=True)
    return view.play(frames, output=output, fps=fps)


if __name__ == "__main__":
    from u_dashboard import playback_args

    main(**playback_args(__doc__))
