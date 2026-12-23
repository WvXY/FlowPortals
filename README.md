# FlowPortals: Door Placement Optimizer

FlowPortals triangulates a floor plan, locates rooms separated by walls, and
optimizes door placements using walking distances through the resulting mesh.

## Setup

Use Python 3.11 or newer and a C++17 compiler. The repository pins the PythonCDT
binding and its dependencies as Git submodules. From the repository root:

```bash
git submodule update --init --recursive
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
python -m pip install numpy matplotlib pytest
# CMake 4 needs the policy setting for the pinned CDT sources.
export CMAKE_ARGS="-DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DPYBIND11_FINDPYTHON=ON"
python -m pip install ./PythonCDT
python -m pytest -q
```

For a fresh checkout, `git clone --recurse-submodules https://github.com/WvXY/FlowPortals.git`
fetches the submodules as part of the clone. In PowerShell, use
`$env:CMAKE_ARGS = "-DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DPYBIND11_FINDPYTHON=ON"`
instead of `export`.

## Run an experiment

- `python e_multi_optimize.py` animates the first case in `configs.toml`.
- `python e_single_optimize.py` optimizes a door between two rooms at a constant temperature.
- `python e_ground_truth.py` sweeps a door along its wall and writes two SVG plots.
- `python e_debug_draw.py` writes a GIF with geometry IDs into `results/`.

To run a configured case without a GUI:

```python
from e_multi_optimize import create_optimizer

optimizer, config = create_optimizer(case_id=1)  # cases are zero-based
score = optimizer.run(config.iterations, sigma=config.sigma)
print(score, optimizer.best_ratio)
```

`run()` restores the best placement before returning. For interactive use, call
`init()`, then `step(sigma=...)` once per iteration, then `end()` to restore it.
The optimizer and animation use the same objective and seeded random stream.

## Floor plans and configuration

Each case specifies an OBJ file, `doors` as `[room_a, room_b, optional_length]`,
and `front_door` as `[half_edge_id, ratio]`. The optional `initial_edges` list
sets one starting half-edge per door. Without it, the first eligible shared wall
by ID is used. Lengths refer to the normalized floor plan; ratios run from 0 at
the edge's origin to 1 at its end. Use the debug drawing to inspect IDs when
changing a floor plan. IDs are local to each layout, not global across cases.

## Code map

| Modules | Responsibility |
| --- | --- |
| `g_*` | Half-edge mesh, navigation, and path simplification |
| `f_*` | Rooms, floor plans, and room adjacency |
| `s_*` | Door components, movement, and reversible mesh edits |
| `o_*` | Path objectives and Metropolis-Hastings optimization |
| `e_setup.py` | Shared layout, door, and sample construction |
| Other `e_*` | Executable experiments and visualization |
| `u_*` | Loaders, triangulation, path search, and drawing utilities |
| `unittest/t_*` | Headless tests, discovered by pytest from the root |

## Gallery

### Navmesh path
![Navmesh - Path](results/unittest_navmesh-fp_wo_wall_4.png)

### Debug
![Debug](results/dbg-fp_w_walls_2.gif)

### Results
![Result1](results/res-final_1.gif)

## Known limitations

- A point exactly on a shared wall can belong to more than one face.
- The optional debug logger uses filenames that are not valid on Windows.

Use Black with `--line-length=80 --preview` for Python formatting.
