# Optimizer benchmarks

[Quick start](../README.md) · [Scoring and configuration](optimization.md)

## Reproduce a run

Run these commands from the repository root in the environment described in the README.
They do not render figures, write results, or edit the configuration.

```bash
python e_benchmark.py --repeat 3
python e_benchmark.py --sigma 0.001 --sigma-decay 1
python e_benchmark.py --case 2 --seed 1
```

The first command uses the current defaults. The second keeps the faster routing
implementation but restores the previous fixed step scale. This separates the
effect of the search schedule from the routing changes. The third changes both
the training trips and the optimizer's random stream for one case.

- **Seconds:** median wall-clock time of `optimizer.run()` over fresh instances
  with the same seed. Includes initial scoring, all proposals and restoration of
  the best placement. Excludes imports, loading, triangulation, point sampling,
  plotting and validation.
- **Best:** lowest loss seen on the 100 training points. Each repeat scores the
  restored placement again and checks that it matches the recorded best score.
- **Held-out:** loss on 1,000 independently sampled points (999 successive trips)
  after optimization. The validation seed is 2026, or 2027 if training uses
  2026. Validation never guides the proposals. The entrance term is present in
  both scores. Compare methods within each column and layout, not across layouts.

## Placement quality

Both schedules ran 200 steps with training seed 0, the same initial door
locations, the same sample points and the same temperature schedule. The old
scale was `0.001` throughout. The new scale starts at `0.05` and is multiplied
by `0.99` after each step. Lower loss is better.

| Layout | Fixed best | New best | Fixed held-out | New held-out | Held-out reduction |
| --- | ---: | ---: | ---: | ---: | ---: |
| `fp_w_walls_2` | 1.985930 | 1.730326 | 2.140455 | 1.867953 | 12.7% |
| `final_1` | 1.626876 | 1.584854 | 1.717371 | 1.667797 | 2.9% |
| `final_2` | 1.793820 | 1.708812 | 1.791833 | 1.684372 | 6.0% |

The new schedule can reach other wall segments sooner. On `final_2`, for
example, the best first door moved from half-edge 17 to 66. The smaller late
steps then refine positions along those walls. See the [placement comparison](placement-comparison.png).
These measurements are specific to the included plans, not a guarantee of a
global optimum. For a new plan, repeat across training seeds before choosing a
schedule.

## Runtime

The reference is commit `f011e13`, before the batching and search changes. The
reference uses the same timing boundaries as the command above, with its own
original configuration. Both versions used the same pinned PythonCDT build on
Linux x86-64, Python 3.13.5 and NumPy 2.5.5. Timings are local measurements, not
CI performance thresholds. The machine was shared with other work, so expect
some variation. Each entry is the median of three 200-step runs, without a GUI.

| Layout | Reference | New defaults | Speedup |
| --- | ---: | ---: | ---: |
| `fp_w_walls_2` | 6.342 s | 1.416 s | 4.5× |
| `final_1` | 25.323 s | 1.907 s | 13.3× |
| `final_2` | 33.004 s | 2.782 s | 11.9× |

The sum of the three medians fell from 64.67 s to 6.11 s. These are end-to-end
**optimizer** comparisons, not isolated pathfinding microbenchmarks: the new
proposal schedule changes which layouts are evaluated. With the old schedule,
the new implementation reproduced all three reference best and held-out scores
to six decimal places.

To measure the reference, run the following from a separate checkout of
`f011e13` with the same Python environment. That revision predates the CLI.

```python
from statistics import median
from time import perf_counter

import numpy as np

from e_multi_optimize import create_optimizer
from e_setup import make_sample_points

for case in range(3):
    times = []
    for _ in range(3):
        optimizer, config = create_optimizer(case)
        start = perf_counter()
        best = optimizer.run(config.iterations, sigma=config.sigma)
        times.append(perf_counter() - start)
        assert abs(optimizer.f(optimizer.layout, optimizer.samples) - best) < 1e-8
    test = make_sample_points(optimizer.layout, 1000, rng=np.random.RandomState(2026))
    print(config.file_name, median(times), best, optimizer.f(optimizer.layout, test))
```

## Why routing is faster

1. A batch locates each distinct endpoint once. NumPy evaluates signed triangle
   areas in chunks rather than scanning triangles in Python for each trip.
2. A connected mesh without cycles has one possible face corridor between each
   pair. The router builds a parent map once, then walks to the common ancestor.
   Cyclic or disconnected meshes still use A*, with precomputed face centers.
3. Trips between the same two faces reuse the corridor, but the funnel still
   uses each trip's actual endpoints. Every score evaluation rebuilds this data
   so that movement, edge switches and rejections cannot leave stale paths.
4. Rendering uses collections for the triangles, walls and vertices and skips
   duplicate wall twins. Drawing time is not included in the optimizer timings.
