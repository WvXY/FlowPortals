from math import inf
from types import SimpleNamespace

import pytest

from g_navmesh import NavMesh
from g_primitives import Face, Point
from u_obj_loader import UObjLoader
from u_path_finding import a_star


@pytest.mark.parametrize(
    "name,origin,destination,waypoints",
    [
        ("fp_wo_wall_2", [0.2, 0.9], [0.1, 0.2], [11]),
        (
            "fp_wo_wall_4",
            [0.78, 0.83],
            [0.67, 0.8],
            [34, 33, 28, 25, 24, 22, 21, 20, 8, 9, 13],
        ),
    ],
)
def test_navmesh_paths(name, origin, destination, waypoints):
    mesh = NavMesh()
    mesh.from_obj_data(UObjLoader.load(f"/assets/{name}.obj"))
    start, end = Point(origin), Point(destination)
    path = mesh.find_path(start, end)
    assert path[0] is start
    assert path[-1] is end
    assert [point.vid for point in path[1:-1]] == waypoints


def test_boundary_and_degenerate_faces():
    mesh = NavMesh()
    mesh.gen_mesh([(0, 0), (1, 0), (0, 1), (0.5, 0)], [(0, 1, 2), (0, 3, 1)])
    assert mesh.is_inside(Point([0.3, 0.7]))
    assert mesh.is_inside(Point([0, 0]))
    assert not mesh.is_inside_face(Point([0.5, 0]), mesh.get_by_fid(1))
    assert mesh.find_path(Point([0, 0]), Point([1, 1])) is None


def test_a_star_updates_the_priority_of_an_already_queued_face():
    start, a, b, c, d, end = [Face() for _ in range(6)]
    costs = {
        (start, a): 9,
        (start, b): 1,
        (start, c): 3,
        (b, a): 1,
        (a, d): 1,
        (c, end): 4,
        (d, end): 1,
    }
    for origin, target in costs:
        origin.edges.append(
            SimpleNamespace(is_blocked=False, twin=SimpleNamespace(face=target))
        )

    def distance(origin, target):
        return costs.get((origin, target), 0)

    # The cheaper path through B must move A ahead of C in the queue.
    assert a_star(start, end, distance) == ([start, b, a, d, end], 4)
    assert a_star(start, start) == ([start], 0)
    assert a_star(end, start, distance) == (None, inf)
