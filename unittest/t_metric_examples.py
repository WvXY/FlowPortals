"""Check that metric copies work as both plain OBJs and editable Studio plans."""

import json
from math import dist, isfinite
from pathlib import Path

import pytest

from e_setup import build_layout
from u_obj_loader import UObjLoader
from u_studio import _Floor, import_obj, optimize, prepare

METRIC = Path(__file__).resolve().parents[1] / "assets" / "metric"


def test_local_studio_serves_maze_maps_only_as_json():
    from e_studio import FILES, TYPES

    assert TYPES[".json"] == "application/json"
    for path in METRIC.rglob("*.json"):
        url = "/assets/metric/" + path.relative_to(METRIC).as_posix()
        assert FILES[url] == path
    assert not any(path.suffix == ".obj" for path in FILES.values())


def test_metric_pairs_have_sources():
    stems = {p.stem for p in METRIC.glob("*.obj")}
    assert stems == {p.stem for p in METRIC.glob("*.json")}
    assert stems == {p.stem for p in METRIC.parent.glob("*.obj")}
    assert {p.stem for p in (METRIC / "parallel").glob("*.json")} <= stems


@pytest.mark.parametrize(
    "path",
    sorted(METRIC.rglob("*.json")),
    ids=lambda p: p.relative_to(METRIC).as_posix(),
)
def test_metric_plan(path):
    plan = json.loads(path.read_text(encoding="utf-8"))
    source = METRIC / (path.stem + ".obj")
    raw = import_obj(source.read_text(encoding="utf-8"), plan["name"])
    assert raw["walls"] == plan["walls"]
    mesh = build_layout(UObjLoader.load(source))
    assert len(mesh.rooms) == len(plan["labels"]) >= 2
    assert all(f.area > 0 for f in mesh.faces)
    floor = _Floor(raw["walls"])
    assert 9 <= floor.scale <= 36
    pairs = set()
    for door in plan["doors"]:
        width = door["width"]
        assert width in {0.9, 1.0, 1.4, 1.5, 1.6, 2.0}
        wall, ratio = floor.snap(door["at"], width / floor.scale)
        run = wall.get_length() * floor.scale
        assert min(ratio, 1 - ratio) * run >= width / 2 + 0.39999
        if 1.2 < width <= 1.8:  # Space to either side for a two-panel slider.
            assert min(ratio, 1 - ratio) * run >= width - 1e-5
        pairs.add(frozenset((wall.face.room, wall.twin.face.room)))
    assert (len(pairs) < len(plan["doors"])) == (path.parent.name == "parallel")
    edge, ratio = floor.snap(plan["entrance"])
    assert (
        edge.is_outer
        and min(ratio, 1 - ratio) * edge.get_length() * floor.scale >= 0.9
    )
    settings = {"samples": 40, "iterations": 3, "seed": 13}
    view = prepare(plan, settings)
    assert not view["message"]
    assert {r["name"] for r in view["rooms"]} == {
        label["name"] for label in plan["labels"]
    }
    assert all(
        dist(a["at"], b["at"]) < 1e-6
        for a, b in zip(view["plan"]["doors"], plan["doors"], strict=True)
    )
    *steps, final = optimize(view["plan"], settings)
    assert all(isfinite(frame["trial"]) for frame in steps)
    assert len(final["result"]["traffic"]) == settings["samples"] - 1
    assert (
        final["result"]["metrics"]["score"] <= view["metrics"]["score"] + 1e-7
    )
