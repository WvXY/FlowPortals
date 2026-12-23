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

A proposal slides each movable door, continuing onto a connected shared wall
or reversing at a dead end. Lower scores are accepted; an uphill move of size
`delta` is accepted with probability `exp(-delta / T)`. Rejections restore the
previous edges and ratios. `end()` restores the best placement seen, even if
the final accepted proposal was worse.

## Tuning the search

| `[optimizer]` key | Default | Effect |
| --- | ---: | --- |
| `random_seed` | 0 | Reproduces sampling, displacements and acceptance decisions. |
| `sample_size` | 100 | More points cover more trips but cost more per step. Use at least two. |
| `iterations` | 200 | Number of proposals, excluding the initial evaluation. |
| `temperature` | 0.01 | Higher values accept more uphill moves. Temperature is multiplied by 0.99 each step. |
| `sigma` | 0.05 | Initial standard deviation of movement in normalized distance units. |
| `sigma_decay` | 0.99 | Multiplier per step in `(0, 1]`. If omitted, defaults to 1 for older configs. |

At step `k` (starting at zero), the displacement scale is
`sigma * sigma_decay ** k`. The supplied schedule moves from `0.05` to about
`0.0068` over 200 proposals. Temperature controls acceptance, not distance.
If doors stay near the initial wall, try larger early moves. If placements are
still jumping near the end, reduce `sigma_decay` or the starting scale.
Compare several seeds and **held-out** scores, not just the lowest training score.

For custom progress reporting, drive the same optimizer as the animation:

```python
from e_multi_optimize import create_optimizer

optimizer, config = create_optimizer(2, seed=1)
optimizer.init()
for _ in range(config.iterations):
    optimizer.step(sigma=config.sigma)  # pass the initial scale every time
    if optimizer.steps % 50 == 0:
        print(optimizer.steps, optimizer.prev_score, optimizer.best_score)
optimizer.end()
```

`init()` resets the temperature, step counter and score history. It doesn't
rewind random state or recreate the layout. Use a fresh `create_optimizer()`
for a reproducible independent run. `losses` records accepted proposals only.

## Routing and limitations

Use `layout.find_path(a, b)` for one route or `layout.find_paths(pairs)` for a
batch. Both return point paths or `None` for an unreachable pair; batch results
follow the input order. Each batch locates distinct endpoints in chunks and
reuses face corridors only until the batch ends. Tree-shaped face graphs have a
unique corridor. Meshes with cycles or disconnected components use A* with
centroid distances. The funnel algorithm shortens each corridor into a path.

- A point exactly on a shared wall can belong to either adjacent face. Use
  points slightly inside a room when a specific side matters.
- This is a sampled walking-distance objective, not a simulation of crowd
  capacity, accessibility, door swing clearance or building-code compliance.
- The optional debug logger uses filenames that may not work on Windows.
