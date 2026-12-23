# How much does a second door help?

[Python optimizer](optimization.md) · [Experiment](../e_shared_wall.py) · [Per-run results](../results/shared-wall.csv)

On this layout, **a second 1.1 m door cut the typical mean walk by 12.1%**
when optimizing walking plus entrance access. A third saved another 1.3%.
The first change saved 54–63 cm per trip across the five paired runs; the
second saved 5–6 cm. These are placement results, not a cost optimum.

![Door placements and matched walking routes for one, two and three doors under both objectives](shared-wall.png)

| Training objective | Openings | All trips (m) | Cross-room (m) | Entrance access (m) |
| --- | ---: | ---: | ---: | ---: |
| Flow | 1 × 1.1 m | 4.827 | 6.876 | 1.681 |
| Flow | 2 × 1.1 m | 4.244 | 5.702 | 1.598 |
| Flow | 3 × 1.1 m | 4.190 | 5.594 | 1.599 |
| Flow | 1 × 2.2 m | 4.515 | 6.248 | 1.860 |
| Walk | 1 × 1.1 m | 4.349 | 5.914 | 3.390 |
| Walk | 2 × 1.1 m | 4.212 | 5.639 | 2.401 |
| Walk | 3 × 1.1 m | 4.184 | 5.582 | 2.024 |
| Walk | 1 × 2.2 m | 4.255 | 5.726 | 3.315 |

**Why the objective matters.** Flow puts the single door near the entrance,
leaving a detour for people at the far end. With two doors it keeps one near
that entrance and moves the other toward the rest of the traffic. Without the
entrance term, one door is already near the middle, and the gain from a second
falls to **3.1%**. At equal total width, two separated openings beat a single
2.2 m opening by 6.0% for flow and 1.0% for walking alone. These percentages
compare unrounded medians. The no-wall straight-line lower bound on the same
trips is 4.176 m, so a third door leaves little room for more improvement.

**Routing check.** At the two-door flow placements, the original centroid
router took a longer route on a median 547 of 2,483 cross-room trips. All 40
restored solutions passed the independent shortest-distance check below.

## Reproduce the experiment

From the repository root with the Python environment active:

```bash
python e_shared_wall.py --csv results/shared-wall.csv
python -m pytest -q unittest/t_shared_wall.py
```

The script uses [Twin Studios](../examples/twin-studios.json): two empty 5 × 6 m
rectangles, a shared wall at `x = 5`, and an entrance at `(3.5, 6)`. Doors start
at the centers of equal subdivisions of the wall. The two-door case starts at
`y = 1.5` and `4.5` m measured from the top. The wider single opening controls
for the total nominal width of two doors. It is not a construction recommendation.

- **Training:** seeds 0–4, each with 100 area-uniform points (99 successive
  trips) sampled before cutting doors. Each search gets 200 proposals with the
  Studio defaults. Within a seed the training endpoints are identical, not the
  random moves. The optimizer retains its best training placement.
- **Validation:** the same 5,000 held-out trips (2,483 cross-room), seed 2026,
  for every run. Successive trips share an endpoint. Reported distances are
  medians of five per-run means, not 25,000 independent observations.
- **Flow:** the existing normalized traffic term plus twice the mean entrance
  distance to the nearest door center for each connected room pair. Additional
  doors on one connection do not give that connection more weight.
- **Walk:** optimize the traffic term alone, using the same scaling. Entrance
  distance is still measured. The CSV's `train_loss` uses the selected objective;
  `held_out_flow` always includes entrance access.

## Try a placement in Python

```python
from u_studio import example, optimize, prepare

plan = example("twin-studios")
plan["doors"] = [{"at": [5, y], "width": 1.1} for y in (1.5, 4.5)]
print(prepare(plan)["metrics"])
for frame in optimize(plan, {"seed": 0}):
    if "result" in frame:
        print(frame["result"]["plan"]["doors"], frame["result"]["metrics"])
```

The Python-backed Studio accepts these plans. The browser-only TypeScript
engine still expects one door per room pair. The experiment fixes the door
count; it does not optimize construction cost, swings, or crowd capacity.

## Geometry and routing

For a plan with a repeated room pair, the Python prototype holds **all** door
assignments to their original wall segments. It measures each position on the
uncut segment, cuts farthest first, then moves jambs in place. Each wall with
multiple doors proposes one randomly selected slide 75% of the time and a rigid
translation otherwise. Proposals reflect at neighbors or wall ends. Door order
is fixed. Studio enforces a 0.20 m clear gap between nominal openings on the
same segment; the lower-level `DoorSystem` accepts `min_gap` in normalized
units. With no repeated pairs the original segment-changing search still runs.

A second opening creates a cycle. The normal `layout.find_paths` picks a
corridor using triangle centers before shortening it with the funnel algorithm.
For parallel doors, `evaluate_flow` also routes each trip with all but one
opening of the repeated pair masked in turn, without changing the mesh. It
keeps the shortest actual walk among those alternatives and the original
route. This costs an extra routing batch per opening in each repeated pair.
On larger cyclic plans it is a heuristic: it does not enumerate every combination
of doors for multiple repeated pairs.

For two rectangles the independent check is geometric. Same-room trips are
straight. For a cross-room trip, intersect its straight line with the wall,
clamp that crossing to each opening, and take the shortest of the resulting
two-segment paths. As in the existing mesh, the walkable interval is 95% of
nominal width. The script checks every held-out route against this calculation
within 0.0000001 m. `centroid_misses` counts the old router's longer walks at
the **same** final door coordinates, not a second optimization.
