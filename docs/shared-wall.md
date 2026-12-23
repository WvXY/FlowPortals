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

## Five more layouts with 0.9 m doors

The [extended suite](../results/shared-wall-layouts.csv) uses the same paired
training and validation protocol, with 0.9 m doors, a 0.20 m nominal gap and
one 1.8 m opening as the equal-width control. These are medians of the mean
**walk** on 5,000 held-out trips per layout. The first four distance columns
use the flow objective. The last column repeats the one-to-two comparison
without optimizing entrance access.

| Layout | 1 door | 2 doors | 3 doors | 1 wide | 1 → 2, flow | 1 → 2, walk only |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 × 12 m rooms | 6.906 m | 5.149 m | 4.873 m | 6.721 m | 25.4% | 8.9% |
| 10 × 1.5 m corridor beside a 10 × 5.5 m room | 5.875 m | 4.644 m | 4.501 m | 5.539 m | 21.0% | 5.6% |
| 10 × 7 m plan with a diagonal divider | 4.822 m | 4.560 m | 4.522 m | 4.721 m | 5.4% | 4.3% |
| 8 × 3.6 m rooms, 3.6 m divider | 5.809 m | 5.608 m | 5.595 m | 5.659 m | 3.5% | 0.8% |
| 5 × 5 m rooms, centered entry | 4.103 m | 4.012 m | 3.974 m | 4.031 m | 2.2% | 2.7% |

Two separated doors beat one 1.8 m opening for all five seeds in every layout
under both objectives. The benefit can be small: only 1.9 cm per trip in the
square rooms under flow, versus 1.57 m in the long rooms. The third door saved
another 5.4% in the long rooms, but less than 1% on three layouts. Both room
shape and entrance location vary here, so these are not isolated effects of
wall length. None of the comparisons include door cost or hardware clearance.

All 200 placements passed the independent route-length check. In this CSV,
`centers_m` measures distance from the first divider endpoint specified in
`LAYOUTS`, including along the sloped wall. The separate gallery tests cover
reopening optimized plans with repeated connections in Harbor Clinic,
Courtyard Office, Prism Library and the nested rooms. Those plans are not
part of the two-convex-room distance check.

## Reproduce the experiment

From the repository root with the Python environment active:

```bash
python e_shared_wall.py --csv results/shared-wall.csv
python e_shared_wall.py --suite --csv results/shared-wall-layouts.csv
python -m pytest -q unittest/t_shared_wall.py
```

The published runs use MCMC. To compare local updates with the same training
and validation trips, try `python e_shared_wall.py --method adam --seeds 1`
or `--method gd`. Both methods keep door order and the minimum gap. New CSVs
include the method name; use a separate output path for each experiment.

Without `--suite`, the script uses [Twin Studios](../examples/twin-studios.json): two empty 5 × 6 m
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
uncut segment, cuts farthest first, then moves jambs in place. In MCMC, each wall with
multiple doors proposes one randomly selected slide 75% of the time and a rigid
translation otherwise. Proposals reflect at neighbors or wall ends. Door order
is fixed. Studio enforces a 0.20 m clear gap between nominal openings on the
same segment; the lower-level `DoorSystem` accepts `min_gap` in normalized
units. Without repeated pairs, MCMC can also change wall segments. Gradient
methods stay on their initial segments regardless of the number of openings.

A second opening creates a cycle. The normal `layout.find_paths` picks a
corridor using triangle centers before shortening it with the funnel algorithm.
For parallel doors, `evaluate_flow` also routes trips with all but one opening
of each repeated pair masked, without changing the mesh. It keeps the shortest
actual walk among those alternatives and the original route. With up to 16
combinations, it tries all joint choices across consecutive walls. Beyond
that it tries one pair at a time to avoid exponential work. This remains a
heuristic on more complex cyclic layouts.

For two convex rooms the independent check is geometric. Same-room trips are
straight. For a cross-room trip, intersect its straight line with the wall,
clamp that crossing to each opening, and take the shortest of the resulting
two-segment paths. As in the existing mesh, the walkable interval is 95% of
nominal width. The script checks every held-out route against this calculation
within 0.0000001 m. `centroid_misses` counts the old router's longer walks at
the **same** final door coordinates, not a second optimization.
