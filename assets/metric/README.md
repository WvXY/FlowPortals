# Metric floor plans

These 28 editable studies are alternatives to the [original research fixtures](../).
The numbered previews match the table below. Use **Import** in [Studio](../../README.md)
and choose a **JSON** file to see the fitted door positions, widths, swings, room
names and entrance. Choose **OBJ** instead for a clean wall graph with automatic
connections. OBJ import does not read an accompanying JSON file.

Start with [Crescent House](final_1.json) for a compact five-room layout,
[Atrium House](final_2.json) for a six-room plan with a sliding door, or
[Horseshoe Museum](fp_wo_wall_6.json) for a curved footprint with open passages.

![Twenty-eight metric layouts with the interior openings in orange and entrances in green](overview.png)

## Portable examples

Both Python and browser-only Studio can open these plans. Dimensions are the
outer bounding box in metres. The opening count excludes the fixed entrance.

| No. | Studio plan (JSON) | Walls (OBJ) | Width × depth (m) | Rooms | Openings |
| ---: | --- | --- | ---: | ---: | ---: |
| 01 | [Garden Annex](final_0.json) | [final_0.obj](final_0.obj) | 16 × 13.65 | 5 | 4 |
| 02 | [Crescent House](final_1.json) | [final_1.obj](final_1.obj) | 11.59 × 16 | 5 | 4 |
| 03 | [Atrium House](final_2.json) | [final_2.obj](final_2.obj) | 16 × 14.15 | 6 | 5 |
| 04 | [Switchback Workshops](2r1d_loss.json) | [2r1d_loss.obj](2r1d_loss.obj) | 12 × 12 | 2 | 1 |
| 05 | [Twin Classrooms](fp_closed_rooms_0.json) | [fp_closed_rooms_0.obj](fp_closed_rooms_0.obj) | 10 × 10 | 2 | 1 |
| 06 | [Offset Lofts](fp_closed_rooms_1.json) | [fp_closed_rooms_1.obj](fp_closed_rooms_1.obj) | 10 × 10 | 2 | 1 |
| 07 | [Folded Studios](fp_closed_rooms_2.json) | [fp_closed_rooms_2.obj](fp_closed_rooms_2.obj) | 10 × 10 | 2 | 1 |
| 08 | [Lightning Gallery](fp_closed_rooms_3.json) | [fp_closed_rooms_3.obj](fp_closed_rooms_3.obj) | 12 × 12 | 2 | 1 |
| 09 | [Reading Alcove](fp_closed_rooms_4.json) | [fp_closed_rooms_4.obj](fp_closed_rooms_4.obj) | 10 × 10 | 3 | 3 |
| 10 | [Kite Pavilion](fp_closed_rooms_5.json) | [fp_closed_rooms_5.obj](fp_closed_rooms_5.obj) | 12 × 12 | 3 | 2 |
| 11 | [Roundhouse](fp_closed_rooms_6.json) | [fp_closed_rooms_6.obj](fp_closed_rooms_6.obj) | 12 × 12 | 3 | 3 |
| 12 | [Compass Hall](fp_w_walls_0.json) | [fp_w_walls_0.obj](fp_w_walls_0.obj) | 12 × 12 | 4 | 4 |
| 13 | [Workshop Pair](fp_w_walls_0a.json) | [fp_w_walls_0a.obj](fp_w_walls_0a.obj) | 9 × 6.6 | 2 | 1 |
| 14 | [Wedge Theatre](fp_w_walls_1.json) | [fp_w_walls_1.obj](fp_w_walls_1.obj) | 12 × 12 | 2 | 1 |
| 15 | [Central Study](fp_w_walls_2.json) | [fp_w_walls_2.obj](fp_w_walls_2.obj) | 12 × 12 | 2 | 1 |
| 16 | [Craft Courtyard](fp_w_walls_3.json) | [fp_w_walls_3.obj](fp_w_walls_3.obj) | 15 × 10 | 5 | 5 |
| 17 | [Exhibition Labyrinth](fp_w_walls_4.json) | [fp_w_walls_4.obj](fp_w_walls_4.obj) | 24 × 18 | 3 | 2 |
| 18 | [Sawtooth Works](fp_w_walls_5.json) | [fp_w_walls_5.obj](fp_w_walls_5.obj) | 14 × 10.5 | 3 | 2 |
| 19 | [Corner Retreat](fp_w_walls_6.json) | [fp_w_walls_6.obj](fp_w_walls_6.obj) | 12 × 12 | 2 | 1 |
| 20 | [Split Retreat](fp_w_walls_7.json) | [fp_w_walls_7.obj](fp_w_walls_7.obj) | 12 × 12 | 3 | 2 |
| 21 | [Maker Commons](fp_wo_wall_0.json) | [fp_wo_wall_0.obj](fp_wo_wall_0.obj) | 10 × 10 | 4 | 3 |
| 22 | [Elbow House](fp_wo_wall_1.json) | [fp_wo_wall_1.obj](fp_wo_wall_1.obj) | 10 × 10 | 3 | 2 |
| 23 | [Four Petals](fp_wo_wall_2.json) | [fp_wo_wall_2.obj](fp_wo_wall_2.obj) | 12 × 12 | 5 | 4 |
| 24 | [Ribbon Gallery](fp_wo_wall_3.json) | [fp_wo_wall_3.obj](fp_wo_wall_3.obj) | 14 × 14 | 3 | 2 |
| 25 | [Discovery Walk](fp_wo_wall_4.json) | [fp_wo_wall_4.obj](fp_wo_wall_4.obj) | 36 × 30 | 5 | 4 |
| 26 | [Bridge Studios](fp_wo_wall_5.json) | [fp_wo_wall_5.obj](fp_wo_wall_5.obj) | 12 × 14 | 3 | 2 |
| 27 | [Horseshoe Museum](fp_wo_wall_6.json) | [fp_wo_wall_6.obj](fp_wo_wall_6.obj) | 18 × 16.67 | 3 | 2 |
| 28 | [Branch Library](fp_wo_wall_7.json) | [fp_wo_wall_7.obj](fp_wo_wall_7.obj) | 20 × 13.75 | 5 | 4 |

## Parallel-door alternatives

All four are available in **Navmesh Lab → Map → Parallel doors** in either
build. Visibility and Exits can optimize the interior doors with fixed points.
Use the [Python-backed Studio](../../README.md) for the regular Walking flow
editor and optimizer on these four plans.
The wall geometry matches the corresponding portable plan. Open the alternative
JSON directly, not the OBJ. The browser-only optimizer still requires unique
room pairs.

| Alternative | What changes |
| --- | --- |
| [Twin Classrooms](parallel/fp_closed_rooms_0.json) | Two 0.90 m doors along the same 10 m divider. |
| [Folded Studios](parallel/fp_closed_rooms_2.json) | One door on each angled segment of the same partition. |
| [Central Study](parallel/fp_w_walls_2.json) | Opposite entrances to the enclosed room. |
| [Garden Annex](parallel/final_0.json) | Two 0.90 m doors between the common hall and garden room instead of one 1.60 m slider. |

## Design choices

- One OBJ unit represents one metre. Coordinates are nonnegative XZ pairs
  with Y = 0. Each footprint was scaled uniformly to a plausible example size,
  not a recovered survey dimension. Joints are explicit, shared vertices are
  merged, and the three degree-one Rhino curves now use ordinary line segments.
- The 17 already divided plans keep their room counts. The 11 single-room
  fixtures gained partitions in these copies only: Compass Hall, Exhibition
  Labyrinth, Sawtooth Works, and plans 21–28. The unusual silhouettes and
  interior screens remain useful for routing tests.
- The main set contains 40 hinged doors (0.90 or 1.00 m), 25 sliding doors
  (1.40–1.60 m) and three 2.00 m passages. The saved layouts leave at least
  0.40 m from an interior jamb to the end of its wall segment. Each slider
  has at least half its opening width available on each side. These are
  placement choices, not extra constraints on subsequent optimization.
- Door positions were tuned along selected wall segments using 240 sampled
  points (seed 31), balancing walking distance and entrance access. A separate
  check with 1,000 points (seed 2026) found lower Studio scores than centered
  doors on 24 of 28 main plans. The median relative score reduction was 3.6%.
  The comparison used the same walls, widths, entrance and trips, not the old
  benchmark configurations. Better access may increase some walking distances.

The plans are examples, not certified building designs. Furniture, actual door
hardware, accessibility, fire safety and full swing clearances are not modeled.
