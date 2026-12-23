from g_primitives import Edge, Face, GeometryIds, Vertex
from u_cdt import CDT
from u_obj_loader import UObjData


class Mesh:
    """Triangular mesh with one directed half-edge per side of each face."""

    def __init__(self):
        self.set_default_types(Vertex, Edge, Face)
        self.verts = set()
        self.edges = set()
        self.faces = set()
        self.fixed_edges = []
        self.border_edges = []
        self.inner_fixed_edges = []

    def append(self, v=None, e=None, f=None):
        if v:
            self.verts.update(v)
        if e:
            self.edges.update(e)
        if f:
            self.faces.update(f)

    def remove(self, v_list=None, e_list=None, f_list=None):
        if v_list:
            self.verts.difference_update(v_list)
        if e_list:
            self.edges.difference_update(e_list)
        if f_list:
            self.faces.difference_update(f_list)

    @property
    def vertices(self):
        return self.verts

    def set_default_types(self, Vertex, Edge, Face):
        self.Vertex = Vertex
        self.Edge = Edge
        self.Face = Face

    def clear(self):
        self.faces.clear()
        self.edges.clear()
        self.verts.clear()
        self.fixed_edges = []
        self.border_edges.clear()
        self.inner_fixed_edges.clear()

    def reset_all_visit_status(self, rgeos):
        for g in rgeos:
            g.reset_visit_status()

    def get_by_vid(self, vid):
        return next((v for v in self.verts if v.vid == vid), None)

    def get_by_eid(self, eid):
        return next((e for e in self.edges if e.eid == eid), None)

    def get_by_fid(self, fid):
        return next((f for f in self.faces if f.fid == fid), None)

    def get_block_edges(self):
        # Door cuts can change the interior walls after triangulation.
        self.inner_fixed_edges = [e for e in self.edges if e.is_inner]
        return self.inner_fixed_edges + self.border_edges

    def from_obj_data(self, obj_data: UObjData):
        self.create(obj_data.verts, obj_data.edges)

    def create(self, vertices, edges, min_dist_to_constraint_edge=0.0):
        cdt = CDT(min_dist_to_constraint_edge)
        cdt.insert_vertices(vertices)
        cdt.insert_edges(edges)
        cdt.erase_outer_triangles()
        self.fixed_edges = cdt.get_fixed_edges(to_numpy=True)
        self.gen_mesh(
            cdt.get_vertices(to_numpy=True), cdt.get_triangles(to_numpy=True)
        )

    def gen_mesh(self, nodes, faces):
        """Build twins and mark constrained edges in linear expected time."""
        ids = GeometryIds()
        vertices = [self.Vertex(xy[:2], ids=ids) for xy in nodes]
        for vertex in vertices:
            vertex.is_fixed = True
        triangles = []
        directed = {}
        for i, j, k in faces:
            face = self.Face(ids=ids)
            triangles.append(face)
            sides = []
            for a, b in ((i, j), (j, k), (k, i)):
                if (a, b) in directed:
                    raise ValueError(f"Duplicate directed edge: {a} -> {b}")
                edge = self.Edge(vertices[a], vertices[b])
                directed[a, b] = edge
                twin = directed.get((b, a))
                if twin is not None:
                    edge.twin = twin
                    twin.twin = edge
                edge.face = face
                edge.ori.edges.add(edge)
                edge.to.edges.add(edge)
                sides.append(edge)
            for index, edge in enumerate(sides):
                edge.prev = sides[index - 1]
                edge.next = sides[(index + 1) % 3]
            face.set_edges(sides)

        self.border_edges = []
        self.inner_fixed_edges = []
        for a, b in self.fixed_edges:
            edge = directed.get((a, b)) or directed.get((b, a))
            if edge is None:
                continue  # Constraint outside the retained triangulation.
            edge.is_blocked = True
            if edge.twin is None:
                self.border_edges.append(edge)
            else:
                edge.twin.is_blocked = True
                self.inner_fixed_edges.extend((edge, edge.twin))

        self.verts = set(vertices)
        self.faces = set(triangles)
        self.edges = set(directed.values())
