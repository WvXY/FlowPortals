import numpy as np
import pytest

from u_loader import ULoader
from u_obj_loader import UObjLoader


def test_obj_remaps_duplicate_vertices_in_lines_and_faces(tmp_path):
    path = tmp_path / "plan.obj"
    path.write_text(
        "v 0 0 0\n  v  2 0 0\nv 2 0 1\nv 0 0 0\n"
        "l 4 2 3 1 # closed triangle\nf -1/1 -3/2 -2/3\n"
    )
    data = UObjLoader.load(path)
    np.testing.assert_allclose(data.vertices, [[0, 1], [1, 1], [1, 0.5]])
    assert data.edges == [(0, 1), (1, 2), (2, 0)]
    assert data.faces == [(0, 1, 2)]


def test_project_cases_resolve_outside_the_repository(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    config, data = ULoader.load_config().get_config_and_obj(0)
    assert config.file_name == "fp_w_walls_2"
    assert data.vertices.shape == (8, 2)


@pytest.mark.parametrize(
    "contents",
    [
        "# empty",
        "v 0 0",
        "v 0 0 0",
        "v 0 0 0\nl 0 1",
        "v 0 0 0\nv 1 0 0\nl 1 3",
    ],
)
def test_invalid_obj_data(tmp_path, contents):
    path = tmp_path / "invalid.obj"
    path.write_text(contents)
    with pytest.raises(ValueError):
        UObjLoader.load(path)
