import json
from math import dist, hypot

import pytest

from u_studio import example, import_obj, optimize, prepare

BOX = [[[0, 0], [8, 0]], [[8, 0], [8, 5]], [[8, 5], [0, 5]], [[0, 5], [0, 0]]]
T = BOX + [[[3, 0], [3, 5]], [[3, 2], [8, 2]]]
SETTINGS = {"iterations": 12, "samples": 30, "seed": 2}


def test_edit_and_connect():
    label = {"name": "Kitchen", "at": [1, 3]}
    door = {"at": [3.001, 1], "width": 0.8, "hinge": -1, "swing": 1}
    raw = {"walls": T, "labels": [label], "doors": [door], "furnished": True}
    single = prepare({"walls": BOX})
    assert len(single["rooms"]) == 1 and single["metrics"] is None
    partial = prepare(raw)
    assert (
        partial["routes"] == []
        and partial["message"]
        and partial["metrics"] is None
    )
    assert partial["plan"]["entrance"] is None
    with pytest.raises(ValueError):
        next(optimize(raw))
    view = prepare(raw, SETTINGS, connect=True)
    plan = view["plan"]
    assert plan["doors"][0] == dict(door, at=[3, 1])
    assert len(plan["doors"]) == 2 and plan["entrance"] is not None
    assert door["at"] == [3.001, 1] and plan["furnished"]
    assert [r["name"] for r in view["rooms"]] == [
        row["name"] for row in plan["labels"]
    ]
    assert label in plan["labels"]
    assert sorted(r["area"] for r in view["rooms"]) == pytest.approx(
        [10, 15, 15]
    )
    assert len(view["walls"]) == 10
    for wall, segment in zip(view["walls"], plan["walls"], strict=True):
        a, b = segment
        assert a < b and segment == [wall["a"], wall["b"]]
        if len(wall["rooms"]) == 1:
            dx, dy = wall["inward"]
            assert hypot(dx, dy) == pytest.approx(1)
            assert 0 < (a[0] + b[0]) / 2 + dx < 8
            assert 0 < (a[1] + b[1]) / 2 + dy < 5
    # Removing one branch of the T merges the two straight segments.
    walls = [w for w in plan["walls"] if w != [[3, 2], [8, 2]]]
    merged = prepare({"walls": walls, "doors": [door]})
    assert len(merged["walls"]) == 7 and "entrance" in merged["message"]


def test_split_intersections_and_overlap():
    plan = prepare({"walls": BOX})["plan"]
    plan["walls"].extend([[[4, 0], [4, 5]], [[0, 1], [8, 1]], [[2, 1], [7, 1]]])
    view = prepare(plan, connect=True)
    assert len(view["walls"]) == 12 and len(view["rooms"]) == 4
    assert len(view["plan"]["doors"]) == 3
    assert all(r["at"][0] != 4 for r in view["rooms"])
    assert prepare(view["plan"]) == view


def test_auto_repair_after_wall_removal():
    # The two upper doors now connect the same rooms and the third lost its wall.
    plan = {
        "walls": T[:-1],
        "doors": [{"at": [3, 1]}, {"at": [3, 3.5]}, {"at": [5, 2]}],
        "labels": [None, {"at": [1, 2], "name": None}],
    }
    view = prepare(plan, connect=True)
    # Both valid doors survive; only the one that lost its wall is removed.
    assert view["metrics"]
    assert [door["at"] for door in view["plan"]["doors"]] == [[3, 1], [3, 3.5]]
    assert all(r["name"] == f"Room {r['id'] + 1}" for r in view["rooms"])
    assert (
        prepare({"walls": BOX, "labels": None})["rooms"][0]["name"] == "Room 1"
    )
    with pytest.raises(ValueError):
        prepare(plan)


def test_obj_and_json_round_trip():
    text = """v 0 0 0
v 8 0 0
v 8 0 5
v 0 0 5
l 1 2 3 4 1  # boundary
v 3 0 0
v 3 0 5
l -2/1 -1/2
"""
    xz = import_obj(text, "Loft")
    xy = import_obj(text.replace(" 0 5", " 5 0"), "Loft")
    assert xy == xz
    view = prepare(xz, SETTINGS, connect=True)
    assert len(view["rooms"]) == 2 and view["plan"]["name"] == "Loft"
    assert sum(r["area"] for r in view["rooms"]) == pytest.approx(40)
    restored = prepare(
        json.loads(json.dumps(view, allow_nan=False))["plan"], SETTINGS
    )
    assert restored == view


@pytest.mark.parametrize("index, count", [(0, 2), (1, 5), (2, 6)])
def test_examples(index, count):
    plan = example(index)
    assert plan["entrance"] and len(plan["doors"]) == count - 1
    coords = [p for wall in plan["walls"] for p in wall]
    assert max(max(v) - min(v) for v in zip(*coords)) == pytest.approx(14)
    before = prepare(plan, SETTINGS)
    assert len(before["rooms"]) == count and not before["message"]
    assert before["metrics"]["score"] > 0
    assert prepare(before["plan"], SETTINGS) == before
    assert 8 <= len(before["routes"]) <= 12
    result = list(optimize(plan, SETTINGS))[-1]["result"]
    assert result["metrics"]["score"] <= before["metrics"]["score"]
    assert result["plan"]["entrance"] == before["plan"]["entrance"]
    json.dumps(result, allow_nan=False)


@pytest.mark.parametrize(
    "slug, rooms, doors",
    [
        ("twin-studios", 2, 1),
        ("switchback-gallery", 5, 4),
        ("harbor-clinic", 8, 7),
        ("courtyard-office", 7, 6),
        ("prism-library", 5, 5),
    ],
)
def test_editable_gallery_demos(slug, rooms, doors):
    source = example(slug)
    before = prepare(source)
    assert len(before["rooms"]) == rooms
    assert len(before["plan"]["doors"]) == doors
    assert not before["message"]
    assert {r["name"] for r in before["rooms"]} == {
        r["name"] for r in source["labels"]
    }
    assert prepare(before["plan"]) == before
    *frames, final = optimize(before["plan"], {"iterations": 25})
    after = final["result"]
    assert len(frames) == 25
    assert after["metrics"]["score"] < before["metrics"]["score"]
    assert after["plan"]["entrance"] == source["entrance"]
    assert prepare(after["plan"])["metrics"] == pytest.approx(after["metrics"])
    source["doors"].clear()
    assert len(example(slug)["doors"]) == doors


@pytest.mark.parametrize("unknown", ["not-a-plan", "../configs.toml", -1, None])
def test_gallery_rejects_unlisted_templates(unknown):
    with pytest.raises(ValueError, match="examples gallery"):
        example(unknown)


def test_studio_layout_optimization():
    walls = [
        [[0, 0], [14, 0]],
        [[14, 0], [14, 9.6]],
        [[14, 9.6], [0, 9.6]],
        [[0, 9.6], [0, 0]],
        [[0, 4], [14, 4]],
        [[4.6, 0], [4.6, 4]],
        [[7.6, 0], [7.6, 4]],
        [[10.1, 0], [10.1, 4]],
        [[2.85, 4], [2.85, 5.75]],
        [[2.85, 5.75], [5.8, 5.75]],
        [[5.8, 5.75], [5.8, 9.6]],
        [[11.65, 4], [11.65, 5.75]],
        [[8.2, 5.75], [11.65, 5.75]],
        [[8.2, 5.75], [8.2, 9.6]],
    ]
    at = [[3.6, 4], [5.38, 4], [8.4, 4], [10.95, 4], [5.8, 7.65], [8.2, 7.95]]
    doors = [{"at": p, "width": 0.9, "hinge": -1, "swing": -1} for p in at]
    raw = {"walls": walls, "doors": doors, "entrance": [7, 9.6]}
    initial = prepare(raw, SETTINGS)
    assert len(initial["rooms"]) == 7
    assert initial["plan"]["doors"] == doors
    *progress, final = optimize(initial["plan"], SETTINGS)
    assert [s["step"] for s in progress] == list(range(1, 13))
    scores = [initial["metrics"]["score"]] + [s["score"] for s in progress]
    assert scores == sorted(scores, reverse=True) and scores[-1] < scores[0]
    best = final["result"]
    assert best["metrics"]["score"] == pytest.approx(scores[-1])
    assert best["metrics"] == pytest.approx(
        prepare(best["plan"], SETTINGS)["metrics"]
    )
    assert best["metrics"]["score"] == pytest.approx(
        2 / 14 * (best["metrics"]["walk"] * 29 / 30 + best["metrics"]["access"])
    )
    for door in best["plan"]["doors"]:
        assert door["hinge"] == door["swing"] == -1
    assert [(p[0], p[-1]) for p in initial["routes"]] == [
        (p[0], p[-1]) for p in best["routes"]
    ]
    assert any(len(p) > 2 and dist(p[0], p[-1]) > 0 for p in best["routes"])
    assert best["traffic"] != initial["traffic"]


@pytest.mark.parametrize(
    "plan",
    [
        {},
        {"walls": []},
        {"walls": BOX[:-1]},
        {"walls": [[[0, 0], [0, 0]]]},
        {"walls": BOX + [[[0, 1], [float("nan"), 1]]]},
        {"walls": BOX * 100},
        {"walls": T, "doors": [{"at": [3, 1]}] * 2},
        {"walls": T, "doors": [{"at": [3, 1], "width": 5}]},
        {"walls": T, "doors": [{"at": [1, 2]}]},
        {"walls": BOX, "entrance": [3, 2]},
        {"walls": BOX, "labels": [42]},
        {"walls": T, "furnished": "no"},
    ],
)
def test_invalid_plan(plan):
    with pytest.raises(ValueError):
        prepare(plan)


@pytest.mark.parametrize(
    "settings",
    [
        {"samples": 1},
        {"samples": 1001},
        {"cooling": 0.89},
        {"cooling": 1.01},
        {"iterations": 1001},
        {"sigma": float("inf")},
        {"decay": -1},
        {"seed": True},
        {"temperature": 0},
        {"method": "unknown"},
        {"learning_rate": 0},
        {"difference_step": float("nan")},
        {"objective": "unknown"},
        {"iterations": 2.5},
    ],
)
def test_invalid_settings(settings):
    with pytest.raises(ValueError):
        prepare({"walls": BOX}, settings)


@pytest.mark.parametrize(
    "text",
    [
        "",
        "v 0 1 2",
        "v 0 1 2\nl 0 1",
        "v nan 0 0",
        "v 0 1 2\nl 1 -2",
        "v 0 1 2\nl 1 1 1 1",
        "v 0 0 0\nv 1 0 1\nv 1 2 3\nl 1 2 3 1",
    ],
)
def test_invalid_obj(text):
    with pytest.raises(ValueError):
        import_obj(text, "Input")


def test_comparison_stream_includes_baseline_and_restored_result():
    from e_studio import encode, study

    source = {"plan": example(0), "settings": SETTINGS}
    records = [
        json.loads(encode(record)) for record in study("/api/optimize", source)
    ]
    first, *steps, last = records
    assert first["before"] == prepare(source["plan"], SETTINGS)
    assert len(steps) == SETTINGS["iterations"]
    assert last["result"]["metrics"]["score"] == pytest.approx(
        min(step["score"] for step in steps)
    )
    with pytest.raises(ValueError, match="Divide"):
        next(study("/api/optimize", {"plan": {"walls": BOX}}))


@pytest.mark.parametrize(
    "samples, cooling, decay", [(2, 1, 0.95), (1000, 0.95, 1)]
)
def test_custom_search_schedule(samples, cooling, decay):
    plan = example(0)
    options = {
        "samples": samples,
        "iterations": 3,
        "temperature": 0.0001,
        "cooling": cooling,
        "sigma": 0.025,
        "decay": decay,
        "seed": 7,
    }
    before = prepare(plan, options)
    *frames, final = optimize(plan, options)
    assert len(frames) == 3
    assert len(before["routes"]) == min(samples - 1, 10)
    assert len(before["traffic"]) == samples - 1
    assert [p[-1] for p in before["traffic"][:-1]] == [
        p[0] for p in before["traffic"][1:]
    ]
    assert [p[0] for p in before["traffic"]] == [
        p[0] for p in final["result"]["traffic"]
    ]
    for i, frame in enumerate(frames):
        assert frame["temperature"] == pytest.approx(0.0001 * cooling**i)
        assert frame["sigma"] == pytest.approx(0.025 * decay**i)
    assert final["result"]["metrics"]["score"] <= before["metrics"]["score"]
    # Search-only controls must not change the trips used for comparison.
    assert before == prepare(plan, {"samples": samples, "seed": 7})
    assert before["routes"] != prepare(plan, {**options, "seed": 8})["routes"]


def test_playback_includes_tested_doors_and_routes_even_on_rejection():
    plan = example(0)
    before = prepare(plan, SETTINGS)
    *frames, restored = optimize(plan, SETTINGS)
    assert any(not f["accepted"] for f in frames)
    assert any(f["accepted"] for f in frames)
    assert len({tuple(f["positions"][0]) for f in frames}) > 1
    best = before["metrics"]["score"]
    for frame in frames:
        assert len(frame["positions"]) == len(plan["doors"])
        candidate = dict(
            plan, doors=[dict(plan["doors"][0], at=frame["positions"][0])]
        )
        shown = prepare(candidate, SETTINGS)
        assert frame["trial"] == pytest.approx(shown["metrics"]["score"])
        assert frame["routes"] == shown["routes"]
        best = min(best, frame["trial"])
        assert frame["score"] == pytest.approx(best)
    final = restored["result"]
    assert final["plan"]["entrance"] == before["plan"]["entrance"]
    assert final["metrics"]["score"] == pytest.approx(best)
