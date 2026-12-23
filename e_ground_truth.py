"""Sweep a door along a wall and plot the loss at each position."""

import matplotlib.pyplot as plt

from e_setup import build_layout, make_sample_points, single_door_system
from o_loss_func import mean_path_loss
from u_obj_loader import UObjLoader
from u_visualization import Visualizer


def sweep(layout, system, samples, iterations):
    door = system.ecs.get_door_component(0)
    losses = []
    for _ in range(iterations):
        system.move_all_by(0.02)
        center = system.ratio_to_xy(door, door.ratio)
        losses.append((center, mean_path_loss(layout, samples)))
    system.deactivate_all()
    return losses


def main(sample_size=400, iterations=80):
    layout = build_layout(UObjLoader.load("/assets/2r1d_loss.obj"))
    system = single_door_system(layout, eid=35, ratio=0.16)
    samples = make_sample_points(None, sample_size, rng=system.rng)
    losses = sweep(layout, system, samples, iterations)

    vis = Visualizer()
    vis.draw_mesh(layout).set_axis()
    scores = [score for _, score in losses]
    xs, ys = zip(*(center for center, _ in losses))
    points = vis.ax.scatter(xs, ys, c=scores, cmap="viridis")
    vis.fig.colorbar(points, ax=vis.ax)
    vis.save("2r1d_loss.svg")

    fig, ax = plt.subplots()
    ax.plot(scores)
    fig.savefig("loss_func_plot.svg")
    plt.show()


if __name__ == "__main__":
    main()
