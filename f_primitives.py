from itertools import count
from weakref import WeakValueDictionary

import numpy as np

from g_primitives import Edge, Face, Vertex, _GeoBase


class _FInfo:
    room = None
    is_active = True


class FVertex(Vertex, _FInfo):
    def __repr__(self):
        return f"FVertex {self.vid} ({self.x:.2f}, {self.y:.2f})"


class FEdge(Edge, _FInfo):
    def __repr__(self):
        return f"FEdge {self.eid} ({self.ori.vid} -> {self.to.vid})"


class FFace(Face, _FInfo):
    def __repr__(self):
        return f"FFace {self.fid} (Verts {[v.vid for v in self.verts]})"


class FRoom(_FInfo, _GeoBase):
    _standalone_ids = count()
    _rooms = WeakValueDictionary()

    def __init__(self, rid=None):
        super().__init__()
        self.rid = next(self._standalone_ids) if rid is None else rid
        self._rooms[self.rid] = self
        self.faces = set()
        self.adjs = set()

    def add_adj(self, room):
        self.adjs.add(room)

    def add_face(self, face):
        self.faces.add(face)
        face.room = self

    def replace_face(self, old_face, new_face):
        self.remove_faces([old_face])
        self.add_face(new_face)

    def remove_faces(self, faces):
        for face in faces:
            if face in self.faces:
                self.faces.remove(face)
                face.room = None

    def get_all_edges(self):
        return {edge for face in self.faces for edge in face.edges}

    def get_wall_edges(self):
        return {
            edge
            for edge in self.get_all_edges()
            if edge.twin is None or edge.twin.face not in self.faces
        }

    def get_area(self):
        return sum(f.area for f in self.faces)

    def get_center(self):
        centers = [f.center for f in self.faces]
        areas = [f.area for f in self.faces]
        return tuple(np.average(centers, axis=0, weights=areas))

    def get_shared_edges(self, other: "FRoom"):
        """Return both orientations of each shared wall in stable order."""
        shared = [
            e
            for e in self.get_wall_edges()
            if e.twin is not None and e.twin.face in other.faces
        ]
        shared.sort(key=lambda edge: edge.eid)
        return [side for edge in shared for side in (edge, edge.twin)]

    @property
    def id(self):
        return self.rid

    def get_by_rid(self, rid):
        return self._rooms.get(rid)

    def __repr__(self):
        return (
            f"FRoom {self.rid} (Faces {[f.fid for f in self.faces]}, "
            f"Adjs {[r.rid for r in self.adjs]})"
        )


FNode = FVertex
FPoint = FVertex
