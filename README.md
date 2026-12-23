# FlowPortals: Door Placement Optimizer

FlowPortals chooses where to put interior doors to shorten walking routes through
an OBJ floor plan. It identifies rooms, cuts openings in shared walls, and
compares placements using routes between sample points and from the entrance.
The entrance stays fixed. **Lower scores are better.**

[![FlowPortals showing the optimized six-room layout, walking routes and loss history](docs/flow-view.png)](results/flow-final_2.mp4)

[Watch the 200-step run (MP4)](results/flow-final_2.mp4) ·
[Compare fixed and shrinking steps](docs/placement-comparison.png)

Starting with wider moves lets doors reach other wall segments before the search
narrows. Across the three bundled cases, this reduced held-out loss by
**2.9–13.2%** compared with fixed small steps. Walking distances use the
funnel algorithm through open portals, not paths through triangle centers.
See [how optimization works](docs/optimization.md) and the
[benchmark results and reproduction instructions](docs/benchmarks.md).

## Browser version (TypeScript)

Studio can run entirely in the browser. The TypeScript optimizer runs in a Web
Worker and uses a WebAssembly build of the same C++ triangulation library as
PythonCDT. Floor plans are processed on the device. No Python, Docker or server
API is needed for this version. With Node.js 24 and npm:

```sh
npm ci
npm run dev
```

Open the address printed by Vite. `npm run build` creates the static `dist/`
site; `npm run preview` serves that build locally. See [Cloudflare Pages](docs/cloudflare.md)
for deployment, or [the editor guide](#interactive-floor-plan-editor) for usage.

## Setup

For the original Python engine, local server, experiments and plots, use Python
3.14. PythonCDT provides prebuilt wheels for Linux, macOS and Windows, so most
installations need neither a compiler nor Git submodules.

```bash
git clone https://github.com/WvXY/FlowPortals.git
cd FlowPortals
python3.14 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m pytest -q
```

In PowerShell, create the environment with `py -3.14 -m venv .venv` and activate
it with `.venv\Scripts\Activate.ps1`. If you use uv, `uv venv --seed` reads
[.python-version](.python-version), the same version pin used by CI.
When switching from an older Python version, create a fresh environment rather
than reusing packages built for the old interpreter.

To build the pinned PythonCDT submodule from source instead, use a C++17
compiler compatible with your Python environment's C++ runtime. Run these
commands in place of the install command above:

```bash
git submodule update --init --recursive
python -m pip install -r requirements.txt ./PythonCDT
```

## Interactive floor plan editor

Both engines use the same editor. To use the Python engine instead of the
browser version, start the local website from the repository root after Python setup:

```bash
python e_studio.py
```

Open [FlowPortals](http://127.0.0.1:8765/) in a browser. No frontend build,
external services or additional packages are required. Choose another port with
`--port 8766`, or stop the server with Ctrl+C.

1. Select **Examples** in the top bar to try an editable layout or watch
   a demo. For a blank layout, choose **New plan**. Enter the outer dimensions
   in meters, then click inside a room with **Wall** to split it. **Rotate** (`R`)
   changes direction.
   Splits add connecting doors. **Erase** removes an interior wall or door.
2. With **Select**, drag doors along walls, click a door to edit its width or
   click a room to rename it. **Entrance** moves the fixed entry to a perimeter
   wall. Drag the background or use **Pan** (`H`); scroll to zoom or press `F`
   to fit. On desktop, the panel icon next to **Layers** hides the inspector.
3. Choose **Optimize doors** (`Ctrl`/`⌘` + `Enter`) to watch each trial. Pause with `Space`,
   use `←` and `→` to inspect a step, drag the timeline, or change playback speed.
   Choose **Live** in the speed menu to follow the newest computed placement
   without waiting for the animation. All steps are still available in Replay.
   The search can finish in the background while playback is paused. The chart
   shows both trial and best scores. **Walking routes** shows exact paths at
   each trial instead of interpolating between placements. Rejected moves are
   visible but never applied. At the end, the best placement is restored and
   compared to the original on the same trips. Use **Replay** to
   watch again without rerunning. **Apply optimized plan** accepts the changes;
   **Editor** keeps the original. Undo works for applied results and imports.
4. The last edited plan stays in this browser. **Export → JSON** saves an
   editable copy, including door locations. SVG saves a drawing, OBJ saves
   wall geometry only, and the comparison view also offers CSV metrics.

Studio chooses the plan symbol by width: **swing door** through 1.2 m,
**sliding door** above 1.2 m through 1.8 m, and **open passage** above 1.8 m.
Only swing doors show hinge and swing controls. This is a drawing convention,
not a building rule: the optimizer still uses the original span. When running
with Python, use **Door** on an already connected wall to add a second door;
leave at least 0.20 m of wall between openings.

### Try the example plans

In **Editor → Examples**, click a floor plan to explore it or **Play demo** to
start optimization immediately. The gallery opens a fresh copy with a suggested
visualization and uses your current search settings. Return to Editor and use
**Undo** to restore your previous plan. Export JSON first to keep a permanent
copy; undo history lasts only until the page reloads.

| Editable example | Rooms / doors | What to look for |
| --- | --- | --- |
| [Twin Studios](examples/twin-studios.json) | 2 / 1 | Watch walking routes change as a single door moves. |
| [Switchback Gallery](examples/switchback-gallery.json) | 5 / 4 | Start here for an obvious change: alternating door positions force long detours. |
| [Harbor Clinic](examples/harbor-clinic.json) | 8 / 7 | Use the traffic heatmap to find busy corridor sections. |
| [Courtyard Office](examples/courtyard-office.json) | 7 / 6 | Compare entrance distances in the two wings of a U-shaped building. |
| [Prism Library](examples/prism-library.json) | 5 / 5 | Inspect the mesh and alternative routes around the archive. |

Each linked file works with **Import**. The gallery also includes Maple Residence
and the three original benchmark plans.

For [28 metric versions of the OBJ assets](assets/metric/README.md), use
**Import** rather than **Examples**. Choose a JSON file to keep its fitted doors,
entry and labels, or the matching OBJ for wall geometry alone. Four extra
[parallel-door layouts](assets/metric/README.md#parallel-door-alternatives)
work in Navmesh Lab on both builds, including fixed-site door studies. The
regular **Walking flow** editor still needs Python for parallel pairs. The
original benchmark inputs are unchanged.

### Navmesh Lab (experimental)

Open **Navmesh Lab** next to **Editor** and **Compare**, or append `#navmesh`
to the Studio URL. Old `#maze` links still work. The lab uses a copy of the
navmesh; experiments never replace your saved floor plan.

Choose **Maze**, **Visibility** or **Exits** above the map controls. The two
placement studies use the floor plan with its original door cuts by default.
Turn on **Include maze walls** to study the same points with your generated or
edited dividers. Switching experiments preserves the puzzle and placements;
changing maps or mesh density resets the studies. **Save study** downloads the
active locations, settings and maze as JSON; **Import** restores them. **SVG**
exports the active overlay.

#### Visibility coverage

Place up to six observers. Choose a number, then click a triangle to move that
observer. Adjust **Sight range** or select **Unlimited**. The highlighted rays
show the selected observer's sightlines; shading combines all observers.
A triangle counts as visible if its center is in range and the straight line
to it does not hit a wall. Open doorways transmit sight. Coverage estimates the
union of visible floor area, weighting each triangle by its area; overlap is
the share seen by two or more observers. **Optimize coverage** tries every
triangle center in turn for each observer, keeping improvements.

#### Exit placement

Choose an exit number and tap a white perimeter dot to move it. Click a triangle
to inspect its nearest exit and route; **Show farthest** restores the longest
route. The heatmap runs from green (near) to red (far). **Optimize exits** can
minimize the worst walk or the area-weighted average walk. Candidate exits are
perimeter-edge midpoints; route lengths in metres follow triangle centers via
open shared-edge midpoints. This is a graph approximation, not an evacuation
simulation or building-code check. It ignores exit width, capacity and crowds.

Both studies use up to four passes of single-location swaps, not a guaranteed
global optimum. **Revert** undoes the last optimization. Keep density fixed when
comparing results: it changes the sample points and possible locations.

#### Optimize doors instead of moving the points

In **Editor → Door objective**, choose **Visibility** or **Exit distance** to
open your current floor plan in the corresponding Lab study. Or in either
study, set **Move → Interior doors**. Place your observers or exits, choose a
sight range or exit objective, and click **Optimize doors**. The orange spans
are the actual openings. The search holds all selected points, triangle samples,
area weights, exterior geometry and entrance fixed. You can still optimize the
points separately by changing **Move** back to **Observers** or **Exits**.

The two Studio builds share this browser-side search. It makes up to two passes
along the current wall segments, testing coarse positions and refining around
the best. Unlike the editor's flow optimizers this can cross flat visibility
scores without taking derivatives. It preserves door order, widths and the
0.20 m gap between parallel openings. New portal intervals are clipped to the
same reference triangle sides. A candidate that disconnects any triangle is
rejected, including when **Include maze walls** is on.

- **Revert** restores the previous study layout. Cancel leaves it unchanged.
- **Apply to Editor** loads the fitted floor plan with normal editor undo and
  recomputes walking flow. **Plan JSON** downloads just the floor plan. Use
  Python-backed Studio to edit a plan containing parallel room connections.
- **Save study** retains the reference plan, fixed points, objective, optional
  maze walls and optimized opening offsets. Use this rather than the plan alone
  to reproduce a score: re-triangulating an edited plan can change the samples.

Run `node unittest/benchmark-door-goals.mjs` to compare **moving only doors**
across all 32 layouts. This uses two fixed points and the settings below.

| Objective | Floor plan: initial → fitted | With maze walls: initial → fitted |
| --- | ---: | ---: |
| Visible area | 53.30% → 56.74% | 14.06% → 15.39% |
| Longest walk to an exit | 16.48 → 15.83 m | 26.31 → 23.39 m |
| Average walk to an exit | 8.25 → 7.88 m | 12.43 → 11.37 m |

#### Reproduce the placement comparison

`node unittest/benchmark-lab.mjs` compares each study with two initial points:
one by the original entrance and one far away in straight-line distance. It
uses medium meshes, seed 42, no extra maze passages and a 6 m sight range.
These are equal-weight means over 32 layouts, including the four parallel-door
alternatives. The two exit objectives are optimized in separate runs.

| Objective | Floor plan: initial → optimized | With maze walls: initial → optimized |
| --- | ---: | ---: |
| Visible area | 53.3% → 82.0% | 14.1% → 33.2% |
| Longest walk to an exit | 16.48 → 12.84 m | 26.31 → 20.06 m |
| Average walk to an exit | 8.25 → 6.47 m | 12.43 → 8.94 m |

#### Experiment: maze design

Both builds support the 28 metric layouts and four parallel-door alternatives
for this experiment. The maze optimizer rearranges interior dividers. Unlike
the door optimizer, it does not move the original openings.

1. Choose a **Map**, **Use current editor plan**, or **Import** a flat OBJ,
   Studio JSON plan or saved maze. Dropping a file in the lab works too.
2. Use **Original** for the original room triangles with door cuts, or choose
   a finer mesh. Change **Seed** for a reproducible layout. **New maze** advances
   the seed; **Extra passages** creates shortcuts. **Open all** removes the
   generated dividers so you can explore the underlying navmesh.
3. Tap an adjacent lit triangle or use the **arrow keys** / **WASD** to reach
   the amber flag. **Backspace** steps back, **R** restarts, and **F** fits the
   board. **Show solution** draws a minimum-step route from your current cell.
4. Use **Walls** to open or close an interior edge. The authored walls and door
   portals stay fixed; open a detour before closing a bridge. **Start** and
   **Exit** let you move the endpoints. Editing restarts your walk. Changing
   generation settings replaces manual edits, so **Save maze** first.
5. **Optimize maze** searches for a longer shortest route between the same
   two cells. Each proposal closes a passage on the current shortest route and
   opens a different one, keeping the entire mesh connected. The search tries
   up to 512 seeded swaps with simulated annealing and keeps only a strict
   improvement. The panel shows the before and after move counts. **Revert**
   restores the previous layout. With every passage open or no alternate route,
   try a finer mesh or reduce **Extra passages**.
6. **Save maze** stores the source plan, seed, density, endpoints and edited
   walls in a JSON puzzle. **SVG** exports the full maze from the start, with
   a solution only if enabled.

The board uses the constrained triangle mesh, not the heatmap grid. Refinement
bisects shared edges and flips unconstrained diagonals. A seeded spanning tree
connects the cells through real door portals. Shortest counts portal crossings,
not metres; it is distinct from the editor's traffic score.

### Visualize walking patterns

Choose **Heatmap**, **Gradient**, or **Detour** above the plan. Open **Layers**
to change opacity, direction arrows, labels or furniture. Hover over a location
to inspect it. Choose **Plan** to hide the map. Both panes in **Compare** use the same
color scale, and SVG export includes the selected overlay and legend.

| Layer | What it shows |
| --- | --- |
| Traffic heatmap | Relative concentration of sampled walking routes. Warmer areas carry more route length per area. Not measured traffic or a crowd simulation. |
| Entrance gradient | Estimated walking distance in meters to the fixed entrance. Arrows point along paths back to the entrance. |
| Detour map | Estimated extra walking distance due to walls, compared with an unobstructed walk on the same grid. |

Heatmaps use all consecutive trips in Editor and Compare. Playback previews
up to 10 representative trips per trial. Maps update on exact placements, not
interpolated door positions. **Layers** can also show sample points and
the base triangulation. The distance layers use an eight-neighbor grid with
128 cells along the longer side and a one-cell minimum display opening. Narrow
passages may be approximate; outside or unreachable cells are left uncolored.
These display estimates do not replace the optimizer's navmesh scores.

### Tune a search

The inspector shows the current flow score, distribution of sampled trip
lengths, mean walking distance and mean entry access distance. Use the
sliders or type exact numbers under **Parameters**. **Reset** restores
all defaults. The browser remembers the last valid settings. Changes apply to
the next run, not to a run already playing.

- Under **Parameters → Optimizer**, choose **MCMC** (the default) to explore
  connected walls, or **Gradient descent** or **Adam** to refine positions
  on the starting walls. The controls change with the selected method.
  Adjust **Learning rate** and, under **Advanced settings**, **Probe distance**.
  Both methods use up to two extra score evaluations per door per step.
- **Iterations** (1–1,000) determines how many updates to try. **Sample
  points** (2–1,000) generate one fewer walking trip than points. Keep the
  sample count and **Random seed** fixed when comparing search parameters.
- For MCMC, **Temperature** (0.0001–1) controls how readily the search accepts a worse
  score. Its slider is logarithmic so small values are easy to adjust.
- **Advanced settings** includes **Step decay** and **Random seed**, plus
  **Cooling factor** and **Initial step size** for MCMC.
  A factor of 0.99 reduces the corresponding value by 1% after each trial;
  1 keeps it constant. The preview shows the first and last trial values.
- Playback and **Compare** show which optimizer ran. Select **Try another
  optimizer** to return to the original plan without applying the result.
  Keep the same seed and sample count to reuse the trips. **Run settings**
  and the comparison CSV include only the inputs used by that optimizer.

### Import formats

**Import** or drag in a saved JSON plan or a flat OBJ with `v` vertices and `l`
wall segments in XZ or XY, including a closed perimeter. OBJ units are meters;
for the three preset cases only, the longer side is displayed as 14 m. The
editor detects rooms and proposes connections for OBJ imports. The browser-only
engine supports one door per room pair. The local Python engine also supports
[experimental parallel doors](docs/shared-wall.md). Limits: 256 KiB per file,
128 wall segments, 32 rooms and 32 doors.

The editor uses the existing [flow objective and optimizer](docs/optimization.md).
It draws seeded, area-weighted samples on the uncut mesh, so moving doors doesn't
change the evaluation trips. Scores can differ from the CLI's rejection sampling.
Furnishings and door swings are illustrative, not constraints or safety checks.
Editing walls removes the furnished example's decorations.

## Run a case

```bash
python e_multi_optimize.py --case 2 --orbit  # Animated camera, as in the demo
python e_multi_optimize.py --flat --mesh     # Top view, triangles visible
python e_benchmark.py --case 1               # No GUI required
python e_benchmark.py --method all --case 1 --iterations 30  # Same trips, all methods
python e_multi_optimize.py --method adam --case 1            # Or --method gd
python e_benchmark.py --repeat 3             # Median time for each case
```

Case IDs are zero-based positions in [configs.toml](configs.toml). Amber bars
mark interior doors and the violet diamond marks the entrance. Mint particles
trace up to 26 sampled walking routes on the current floor plan. They illustrate
paths, not simulated pedestrian speeds or crowd density. The convergence chart
shows current loss in gray and best loss in mint. The run finishes by restoring
the best placement.

| ID | Floor plan | Rooms | Movable doors |
| ---: | --- | ---: | ---: |
| 0 | `fp_w_walls_2` | 2 | 1 |
| 1 | `final_1` | 5 | 4 |
| 2 | `final_2` | 6 | 5 |

### Explore and export

| Control | Action |
| --- | --- |
| Left-drag horizontally | Rotate the tilted plan and take over from the automatic camera. |
| `Space` | Pause or resume. You can still rotate a paused plan. |
| `D` | Switch between top and tilted views. |
| `M` | Toggle the triangle mesh. |
| `T` | Show or hide walking routes in the optimizer. |
| `I` | Cycle all, edge, face and vertex IDs in the geometry inspector. |

```bash
python e_debug_draw.py --show --case 2 --labels edges
python e_multi_optimize.py --case 2 --save results/best.png
python e_multi_optimize.py --case 2 --orbit --save results/tour.mp4
python e_multi_optimize.py --case 1 --iterations 40 --fps 10 --save results/short.gif
```

PNG renders the restored result. GIF and MP4 include the search and a one-second
hold on the final layout. MP4 needs FFmpeg with H.264 support on `PATH`. GIF uses
Pillow and keeps frames in memory, so use MP4 for longer runs. `--fps` changes
playback timing, while `--iterations` changes the number of optimization steps.
Output directories are created as needed; existing files at the chosen path are
replaced. For headless export, set `MPLBACKEND=Agg`.

### Get door positions in Python

```python
from e_multi_optimize import create_optimizer

optimizer, config = create_optimizer(case_id=1, seed=0)
score = optimizer.run(config.iterations, sigma=config.sigma)
print(f"Best score: {score:.4f}")
for door in optimizer.system.ecs.doors.values():
    if door.need_optimization:
        center = optimizer.system.ratio_to_xy(door, door.ratio)
        print(door.bind_edge.eid, door.ratio, center)
```

Pass `method="gd"` or `method="adam"` to `create_optimizer` to switch methods
without editing the config. `sigma` is only used by MCMC. `run()` restores the
best placement. The printed centers are normalized XY
coordinates, not the original OBJ units. For custom layouts, parameter tuning,
scoring rules and the interactive API, see the [optimization guide](docs/optimization.md).

### Other experiments

| Command | Result |
| --- | --- |
| `python e_single_optimize.py` | Optimize one door and plot sample paths. Defaults to constant-temperature MCMC; also accepts `--method gd` or `--method adam`. |
| `python e_shared_wall.py` | Compare one, two and three doors on the same wall using [held-out walks](docs/shared-wall.md). Add `--suite` for five other layouts with 0.9 m doors. |
| `python e_ground_truth.py` | Sweep a door along a wall and write `2r1d_loss.svg` and `loss_func_plot.svg`. |
| `python e_debug_draw.py` | Write a geometry-ID animation to `results/dbg-<case>.gif`. This can replace an existing GIF. |

## Development

Run `python -m pytest -q` from the repository root. The suite covers every
bundled floor plan, routing parity, reversible door edits, optimization and
headless rendering. Use `MPLBACKEND=Agg` on a machine without a display.
Run `npm test` with Node.js 24 for the editor and TypeScript engine tests.
With the Python environment active, `npm run test:parity` compares routes,
door placements and scores across both engines for 200 MCMC steps on all nine
Studio plans, plus shorter GD and Adam runs on the five-room plan. See [the web build notes](docs/cloudflare.md#maintaining-the-browser-engine)
for instructions to regenerate the WebAssembly module and example data.
Format Python with Black using `--line-length=80 --preview`.

| Modules | Responsibility |
| --- | --- |
| `g_*` | Half-edge mesh, point location, navigation and path simplification |
| `f_*` | Rooms, floor plans and adjacency |
| `s_*` | Door components, movement and reversible mesh edits |
| `o_*` | Objectives, Metropolis-Hastings, projected gradient descent and Adam |
| `e_setup.py` | Shared layout, door and sample construction |
| `e_studio.py`, `u_studio.py` | Local Python server and editable plan model |
| `studio/` | Shared editor, maps and playback |
| `web/`, `vite.config.mjs` | TypeScript engine, browser worker and static build |
| Other `e_*` | Experiments, benchmarking and visualization |
| `u_dashboard.py`, `u_flow_view.py` | Interactive playback, camera, export and floor-plan rendering |
| `u_*` | Loaders, triangulation, path search and drawing utilities |
| `unittest/t_*` | Tests discovered by [pytest.ini](pytest.ini) |

Earlier examples: [navmesh path](results/unittest_navmesh-fp_wo_wall_4.png) ·
[door movement](results/dbg-fp_w_walls_2.gif) · [optimization](results/res-final_1.gif).
