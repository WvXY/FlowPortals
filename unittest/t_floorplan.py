from pathlib import Path

import numpy as np
import pytest

from e_setup import build_layout, load_case
from f_layout import FLayout
from g_primitives import Point
from u_cdt import CDT
from u_geometry import remove_vertex, split_half_edge
from u_obj_loader import UObjLoader

ASSETS = Path(__file__).resolve().parents[1] / "assets"


@pytest.mark.parametrize(
    "path", sorted(ASSETS.glob("*.obj")), ids=lambda p: p.stem
)
def test_bundled_floor_plans(path):
    data = UObjLoader.load(path)
    layout = build_layout(data)
    assert layout.rooms
    assert all(face.room in layout.rooms for face in layout.faces)
    assert all(edge.is_outer or edge.twin.twin is edge for edge in layout.edges)
    if data.edges is None:
        # Implicit polygons close from the last input vertex to the first.
        assert len(layout.border_edges) == len(data.verts)
        assert len(layout.faces) == len(data.verts) - 2


def test_triangulation_arrays_and_unconstrained_diagonal():
    vertices = [(0, 0), (1, 0), (1, 1), (0, 1)]
    mesh = CDT()
    mesh.insert_vertices(vertices)
    mesh.insert_edges()
    mesh.erase_outer_triangles()

    np.testing.assert_array_equal(mesh.get_vertices(to_numpy=True), vertices)
    np.testing.assert_array_equal(
        mesh.get_triangles(to_numpy=True),
        [tri.vertices for tri in mesh.get_triangles()],
    )
    edges = mesh.get_edges()
    assert len(edges) == 5
    assert len(edges - mesh.get_fixed_edges()) == 1
    np.testing.assert_array_equal(
        mesh.get_edges(to_numpy=True), [(e.v1, e.v2) for e in sorted(edges)]
    )


def test_invalid_constraint_rejected_before_triangulation():
    with pytest.raises(ValueError, match="Constraint outside vertex range"):
        FLayout().create([(0, 0), (1, 0), (0, 1)], [(0, 3)])


def test_room_generation():
    layout = build_layout(UObjLoader.load("/assets/fp_w_walls_3.obj"))
    assert len(layout.rooms) == 5
    assert sorted(len(room.faces) for room in layout.rooms) == [2, 4, 4, 4, 8]
    assert sum(room.get_area() for room in layout.rooms) == pytest.approx(
        sum(face.area for face in layout.faces)
    )
    for face in layout.faces:
        assert face in face.room.faces
        for edge in face.edges:
            if not edge.is_outer and not edge.is_blocked:
                assert edge.twin.face.room is face.room
    assert np.array_equal(layout.adj_m, layout.adj_m.T)
    assert not layout.adj_m.diagonal().any()


def test_layout_numbering_and_reinitialization_are_independent():
    first, config = load_case(1)
    other, _ = load_case(2)
    assert first.get_by_vid(0) != other.get_by_vid(0)
    entrance = first.get_by_eid(config.front_door[0])
    assert entrance is not other.get_by_eid(entrance.eid)
    assert entrance.is_outer
    assert (entrance.ori.vid, entrance.to.vid) == (4, 3)
    for layout, size in ((first, 5), (other, 6)):
        original = layout.adj_m.copy()
        layout.init_rooms()
        layout.set_room_connections()
        assert sorted(r.rid for r in layout.rooms) == list(range(size))
        assert np.array_equal(original, layout.adj_m)
    first.clear()
    assert not first.rooms and not first.edges and not first.faces
    assert len(other.rooms) == 6


def test_split_and_remove_preserve_wall_and_connectivity():
    layout = FLayout()
    layout.fixed_edges = [(0, 2)]
    layout.gen_mesh([(0, 0), (1, 0), (1, 1), (0, 1)], [(0, 1, 2), (0, 2, 3)])
    diagonal = layout.get_by_eid(2)
    assert diagonal.twin.twin is diagonal
    assert diagonal.is_blocked and diagonal.twin.is_blocked
    originals = layout.verts.copy(), layout.edges.copy(), layout.faces.copy()
    start, end = Point([0.7, 0.2]), Point([0.2, 0.7])
    assert layout.find_path(start, end) is None

    vertices, edges, faces = split_half_edge(diagonal, [0.5, 0.5])
    layout.append(vertices, edges, faces)
    assert len(layout.faces) == 4
    assert len(vertices[0].edges) == 8
    assert edges[0].is_blocked and edges[0].twin.is_blocked
    assert layout.find_path(start, end) is None
    layout.remove(*remove_vertex(vertices[0]))
    assert (layout.verts, layout.edges, layout.faces) == originals
    assert layout.find_path(start, end) is None


def test_large_room_does_not_use_the_python_call_stack():
    n = 1500
    vertices = [(i // 2, i % 2) for i in range(n + 2)]
    triangles = [(i + 1 - i % 2, i + i % 2, i + 2) for i in range(n)]
    layout = FLayout()
    layout.gen_mesh(vertices, triangles)
    layout.init_rooms()
    assert len(layout.rooms) == 1
    assert len(layout.get_by_rid(0).faces) == n
