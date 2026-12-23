import numpy as np

from f_primitives import FEdge, FFace, FRoom, FVertex
from g_navmesh import NavMesh


class FLayout(NavMesh):
    def __init__(self):
        super().__init__()
        self.set_default_types(FVertex, FEdge, FFace)
        self.rooms = set()
        self.adj_m = None

    def clear(self):
        super().clear()
        self.rooms.clear()
        self.adj_m = None

    def gen_mesh(self, nodes, faces):
        super().gen_mesh(nodes, faces)
        self.rooms.clear()
        self.adj_m = None

    def init_rooms(self):
        """Flood-fill connected faces without crossing constrained edges."""
        self.rooms.clear()
        self.adj_m = None
        unassigned = self.faces.copy()
        # Existing case files number the first triangle's room first, then
        # discover the remaining rooms from the highest triangle ID down.
        seeds = sorted(self.faces, key=lambda face: face.fid)
        if seeds:
            seeds.append(seeds.pop(0))
        for seed in reversed(seeds):
            if seed not in unassigned:
                continue
            room = FRoom(rid=len(self.rooms))
            self.rooms.add(room)
            unassigned.remove(seed)
            stack = [seed]
            while stack:
                face = stack.pop()
                room.add_face(face)
                for edge in face.edges:
                    if edge.is_blocked or edge.twin is None:
                        continue
                    neighbor = edge.twin.face
                    if neighbor in unassigned:
                        unassigned.remove(neighbor)
                        stack.append(neighbor)
        return True

    def set_room_connections(self):
        if not self.rooms:
            raise ValueError("Call init_rooms() before connecting rooms")

        for room in self.rooms:
            room.adjs.clear()
        self.adj_m = np.zeros((len(self.rooms), len(self.rooms)))
        for wall in self.get_inner_walls():
            if wall.eid > wall.twin.eid:
                continue  # One connection per pair of half-edges.
            left, right = wall.face.room, wall.twin.face.room
            if left is right:
                continue
            left.add_adj(right)
            right.add_adj(left)
            self.adj_m[left.rid, right.rid] = 1
            self.adj_m[right.rid, left.rid] = 1
        return True

    def get_inner_walls(self):
        return [e for e in self.edges if e.is_inner]

    def get_outer_walls(self):
        return [e for e in self.edges if e.is_blocked and e.is_outer]

    def get_by_rid(self, rid):
        return next((r for r in self.rooms if r.rid == rid), None)

    def clean(self):
        """Remove inactive geometry without changing the collection types."""
        self.verts = {v for v in self.verts if v.is_active}
        self.edges = {e for e in self.edges if e.is_active}
        self.faces = {f for f in self.faces if f.is_active}
