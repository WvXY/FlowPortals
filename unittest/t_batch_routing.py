from itertools import pairwise

import numpy as np
import pytest

from e_multi_optimize import create_optimizer
from e_setup import make_sample_points
from g_navmesh import NavMesh
from g_primitives import Point
from o_loss_func import mean_path_loss, traffic_loss_func
from u_path_finding import a_star, corridor_finder


@pytest.mark.parametrize("case_id", [0, 1, 2])
def test_batched_routes_match_scalar_routes_across_door_moves(case_id):
    optimizer, _ = create_optimizer(case_id)
    mesh, system = optimizer.layout, optimizer.system
    pairs = list(pairwise(optimizer.samples[:25]))
    pairs += [pairs[0], pairs[0][::-1], (pairs[0][0], pairs[0][0])]
    pairs.append((Point([-1, -1]), pairs[0][0]))

    def check_routes():
        reference = [mesh.find_path(start, end) for start, end in pairs]
        assert mesh.find_paths(iter(pairs)) == reference
        return [
            traffic_loss_func(path) if path else np.inf for path in reference
        ]

    original = check_routes()
    for delta in (0.002, 1.0, -1.0):
        system.move_all_by(delta)
        check_routes()
        system.reject()
        np.testing.assert_allclose(check_routes(), original)


@pytest.mark.parametrize("case_id", [0, 2])
def test_prepared_portals_follow_the_directed_face_path(case_id):
    optimizer, _ = create_optimizer(case_id)
    mesh = optimizer.layout
    faces = sorted(mesh.faces, key=lambda face: face.fid)
    route = corridor_finder(faces)
    portals = corridor_finder(faces, portal=lambda edge: (edge.ori, edge.to))
    for a in faces[::3]:
        for b in faces[::3]:
            expected, _ = a_star(a, b)
            assert route(a, b) == expected
            assert portals(a, b) == mesh.get_portals(expected)
    assert portals(None, faces[0]) is None


def test_boundary_points_and_chunked_batches():
    mesh = NavMesh()
    assert mesh.locate_points([Point([0, 0])]) == [None]
    assert mesh.find_paths([]) == []
    mesh.gen_mesh(
        [(0, 0), (1, 0), (1, 1), (0, 1), (0.5, 0)],
        [(0, 1, 2), (0, 2, 3), (0, 4, 1)],
    )
    # Force the opposite iteration order. Door centers and other boundary
    # points must still pick the first-created face in both routing paths.
    mesh.faces = sorted(mesh.faces, key=lambda f: f.fid, reverse=True)
    points = [Point([0, 0]), Point([0.5, 0.5]), Point([0.3, 0]), Point([2, 1])]
    expected = [mesh.get_point_inside_face(p) for p in points]
    assert expected == [mesh.get_by_fid(0)] * 3 + [None]
    assert mesh.locate_points(points * 6000) == expected * 6000
    assert mesh.locate_points([]) == []


def test_disconnected_components_and_unreachable_pairs():
    mesh = NavMesh()
    mesh.fixed_edges = [(0, 2)]
    mesh.gen_mesh([(0, 0), (1, 0), (1, 1), (0, 1)], [(0, 1, 2), (0, 2, 3)])
    a, b, c = Point([0.8, 0.2]), Point([0.2, 0.8]), Point([0.6, 0.3])
    assert mesh.find_paths([(a, b), (a, c), (b, a)]) == [None, [a, c], None]
    assert mean_path_loss(mesh, [a, b, a, c]) == pytest.approx(
        traffic_loss_func([a, c])
    )
    assert mean_path_loss(mesh, [a, b]) == float("inf")


def test_batched_sampling_preserves_seeded_proposals():
    optimizer, _ = create_optimizer(1)
    mesh = optimizer.layout
    rng = np.random.RandomState(123)
    reference = np.random.RandomState(123)
    points = make_sample_points(mesh, 40, rng=rng)
    expected = []
    while len(expected) < len(points):
        p = Point(reference.random(2))
        if mesh.is_inside(p):
            expected.append(p.xy)
    np.testing.assert_array_equal([p.xy for p in points], expected)
    assert rng.random() == reference.random()
