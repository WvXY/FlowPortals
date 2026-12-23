"""Regression checks for multiple doors between the same two rooms."""

from itertools import pairwise
from math import dist

import numpy as np
import pytest
from t_optimizer import assert_mesh_consistent

from e_shared_wall import LAYOUTS, run_case, study_plan
from g_primitives import Point
from o_loss_func import evaluate_flow, traffic_loss_func
from s_door_component import DoorComponent
from s_door_system import DoorSystem
from s_ecs import ECS
from u_studio import _Floor, _samples, _Study, example, optimize, prepare


def twin(*centers, width=1.1):
    plan = example("twin-studios")
    plan["doors"] = [{"at": [5, y], "width": width} for y in centers]
    return plan


@pytest.mark.parametrize("objective", ["walk", "flow"])
def test_experiment_checks_paired_holdout(objective):
    mesh = _Floor(twin()["walls"]).layout
    held_out = _samples(mesh, 101, np.random.RandomState(2026))
    settings = {"iterations": 5, "samples": 30}
    runs = [run_case(k, 1.1, objective, settings, held_out) for k in (1, 2, 3)]
    assert len({row["cross_trips"] for row in runs}) == 1
    assert runs[0]["centroid_misses"] == 0
    assert all(row["centroid_misses"] > 0 for row in runs[1:])


@pytest.mark.parametrize("name", LAYOUTS)
def test_geometric_oracle_on_new_layouts(name):
    mesh = _Floor(study_plan(name, 2, 0.9)["walls"]).layout
    held_out = _samples(mesh, 101, np.random.RandomState(2026))
    result = run_case(2, 0.9, "flow", {"iterations": 4}, held_out, name=name)
    assert 0 < result["cross_trips"] < 100
    a, b = map(float, result["centers_m"].split())
    assert b - a >= 1.1 - 1e-8


def test_clearance_and_order_without_entrance():
    plan = twin(4, 2.8)
    plan["doors"][1].update(width=0.9, hinge=-1)
    plan.pop("entrance")
    initial = prepare(plan)
    assert "entrance" in initial["message"]
    assert initial["plan"]["doors"][1]["hinge"] == -1
    # 0.55 + 0.45 + 0.2 m exactly fits. Both overlaps and smaller gaps fail.
    for y in (2.801, 3.9, 4):
        plan["doors"][1]["at"][1] = y
        with pytest.raises(ValueError, match="overlap"):
            prepare(plan)


def test_three_cuts_reverse_order_and_restore():
    plan = twin(3, 5, 1)
    study = _Study(plan, None, False)
    layout, system = study.floor.layout, study.system
    assert study.positions() == [[5, 3], [5, 5], [5, 1]]
    assert len(layout.faces) == 4 + 4 * 3
    original = system.get_states()
    assert_mesh_consistent(layout)
    doors = list(system.ecs.doors.values())[:3]
    sides = {edge for d in doors for edge in (d.opening, d.opening.twin)}
    trip = [(Point([0.25, 0.3]), Point([0.75, 0.3]))]
    assert layout.find_paths(trip, blocked=sides) == [None]
    # Scoring and visualization must both take the straight route here.
    assert layout.find_paths(trip) == [list(trip[0])]
    assert layout.find_path(*trip[0]) == list(trip[0])
    _, paths = evaluate_flow(layout, trip[0], system=system)
    assert paths == [list(trip[0])]
    for door in doors:
        assert door.e_len == pytest.approx(0.6)
        assert door.opening.get_length() == pytest.approx(0.11 * 0.95)
        system.step(door, delta=10.1)
        assert min(f.area for f in layout.faces) > 0
        system.reject()
        assert system.get_states() == original
    with pytest.raises(ValueError, match="overlap"):
        system.load_manually(original[0], [0.5, 0.5, 0.5, 0.7])
    assert system.get_states() == original
    for _ in range(50):
        system.propose(sigma=2)
        ys = sorted(y for x, y in study.positions())
        assert 0.55 <= ys[0] and ys[-1] <= 5.45
        assert min(np.diff(ys)) >= 1.3 - 1e-8
        assert min(f.area for f in layout.faces) > 0
        system.reject()
        assert system.get_states() == original
    system.deactivate_all()
    assert_mesh_consistent(layout)
    assert len(layout.faces) == 4 and len(layout.verts) == 6
    assert all(e.is_blocked for e in layout.get_inner_walls())
    system.activate_all()
    assert system.get_states() == original
    assert_mesh_consistent(layout)


def test_opposite_orientations_and_automatic_spacing():
    floor = _Floor(twin()["walls"])
    edge = next(e for e in floor.edges if e.is_inner)
    system = DoorSystem(ECS(), floor.layout, min_gap=0.02)
    for side in (edge, edge.twin):
        door = DoorComponent(side.face.room, side.twin.face.room, 0.11)
        door.bind_edge = side
        system.ecs.add_door_component(door)
    system.activate_all()
    a, b = system.ecs.doors.values()
    assert a.bind_edge is b.bind_edge and a.ratio < b.ratio
    system.deactivate_all()
    a.bind_edge, a.ratio = edge, 0.2
    b.bind_edge, b.ratio = edge.twin, 0.2
    system.activate_all()
    assert sorted([a.ratio, b.ratio]) == pytest.approx([0.2, 0.8])
    system.deactivate_all()
    a.ratio = b.ratio = None
    a.d_len = b.d_len = 0.3
    with pytest.raises(ValueError, match="Not enough"):
        system.activate_all()
    assert len(floor.layout.faces) == 4


def test_shortest_walk_and_nearest_access_are_order_independent():
    settings = {"samples": 300, "seed": 0}
    first = _Study(twin(1, 4.8), settings, False)
    second = _Study(twin(4.8, 1), settings, False)
    view = first.snapshot()
    assert second.snapshot()["metrics"] == pytest.approx(view["metrics"])
    assert view["metrics"]["access"] == pytest.approx(dist([3.5, 6], [5, 4.8]))
    layout = first.floor.layout
    _, paths = evaluate_flow(layout, first.samples, system=first.system)
    assert layout.find_paths(pairwise(first.samples)) == paths
    legacy = layout.find_paths(pairwise(first.samples), centroid_baseline=True)
    assert any(
        traffic_loss_func(a) > traffic_loss_func(b) + 1e-6
        for a, b in zip(legacy, paths)
    )
    for path in view["traffic"]:
        a, b = path[0], path[-1]
        expected = dist(a, b)
        if (a[0] - 5) * (b[0] - 5) < 0:
            y = a[1] + (5 - a[0]) * (b[1] - a[1]) / (b[0] - a[0])
            # For convex rectangles, use the straight crossing if it fits;
            # otherwise the exact minimum touches the nearer jamb.
            half = 1.1 * 0.95 / 2
            points = [[5, min(c + half, max(c - half, y))] for c in (1, 4.8)]
            expected = min(dist(a, p) + dist(p, b) for p in points)
        assert sum(dist(p, q) for p, q in pairwise(path)) == pytest.approx(
            expected, abs=1e-7
        )


def test_two_successive_pairs_use_the_best_joint_crossing():
    plan = example("harbor-clinic")
    plan["doors"][0]["at"] = [1.09, 4.5]
    plan["doors"][5]["at"] = [5.96, 7.5]
    plan["doors"].extend([{"at": [2.5, 4.5]}, {"at": [10.39, 7.5]}])
    study = _Study(plan, None, False)
    floor = study.floor
    # The line to the right jamb of the lower left opening crosses the
    # upper wall through its right opening. Only one bend is necessary.
    a, b = [0.25, 2.39], [12.23, 11.82]
    points = [Point(floor.normal(p)) for p in (a, b)]
    _, paths = evaluate_flow(floor.layout, points, system=study.system)
    jamb = [5.96 + 0.95 * 1.5 / 2, 7.5]
    np.testing.assert_allclose(
        [floor.screen(p.xy) for p in paths[0]], [a, jamb, b], atol=1e-8, rtol=0
    )


def test_parallel_pair_in_a_larger_plan():
    plan = example("switchback-gallery")
    plan["doors"].append({"at": [4, 6.5], "width": 1.0})
    study = _Study(plan, {"samples": 40}, False)
    system, layout = study.system, study.floor.layout
    assert len(study.snapshot()["traffic"]) == 39
    original = system.get_states()
    system.move_all_by(1.25)
    assert_mesh_consistent(layout)
    moved = system.get_states()[1]
    assert moved[0] - moved[4] == pytest.approx(original[1][0] - original[1][4])
    system.reject()
    assert system.get_states() == original
    system.deactivate_all()
    assert_mesh_consistent(layout)
    assert all(
        e.is_blocked
        for e in layout.edges
        if e.twin and e.face.room != e.twin.face.room
    )


@pytest.mark.parametrize("method", ["gd", "adam"])
def test_gradient_updates_preserve_gap_identity_and_entrance(method):
    plan = twin(4, 2.8)
    plan["doors"][1].update(width=0.9, hinge=-1)
    settings = {
        "method": method,
        "samples": 30,
        "iterations": 6,
        "learning_rate": 0.1,
    }
    before = prepare(plan, settings)
    *frames, final = optimize(plan, settings)
    assert len(frames) == 6
    for i, frame in enumerate(frames):
        assert frame["learning_rate"] == pytest.approx(0.1 * 0.99**i)
        assert "temperature" not in frame
        (_, high), (_, low) = frame["positions"]
        assert high - low >= 1.2 - 1e-8
        candidate = dict(
            plan,
            doors=[
                dict(d, at=at)
                for d, at in zip(plan["doors"], frame["positions"])
            ],
        )
        assert prepare(candidate, settings)["metrics"][
            "score"
        ] == pytest.approx(frame["trial"])
    result = final["result"]
    assert result["plan"]["entrance"] == before["plan"]["entrance"]
    assert result["plan"]["doors"][1]["hinge"] == -1
    assert result["metrics"]["score"] == pytest.approx(
        min(before["metrics"]["score"], *(f["trial"] for f in frames))
    )


def test_colliding_targets_project_together_not_in_ecs_order():
    study = _Study(twin(5, 1, 3), None, False)
    system = study.system
    wall = next(iter(system.walls.values()))
    targets = {door: ratio for door, ratio in zip(wall.doors, (0.9, 0.5, 0.1))}
    wall.project(targets)
    wall.validate(targets)
    np.testing.assert_allclose(
        [targets[d] * 6 for d in wall.doors], [1.7, 3, 4.3]
    )


def test_optimization_frames_restore_best_and_preserve_identity():
    plan = twin(4, 1.2)
    plan["doors"][0].update(width=1.3, hinge=-1)
    settings = {"seed": 3, "iterations": 30, "samples": 40, "sigma": 0.1}
    before = prepare(plan, settings)
    *frames, final = optimize(plan, settings)
    result = final["result"]
    assert {f["accepted"] for f in frames} == {True, False}
    assert result["metrics"]["score"] < before["metrics"]["score"]
    assert result["metrics"]["score"] == pytest.approx(
        min(f["trial"] for f in frames)
    )
    assert result["plan"]["doors"][0]["hinge"] == -1
    assert result["metrics"] == pytest.approx(
        prepare(result["plan"], settings)["metrics"]
    )
    for f in frames:
        (x, high), (y, low) = f["positions"]
        assert x == y == 5 and high - low >= 1.4 - 1e-8
    assert list(optimize(plan, settings))[-1] == final


@pytest.mark.parametrize(
    "name, extras",
    [
        ("harbor-clinic", [[3.4, 4.5], [10.5, 7.5]]),
        ("courtyard-office", [[4, 4]]),
        ("prism-library", [[3.8, 3.76]]),
        (0, [[7, 9.1]]),  # Different segments of the same pair of nested rooms.
    ],
)
def test_repeated_pairs_in_gallery_plans(name, extras):
    plan = example(name)
    plan["doors"].extend({"at": p, "width": 0.9} for p in extras)
    settings = {"seed": 1, "samples": 40, "iterations": 12}
    before = prepare(plan, settings)
    *steps, final = optimize(plan, settings)
    best = final["result"]
    assert len(best["plan"]["doors"]) == len(plan["doors"])
    assert all(step["trial"] is not None for step in steps)
    assert best["metrics"]["score"] <= before["metrics"]["score"]
    assert best["metrics"] == pytest.approx(
        prepare(best["plan"], settings)["metrics"]
    )
    assert len(best["traffic"]) == 39
