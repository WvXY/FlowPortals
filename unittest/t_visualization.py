from matplotlib import pyplot as plt

from e_multi_optimize import create_optimizer
from u_visualization import Visualizer


def test_mesh_drawing_batches_artists_and_preserves_state():
    optimizer, _ = create_optimizer(2)
    mesh = optimizer.layout
    next(iter(mesh.edges)).visit()
    before = {edge for edge in mesh.edges if edge.is_visited}
    vis = Visualizer(dpi=72)
    try:
        vis.draw_mesh(mesh, debug_text="e").set_axis(axis_off=True)
        assert len(vis.ax.collections) == 3
        assert not vis.ax.patches
        assert len(vis.ax.texts) == sum(
            edge.is_outer or edge.eid < edge.twin.eid for edge in mesh.edges
        )
        assert {edge for edge in mesh.edges if edge.is_visited} == before
        for door in optimizer.system.ecs.doors.values():
            vis.draw_door(door)
        assert len(vis.ax.lines) == sum(
            door.need_optimization
            for door in optimizer.system.ecs.doors.values()
        )
        assert len(vis.ax.collections) == 4  # One fixed entrance marker.
        vis.fig.canvas.draw()
    finally:
        plt.close(vis.fig)
