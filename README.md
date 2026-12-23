# FlowPortals: Door Placement Optimizer

FlowPortals chooses where to put interior doors to shorten walking routes through
an OBJ floor plan. It identifies rooms, cuts openings in shared walls, and
compares placements using routes between sample points and from the entrance.
The entrance stays fixed. **Lower scores are better.**

![Two placements for final_2: fixed steps score 1.7938, coarse-to-fine search scores 1.7088. Orange segments are movable doors, the blue square is the entrance.](docs/placement-comparison.png)

Both runs above used the same layout, 100 sample points, seed 0 and 200 steps.
Starting with wider moves lets doors reach other wall segments before the search
narrows. Across the three bundled cases, median optimizer runtime was **4.5–13.3×
faster** than `f011e13`, and loss on independently sampled trips fell **2.9–12.7%**.
See [how optimization works](docs/optimization.md) and the
[benchmark results and reproduction instructions](docs/benchmarks.md).

## Setup

Use Python 3.11 or newer and a C++17 compiler. A fresh checkout can fetch the
pinned PythonCDT source and its dependencies in one command:

```bash
git clone --recurse-submodules https://github.com/WvXY/FlowPortals.git
cd FlowPortals
```

For an existing checkout, run `git submodule update --init --recursive` first.
Then, from the repository root:

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install numpy matplotlib pytest
# The pinned CDT sources need the policy setting with CMake 4.
export CMAKE_ARGS="-DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DPYBIND11_FINDPYTHON=ON"
python -m pip install ./PythonCDT
python -m pytest -q
```

In PowerShell, activate with `.venv\Scripts\Activate.ps1` and use
`$env:CMAKE_ARGS = "-DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DPYBIND11_FINDPYTHON=ON"`
instead of `export`. If `PythonCDT.Triangulation` is missing, check that the
binding is installed in the same environment as the Python running the script.

## Run a case

```bash
python e_multi_optimize.py                    # Animate case 0
python -c "from e_multi_optimize import main; main(2)"  # Animate case 2
python e_benchmark.py --case 1               # No GUI required
python e_benchmark.py --repeat 3             # Median time for each case
```

Case IDs are zero-based positions in [configs.toml](configs.toml). In the
animation, orange segments are interior doors and the blue square is the
entrance. The last frame shows the best placement, not the last proposal.

| ID | Floor plan | Rooms | Movable doors |
| ---: | --- | ---: | ---: |
| 0 | `fp_w_walls_2` | 2 | 1 |
| 1 | `final_1` | 5 | 4 |
| 2 | `final_2` | 6 | 5 |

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

`run()` restores the best placement. The printed centers are normalized XY
coordinates, not the original OBJ units. For custom layouts, parameter tuning,
scoring rules and the interactive API, see the [optimization guide](docs/optimization.md).

### Other experiments

| Command | Result |
| --- | --- |
| `python e_single_optimize.py` | Optimize one door at constant temperature and plot sample paths. |
| `python e_ground_truth.py` | Sweep a door along a wall and write `2r1d_loss.svg` and `loss_func_plot.svg`. |
| `python e_debug_draw.py` | Write a geometry-ID animation to `results/dbg-<case>.gif`. This can replace an existing GIF. |

## Development

Run `python -m pytest -q` from the repository root. The suite covers every
bundled floor plan, routing parity, reversible door edits, optimization and
headless rendering. Use `MPLBACKEND=Agg` on a machine without a display.
Format Python with Black using `--line-length=80 --preview`.

| Modules | Responsibility |
| --- | --- |
| `g_*` | Half-edge mesh, point location, navigation and path simplification |
| `f_*` | Rooms, floor plans and adjacency |
| `s_*` | Door components, movement and reversible mesh edits |
| `o_*` | Objectives and Metropolis-Hastings search |
| `e_setup.py` | Shared layout, door and sample construction |
| Other `e_*` | Experiments, benchmarking and visualization |
| `u_*` | Loaders, triangulation, path search and drawing utilities |
| `unittest/t_*` | Tests discovered by [pytest.ini](pytest.ini) |

Earlier examples: [navmesh path](results/unittest_navmesh-fp_wo_wall_4.png) ·
[door movement](results/dbg-fp_w_walls_2.gif) · [optimization](results/res-final_1.gif).
