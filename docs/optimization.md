# Configuring and evaluating door placement

[Quick start](../README.md) · [Benchmarking](benchmarks.md)

## Add a layout

1. Export a closed outer boundary and any internal walls as OBJ vertices (`v`)
   and polylines (`l`). Use the XZ plane. If there are no lines, the input
   vertices are treated as one polygon in file order, including the closing edge.
2. Put the file under `assets/` and inspect the rooms and half-edges **before**
   cutting doors. Use a room ID to choose a connection and an edge ID to choose
   a specific wall. Two IDs separated by `/` label the two directions of a wall.
3. Append a `[[cases]]` section to [configs.toml](../configs.toml) before the
   `[optimizer]` section. Run `python e_benchmark.py --case N` with the new index.

Inspect an existing plan or substitute the path to a new one:

```python
from e_setup import build_layout
from u_obj_loader import UObjLoader
from u_visualization import Visualizer

layout = build_layout(UObjLoader.load("/assets/fp_w_walls_2.obj"))
vis = Visualizer()
vis.draw_mesh(layout, debug_text="e")
for room in layout.rooms:
    print(room.rid, "neighbors:", sorted(other.rid for other in room.adjs))
    anchor = max(room.faces, key=lambda face: face.area).center
    vis.ax.text(*anchor, f"Room {room.rid}", color="navy")
vis.set_axis(axis_off=True).show()
```

The loader projects XZ to XY, normalizes both coordinates with the same scale
and flips the second axis. A length of `0.05` means 5% of the normalization span,
not 5% of the chosen wall. Duplicate XYZ vertices are merged to six decimal
places. IDs are local to each layout. After re-exporting the OBJ or upgrading
PythonCDT, recheck the room and half-edge IDs in custom cases: triangle order
can change even when the walls stay in the same places.

```toml
[[cases]]
obj_path = "/assets/"
file_name = "fp_w_walls_2"  # no .obj extension
doors = [[0, 1, 0.05]]     # room A, room B, optional length (default 0.07)
initial_edges = [17]       # optional: one half-edge per interior door
front_door = [5, 0.5]      # fixed half-edge and position along that edge
```

Each interior door needs a shared wall **longer** than its length. It starts at
that wall's midpoint. Omitting `initial_edges` selects the first suitable wall
by ID on the first room's side. Use a boundary edge for the entrance. Ratios
run from 0 at the directed edge's origin to 1 at its end. Reversing the edge
changes the same physical position from `r` to `1 - r`.

## What gets optimized

The multi-door objective fixes a set of `N` points sampled uniformly inside the
layout for the entire run. A trip joins each point to its successor, so 100
points produce 99 trips. The score is the sum of two terms:

- **Traffic:** total walking distance for the `N - 1` trips divided by `N / 2`.
  This historical normalization is not the arithmetic mean trip length.
- **Entrance access:** twice the mean walking distance from the fixed entrance
  to each interior door center. The legacy entrance offset is 0.01 down the Y
  axis; if that leaves its triangle the entrance center itself is used.

The [Python parallel-door experiment](shared-wall.md) counts only the nearest
door per room pair in the entrance term. It fixes wall assignments, preserves
door order and tests alternative openings using the actual walking distances.
The original behavior is unchanged for plans without repeated room pairs.

A required route with no path makes the placement infeasible (infinite loss).
A wall cannot improve the score by making a trip disappear. The separate
single-door and sweep experiments use a different objective: the mean of
reachable disjoint pairs, with no entrance term. Do not compare their absolute
scores to the multi-door benchmark.

## Compare optimizers

```bash
python e_benchmark.py --method all --case 1 --seed 0 --iterations 30
python e_benchmark.py --method gd --learning-rate 0.01 --difference-step 0.001
python e_multi_optimize.py --method adam --case 1 --iterations 30
```

Each method starts from the same plan and, for a fixed seed, uses the same
training and held-out trips. In Studio, choose **Parameters → Optimizer** and
click **Optimize doors**. Use **Try another optimizer** in the comparison
panel to switch methods without applying the result to the original plan.

- **`mcmc` (default):** Metropolis-Hastings proposes random slides. A door can
  continue onto a connected wall or reverse at a dead end. Improvements are
  accepted; an uphill move of size `delta` has probability `exp(-delta / T)`.
- **`gd`:** projected gradient descent moves all doors opposite the estimated
  gradient. It rejects uphill updates. Reduce the learning rate if it stalls.
- **`adam`:** uses the same gradients with bias-corrected first and second
  moments per door (0.9, 0.999; epsilon `1e-8`). Momentum can move uphill.

Both gradient methods keep each door on its **starting wall segment**. They
measure the slope by moving one door at a time in both directions and dividing
its score change by the actual distance between the probes. At a limit or
unreachable probe they use a one-sided difference; a pinned door contributes
zero. The combined update is projected back onto the legal wall intervals.
Python also projects doors sharing a segment together to preserve order and
clearance. The entrance never moves.

Routes can switch abruptly. These are local estimates of the existing score,
not derivatives through the router. If the best placement may be around a
corner, try MCMC. A gradient step costs up to `2 * movable_doors + 1` objective
evaluations versus one for MCMC. Compare **Evals**, **Seconds** and **Held-out**,
not just iteration counts. Probes are measurements, not candidate updates or
playback frames. All methods restore the best accepted placement, including
the initial plan if no update improved it.

## Tuning the search

| `[optimizer]` key | Default | Effect |
| --- | ---: | --- |
| `method` | `"mcmc"` | `"mcmc"`, `"gd"` or `"adam"`. |
| `learning_rate` | 0.02 | Positive initial step multiplier for GD and Adam. |
| `difference_step` | 0.001 | Positive probe distance in normalized plan units, not a wall ratio. |
| `random_seed` | 0 | Reproduces sampling, displacements and acceptance decisions. |
| `sample_size` | 100 | More points cover more trips but cost more per step. Use at least two. |
| `iterations` | 200 | Update attempts, excluding the initial score and probes. |
| `temperature` | 0.01 | MCMC only. Higher values accept more uphill moves. Multiplied by 0.99 each step. |
| `sigma` | 0.05 | MCMC only. Initial standard deviation of movement in normalized distance units. |
| `sigma_decay` | 0.99 | Multiplies `sigma` or `learning_rate` each step, in `(0, 1]`. Defaults to 1 if omitted. |

For MCMC, at step `k` (starting at zero), the displacement scale is
`sigma * sigma_decay ** k`. The supplied schedule moves from `0.05` to about
`0.0068` over 200 proposals. Temperature controls acceptance, not distance.
If doors stay near the initial wall, try larger early moves. If placements are
still jumping near the end, reduce `sigma_decay` or the starting scale.
Compare several seeds and **held-out** scores, not just the lowest training score.

For custom progress reporting, drive the same optimizer as the animation:

```python
from e_multi_optimize import create_optimizer

optimizer, config = create_optimizer(2, seed=1, method="adam", learning_rate=0.02)
optimizer.init()
for _ in range(config.iterations):
    optimizer.step()  # For MCMC use optimizer.step(sigma=config.sigma).
    if optimizer.steps % 50 == 0:
        print(optimizer.steps, optimizer.evaluations, optimizer.best_score)
optimizer.end()
```

`init()` resets the schedule, counters, Adam moments and score history. It doesn't
rewind random state or recreate the layout. Use a fresh `create_optimizer()`
for a reproducible independent run. `losses` records accepted proposals only.

## Routing and limitations

Use `layout.find_path(a, b)` for one route or `layout.find_paths(pairs)` for a
batch. Both return point paths or `None` for an unreachable pair; batch results
follow the input order. Both engines measure the **funnel polyline** from the
actual start to the actual destination, including for entrance access. A
triangle edge is a portal to cross anywhere along its open span, not a waypoint.
Only the endpoints and necessary bends contribute to the score.

On a tree there is only one corridor between two faces, so trips in a batch
can reuse it. Around obstacles, a pair of faces can have several corridors.
The router branches the funnel through open edges and prioritizes each forced
corner by distance walked plus straight-line distance left. It keeps the
arrival face at each corner to avoid jumping through a wall. Two trips between
the same faces can therefore pass on opposite sides of an obstacle. The
face-only `find_tripath()` diagnostic is not used to score placements.

- If a point lies exactly on a shared edge, the first-created containing face
  wins the tie. Use points slightly inside a room when a specific side matters.
- This is a sampled walking-distance objective, not a simulation of crowd
  capacity, accessibility, door swing clearance or building-code compliance.
- The optional debug logger uses filenames that may not work on Windows.
