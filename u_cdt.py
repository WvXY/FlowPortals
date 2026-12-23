"""Constrained Delaunay triangulation using PythonCDT."""

from itertools import combinations

import numpy as np
import pythoncdt as cdt


class CDT:
    def __init__(self, min_dist_to_constraint_edge=0.0):
        self._vertex_count = 0
        self.t = cdt.Triangulation(
            cdt.VertexInsertionOrder.AS_PROVIDED,
            cdt.IntersectingConstraintEdges.TRY_RESOLVE,
            min_dist_to_constraint_edge,
        )

    # input data
    def insert_vertices(self, vertices: list | np.ndarray):
        points = [cdt.V2d(*v) for v in vertices]
        self.t.insert_vertices(points)
        self._vertex_count += len(points)

    def insert_edges(self, indices: list | np.ndarray | None = None):
        # The native vertex list also includes a temporary super-triangle.
        # Constraint indices must refer only to the supplied vertices.
        n = self._vertex_count
        if indices is None:
            if n < 3:
                raise ValueError("A polygon needs at least three vertices")
            indices = [(i, (i + 1) % n) for i in range(n)]
        edges = []
        for start, end in indices:
            if not (0 <= start < n and 0 <= end < n):
                raise ValueError(
                    f"Constraint outside vertex range: {start}, {end}"
                )
            if start != end:
                edges.append(cdt.Edge(start, end))
        self.t.insert_edges(edges)

    # settings
    def erase_super_triangle(self):
        self.t.erase_super_triangle()

    def erase_outer_triangles_and_holes(self):
        self.t.erase_outer_triangles_and_holes()

    def erase_outer_triangles(self):
        self.t.erase_outer_triangles()

    # get data
    def get_triangles(self, to_numpy=False):
        if to_numpy:
            return self.t.triangles_array(copy=False)["vertices"].astype(int)
        return self.t.triangles

    def get_vertices(self, to_numpy=False):
        if to_numpy:
            points = self.t.vertices_array(copy=False)
            return np.column_stack((points["x"], points["y"]))
        return self.t.vertices

    def get_fixed_edges(self, to_numpy=False):
        if to_numpy:
            return np.array([[e.v1, e.v2] for e in self.t.fixed_edges])
        return self.t.fixed_edges

    def get_edges(self, to_numpy=False):
        # PythonCDT exposes fixed edges only; include unconstrained sides too.
        edges = {
            cdt.Edge(a, b)
            for triangle in self.t.triangles
            for a, b in combinations(triangle.vertices, 2)
        }
        if to_numpy:
            pairs = [(e.v1, e.v2) for e in sorted(edges)]
            return np.array(pairs, dtype=int).reshape(-1, 2)
        return edges
