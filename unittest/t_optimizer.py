import numpy as np
import pytest

from e_benchmark import benchmark
from e_multi_optimize import create_optimizer, optimization_frames
from e_setup import create_door_system, load_case
from g_primitives import Point
from o_optimizer import MHOptimizer
from s_door_component import DoorComponent
from s_door_system import DoorSystem
from s_ecs import ECS


@pytest.mark.parametrize(
    "case,initial_score",
    [(0, 2.06689104), (1, 1.64506087), (2, 1.85315747)],
)
def test_seeded_experiments_match_the_original_objective(case, initial_score):
    optimizer, config = create_optimizer(case)
    optimizer.init()
    assert optimizer.prev_score == pytest.approx(initial_score)
    best = optimizer.run(2, sigma=config.sigma)
    assert best <= initial_score + 1e-7
    assert optimizer.f(optimizer.layout, optimizer.samples) == pytest.approx(
        best
    )
    assert not optimizer.has_started


def assert_mesh_consistent(layout):
    assert sum(len(r.faces) for r in layout.rooms) == len(layout.faces)
    for face in layout.faces:
        assert face in face.room.faces
        assert len(face.edges) == 3
        for edge in face.edges:
            assert edge in layout.edges and edge.face is face
            assert edge in edge.ori.edges and edge in edge.to.edges
            assert edge.next.prev is edge and edge.prev.next is edge
            if edge.twin:
                assert edge.twin in layout.edges and edge.twin.twin is edge
                assert edge.twin.ori is edge.to and edge.twin.to is edge.ori
                assert edge.twin.is_blocked == edge.is_blocked


@pytest.mark.parametrize("case", [0, 1, 2])
def test_door_changes_and_rejection_restore_the_mesh(case):
    layout, config = load_case(case)
    original = layout.verts.copy(), layout.edges.copy(), layout.faces.copy()
    system = create_door_system(layout, config)
    initial = system.get_states()
    assert_mesh_consistent(layout)
    for delta in (0.00001, 1, -1):
        system.move_all_by(delta)
        assert_mesh_consistent(layout)
        system.reject()
        assert system.get_states() == initial
        assert_mesh_consistent(layout)
    system.deactivate_all()
    assert (layout.verts, layout.edges, layout.faces) == original
    assert_mesh_consistent(layout)


def test_fixed_entrance_does_not_skip_later_doors():
    layout, _ = load_case(0)
    ecs = ECS()
    entrance = DoorComponent(None, None)
    entrance.need_optimization = False
    ecs.add_door_component(entrance)
    door = DoorComponent(layout.get_by_rid(0), layout.get_by_rid(1))
    ecs.add_door_component(door)
    system = DoorSystem(ecs, layout, rng=np.random.RandomState(1))
    system.activate_all()
    original = [v.xy.copy() for v in door.verts]
    system.propose(sigma=0.001)
    assert door.ratio != 0.5
    assert system.xy_to_ratio(
        door, system.ratio_to_xy(door, door.ratio)
    ) == pytest.approx(door.ratio)
    system.reject()
    assert door.ratio == 0.5
    np.testing.assert_allclose([v.xy for v in door.verts], original)


def test_animation_steps_once_per_frame_and_restores_best():
    optimizer, config = create_optimizer(0)
    config.iterations = 3
    config.sigma = 0
    initial = optimizer.system.get_states()
    assert list(optimization_frames(optimizer, config)) == [1, 2, 3, None]
    assert optimizer.T == pytest.approx(config.temperature * 0.99**3)
    assert optimizer.system.get_states() == initial
    assert not optimizer.has_started
    with pytest.raises(RuntimeError):
        optimizer.step()


def test_decaying_proposals_restart(monkeypatch):
    optimizer, config = create_optimizer(0, sigma_decay=0.5)
    scales = []
    propose = optimizer.system.propose

    def capture(sigma):
        scales.append(sigma)
        propose(sigma=sigma)

    monkeypatch.setattr(optimizer.system, "propose", capture)
    optimizer.run(3, sigma=0.02)
    assert scales == pytest.approx([0.02, 0.01, 0.005])
    config.iterations = 2
    config.sigma = 0.02
    list(optimization_frames(optimizer, config))
    assert scales[-2:] == pytest.approx([0.02, 0.01])


def test_search_improves_training_and_held_out_scores():
    _, _, fixed, held_fixed = benchmark(0, sigma=0.001, sigma_decay=1)
    _, _, tuned, held_tuned = benchmark(0)
    assert fixed == pytest.approx(1.98593021)
    assert tuned < fixed
    assert held_tuned < held_fixed


def test_offset_outside_the_entrance_wall_uses_entrance_center():
    opt, _ = create_optimizer(0)
    entrance = next(
        d for d in opt.system.ecs.doors.values() if not d.need_optimization
    )
    entrance.bind_edge = next(
        edge
        for edge in opt.layout.get_outer_walls()
        if edge.ori.y == edge.to.y == 0
    )
    entrance.e_len = entrance.bind_edge.get_length()
    assert np.isfinite(opt.f(opt.layout, opt.samples))


def test_unreachable_trips_are_not_free():
    opt, _ = create_optimizer(0)
    outside = Point([-1, -1])
    assert opt.f(opt.layout, [opt.samples[0], outside]) == float("inf")


def test_headless_run_and_objective_failure_rollback():
    layout, config = load_case(0)
    system = create_door_system(layout, config)
    original = system.get_states()
    scores = iter([1.0, 0.0, 100.0])
    optimizer = MHOptimizer(layout, system, lambda *_: next(scores), 0.01, [])
    assert optimizer.run(2, sigma=0.001) == 0
    assert optimizer.losses == [0]
    assert system.get_states() != original
    best = system.get_states()
    scores = iter([0])
    optimizer.init()
    with pytest.raises(StopIteration):
        optimizer.step()
    assert system.get_states() == best
