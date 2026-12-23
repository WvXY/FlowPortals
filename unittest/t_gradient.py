"""Numerical and integration checks for local wall optimization."""

import numpy as np
import pytest
from t_optimizer import assert_mesh_consistent

from e_benchmark import main as benchmark_main
from e_multi_optimize import create_optimizer, optimization_frames
from o_optimizer import GradientOptimizer, MHOptimizer


def test_benchmark_compares_methods_and_counts_probes(monkeypatch, capsys):
    monkeypatch.setattr(
        "sys.argv",
        [
            "e_benchmark.py",
            "--case",
            "1",
            "--method",
            "all",
            "--iterations",
            "1",
        ],
    )
    benchmark_main()
    _, *lines = capsys.readouterr().out.splitlines()
    assert [line.split()[1:3] for line in lines] == [
        ["mcmc", "2"],
        ["gd", "10"],
        ["adam", "10"],
    ]


def test_mcmc_remains_default_and_all_methods_use_the_same_trips():
    original, _ = create_optimizer(1, seed=17)
    assert isinstance(original, MHOptimizer)
    for method in ("gd", "adam"):
        opt, config = create_optimizer(1, seed=17, method=method)
        np.testing.assert_array_equal(
            [p.xy for p in opt.samples], [p.xy for p in original.samples]
        )
        edges, ratios = opt.system.get_states()
        initial = opt.f(opt.layout, opt.samples)
        config.iterations = 5
        assert list(optimization_frames(opt, config)) == [1, 2, 3, 4, 5, None]
        assert opt.best_score < initial
        assert opt.f(opt.layout, opt.samples) == pytest.approx(opt.best_score)
        assert opt.system.get_states()[0] == edges
        assert opt.best_ratio[-1] == ratios[-1]  # Fixed entrance.
        assert_mesh_consistent(opt.layout)


@pytest.mark.parametrize("method", ["gd", "adam"])
def test_wall_distance_steps_and_restart(method):
    opt, _ = create_optimizer(
        1, method=method, learning_rate=0.001, sigma_decay=0.5
    )
    doors = [d for d in opt.system.ecs.doors.values() if d.need_optimization]
    slopes = np.array([0.5, -1, -2, 1.5])

    def centers():
        return np.array([d.ratio * d.e_len for d in doors])

    def loss(*_):
        return slopes @ centers()

    opt.f = loss
    initial = centers()
    state = opt.system.get_states()
    direction = slopes if method == "gd" else slopes / (abs(slopes) + 1e-8)
    opt.init()
    opt.step()
    np.testing.assert_allclose(
        centers(), initial - 0.001 * direction, atol=1e-12
    )
    assert opt.evaluations == 1 + 2 * len(doors) + 1
    opt.run(1)  # Continue rather than reinitialize.
    np.testing.assert_allclose(
        centers(), initial - 0.0015 * direction, atol=1e-12
    )
    assert len(opt.losses) == opt.steps == 2
    opt.system.load_manually(*state)
    slopes = -slopes
    opt.run(1)
    np.testing.assert_allclose(
        centers(), initial + 0.001 * direction, atol=1e-12
    )
    assert len(opt.losses) == opt.steps == 1


def test_one_sided_difference_and_projection_at_wall_ends():
    opt, _ = create_optimizer(0, method="gd", learning_rate=1)
    door = next(iter(opt.system.ecs.doors.values()))
    edge = door.bind_edge
    low, high = door.move_limit
    opt.system.manually_load_history(door, edge, low)
    opt.f = lambda *_: -door.ratio * door.e_len
    opt.run(2)
    assert opt.evaluations == 5  # Baseline + inward probe and trial per step.
    assert door.bind_edge is edge and door.ratio == high
    assert_mesh_consistent(opt.layout)


@pytest.mark.parametrize("failure_at", [1, 2, 3])
def test_probe_or_trial_exception_rolls_back_geometry(failure_at):
    opt, _ = create_optimizer(0, method="adam")
    system = opt.system
    state = system.get_states()
    door = next(iter(system.ecs.doors.values()))
    vertices = [v.xy.copy() for v in door.verts]
    scores = iter(range(failure_at))
    opt.f = lambda *_: next(scores)
    opt.init()
    with pytest.raises(StopIteration):
        opt.step()
    assert opt.steps == 0 and not opt.losses
    assert system.get_states() == state
    np.testing.assert_allclose([v.xy for v in door.verts], vertices)
    assert_mesh_consistent(opt.layout)


@pytest.mark.parametrize("method", ["gd", "adam"])
def test_infeasible_probe_falls_back_and_invalid_trial_is_rejected(method):
    opt, _ = create_optimizer(0, method=method)
    original = opt.system.get_states()
    scores = iter([1, np.inf, 0.9, np.inf])
    opt.f = lambda *_: next(scores)
    opt.init()
    opt.step()
    assert opt.system.get_states() == original
    assert opt.losses == [] and opt.prev_score == 1
    opt.end()


def test_adam_restores_best_after_overshooting():
    opt, _ = create_optimizer(0, method="adam", learning_rate=0.02)
    door = next(iter(opt.system.ecs.doors.values()))
    target = door.ratio * door.e_len + 0.02
    opt.f = lambda *_: (door.ratio * door.e_len - target) ** 2
    best = opt.run(2)
    assert opt.losses[1] > opt.losses[0] == best
    assert opt.f(None, None) == best


@pytest.mark.parametrize(
    "overrides",
    [{"method": "unknown"}, {"learning_rate": 0}, {"difference_step": np.nan}],
)
def test_invalid_gradient_settings(overrides):
    with pytest.raises(ValueError):
        GradientOptimizer(None, None, None, [], **overrides)
