"""Load floor-plan geometry from Wavefront OBJ files."""

from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path

import numpy as np


@dataclass(eq=False)
class UObjData:
    verts: np.ndarray | None = None
    edges: list[tuple[int, int]] | None = None
    faces: list[tuple[int, int, int]] | None = None

    @property
    def vertices(self):
        return self.verts

    @vertices.setter
    def vertices(self, value):
        self.verts = value


class UObjLoader:
    __root_dir = Path(__file__).resolve().parent

    @classmethod
    def set_root_dir(cls, root_dir):
        cls.__root_dir = Path(root_dir)

    @classmethod
    def load(cls, obj_path: str | Path) -> UObjData:
        # Existing case files spell project-relative paths as '/assets/...'.
        if isinstance(obj_path, str) and obj_path.startswith("/assets/"):
            obj_path = obj_path[1:]
        path = cls.__root_dir / obj_path
        vertices, edges, faces = [], [], []
        with path.open(encoding="utf-8") as source:
            for line in source:
                fields = line.partition("#")[0].split()
                if not fields:
                    continue
                kind, *values = fields
                if kind == "v":
                    if len(values) < 3:
                        raise ValueError(f"Expected XYZ coordinates in {path}")
                    vertices.append(tuple(map(float, values[:3])))
                elif kind == "l":
                    edges.extend(pairwise(_indices(values, len(vertices))))
                elif kind == "f" and len(values) == 3:
                    faces.append(_indices(values, len(vertices)))

        if not vertices:
            raise ValueError(f"No vertices in {path}")
        # Preserve first occurrence order: case edge IDs depend on it.
        unique = []
        lookup = {}
        remap = []
        for vertex in vertices:
            key = tuple(round(coord, 6) for coord in vertex)
            if key not in lookup:
                lookup[key] = len(unique)
                unique.append(vertex)
            remap.append(lookup[key])

        # Project Rhino's XZ plane, normalize both axes at the same scale,
        # then flip Z to match the navigation coordinates.
        points = np.array(unique, dtype=float)[:, [0, 2]]
        span = np.ptp(points)
        if span == 0:
            raise ValueError(f"Cannot normalize zero-span geometry in {path}")
        points = (points - points.min()) / span
        points[:, 1] = 1 - points[:, 1]
        return UObjData(
            points,
            [(remap[a], remap[b]) for a, b in edges] or None,
            [(remap[a], remap[b], remap[c]) for a, b, c in faces] or None,
        )


def _indices(fields, vertex_count):
    """Translate OBJ's one-based or relative vertex references to zero-based."""
    indices = []
    for field in fields:
        index = int(field.partition("/")[0])
        if index == 0 or abs(index) > vertex_count:
            raise ValueError(f"Invalid OBJ vertex index: {index}")
        indices.append(index - 1 if index > 0 else vertex_count + index)
    return tuple(indices)
