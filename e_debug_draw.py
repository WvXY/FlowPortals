"""Animate door movement on a configured layout with geometry IDs."""

from pathlib import Path

from matplotlib.animation import FuncAnimation

from e_setup import create_door_system, load_case
from u_visualization import Visualizer


def main(case_id=0):
    layout, config = load_case(case_id)
    system = create_door_system(layout, config)
    vis = Visualizer()

    def draw_frame(iteration):
        if iteration:
            system.move_all_by(0.01)
        vis.clear().draw_mesh(layout, debug_text="vef").set_axis(
            title=f"Iteration: {iteration}", axis_off=True
        )
        return (vis.get_fig(),)

    animation = FuncAnimation(
        vis.get_fig(),
        draw_frame,
        frames=config.iterations + 1,
        init_func=lambda: (),
        interval=100,
        repeat=False,
    )
    output_dir = Path("results")
    output_dir.mkdir(exist_ok=True)
    animation.save(output_dir / f"dbg-{config.file_name}.gif", writer="pillow")


if __name__ == "__main__":
    main()
