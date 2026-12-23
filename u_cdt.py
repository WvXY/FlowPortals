# Constraint Delaunay Triangulation
# use CDT python binding
# https://github.com/artem-ogre/PythonCDT

import numpy as np

import PythonCDT as cdt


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
            return np.array(
                [
                    [tri.vertices[0], tri.vertices[1], tri.vertices[2]]
                    for tri in self.t.triangles
                ]
            )
        return self.t.triangles

    def get_vertices(self, to_numpy=False):
        if to_numpy:
            return np.array([[v.x, v.y] for v in self.t.vertices])
        return self.t.vertices

    def get_fixed_edges(self, to_numpy=False):
        if to_numpy:
            return np.array([[e.v1, e.v2] for e in self.t.fixed_edges])
        return self.t.fixed_edges

    def get_edges(self, to_numpy=False):
        if to_numpy:
            return np.array([[e.v1, e.v2] for e in self.t.edges])
        return self.t.edges
