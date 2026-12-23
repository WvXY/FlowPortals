from types import SimpleNamespace

import matplotlib.pyplot as plt
import numpy as np
import pytest
from PIL import Image

from e_debug_draw import main as debug_main
from e_debug_draw import movement_frames
from e_multi_optimize import create_optimizer, main, optimization_frames
from u_dashboard import Dashboard
from u_flow_view import _trail


def test_flow_trail_stays_on_the_route_at_a_corner():
    points = np.array([[0, 0], [30, 0], [30, 30]])
    trail, alpha = _trail(points, 0.75)
    assert np.all((trail[:, 0] == 30) | (trail[:, 1] == 0))
    np.testing.assert_allclose(trail[-1], [30, 15])
    assert np.all(np.diff(alpha) >= 0)


def test_rendering_and_camera_controls_do_not_advance_optimizer(monkeypatch):
    optimizer, config = create_optimizer(2)
    config.iterations = 5
    view = Dashboard(optimizer.system, config, optimizer, orbit=True)
    frames = optimization_frames(optimizer, config, include_initial=True)
    monkeypatch.setattr(plt, "show", lambda: None)
    try:
        view.play(frames)
        view.fig.canvas.draw()
        view.draw(next(frames))
        initial_score = optimizer.prev_score
        count = len(view.scene.ax.collections)
        view._key(SimpleNamespace(key=" "))
        assert view.paused
        view._press(SimpleNamespace(button=1, inaxes=view.scene.ax, xdata=200))
        view._rotate(SimpleNamespace(inaxes=view.scene.ax, xdata=290))
        view._release(None)
        assert view.scene.angle == pytest.approx(23)
        assert not view.orbit
        for key in ("d", "t", "m", " "):
            view._key(SimpleNamespace(key=key))
        assert view.scene.flat and view.scene.mesh
        assert not view.scene.flow and not view.paused
        assert optimizer.steps == 0
        for frame in frames:
            view.draw(frame)
        assert len(view.scene.ax.collections) == count
        assert view.finished and not optimizer.has_started
        assert optimizer.steps == config.iterations
        assert view.history[0] == initial_score
        assert min(view.history) == optimizer.best_score
        reference, _ = create_optimizer(2)
        assert optimizer.best_score == reference.run(
            config.iterations, config.sigma
        )
        assert optimizer.best_ratio == reference.best_ratio
    finally:
        plt.close(view.fig)


def test_geometry_inspector_labels_and_layers():
    optimizer, config = create_optimizer(2)
    view = Dashboard(optimizer.system, config, flat=True)
    try:
        frames = movement_frames(optimizer.system, 2)
        view.draw(next(frames))
        view.fig.canvas.draw()
        boxes = [label.get_window_extent() for label in view.scene.labels]
        assert all(box.count_overlaps(boxes) == 1 for box in boxes)
        view._key(SimpleNamespace(key="i"))
        assert view.scene.id_mode == "Edges"
        visible = [label for label in view.scene.labels if label.get_visible()]
        assert len(visible) == sum(
            e.is_outer or e.eid < e.twin.eid for e in optimizer.layout.edges
        )
        for frame in frames:
            view.draw(frame)
        assert view.finished
    finally:
        plt.close(view.fig)


def test_headless_exports_close_figures(tmp_path):
    original = plt.get_fignums()
    png = main(1, iterations=2, mesh=True, output=tmp_path / "result.png")
    with Image.open(png) as still:
        assert still.width > 1500
    gif = debug_main(
        iterations=2, fps=2, labels="faces", output=tmp_path / "plan.gif"
    )
    with Image.open(gif) as movie:
        assert movie.n_frames >= 3
    with pytest.raises(ValueError, match="Choose"):
        main(output=tmp_path / "invalid.txt")
    assert plt.get_fignums() == original
