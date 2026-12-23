"""Inspect mesh geometry as doors move along shared walls."""

from pathlib import Path

from e_setup import create_door_system, load_case
from u_dashboard import Dashboard, playback_args


def movement_frames(system, iterations):
    yield 0
    for iteration in range(1, iterations + 1):
        system.move_all_by(0.01)
        yield iteration
    yield None


def main(
    case_id=0, *, output=None, fps=10, iterations=None, show=False, labels="all"
):
    layout, config = load_case(case_id)
    system = create_door_system(layout, config)
    if iterations is not None:
        config.iterations = iterations
    if output is None and not show:
        output = Path("results") / f"dbg-{config.file_name}.gif"
    view = Dashboard(system, config, flat=True, mesh=True)
    view.scene.id_mode = "All IDs" if labels == "all" else labels.capitalize()
    return view.play(
        movement_frames(system, config.iterations), output=output, fps=fps
    )


if __name__ == "__main__":
    main(**playback_args(__doc__, debug=True))
