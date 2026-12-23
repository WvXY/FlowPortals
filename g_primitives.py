from itertools import count
from weakref import WeakValueDictionary

import numpy as np


class GeometryIds:
    """Each mesh and its later edge splits share one set of local counters."""

    def __init__(self):
        self.vertices = count()
        self.edges = count()
        self.faces = count()


_standalone_ids = GeometryIds()


class _GeoBase:
    __guid = 0
    # Legacy lookups should not keep discarded meshes or samples alive.
    obj_list = WeakValueDictionary()

    def __init__(self):
        self.guid = _GeoBase.__guid
        _GeoBase.__guid += 1
        _GeoBase.obj_list[self.guid] = self

    @property
    def id(self):
        return self.guid

    @staticmethod
    def reset_guid():
        _GeoBase.__guid = 0

    def get_by_guid(self, guid):
        return self.obj_list.get(guid)

    def get_guid(self):
        return self.guid

    def _replace(self, target, old, new):
        if isinstance(target, list):  # in-place replacement
            target[target.index(old)] = new
        elif isinstance(target, set):
            target.remove(old)
            target.add(new)
        return False

    @staticmethod
    def clear_all():
        _GeoBase.obj_list.clear()
        _GeoBase.__guid = 0

    def __hash__(self):
        return hash(self.guid)


class _GInfo:
    _is_visited = False
    _is_blocked = False

    def reset_visit_status(self):
        self._is_visited = False

    @property
    def is_visited(self):
        return self._is_visited

    @is_visited.setter
    def is_visited(self, value):
        if not isinstance(value, bool):
            raise TypeError("Value must be boolean")
        self._is_visited = value

    def visit(self):
        self._is_visited = True

    # block/fixed actions
    @property
    def is_blocked(self):
        return self._is_blocked

    @property
    def is_fixed(self):
        return self._is_blocked

    @is_blocked.setter
    def is_blocked(self, value):
        self._is_blocked = value

    @is_fixed.setter
    def is_fixed(self, value):
        self.is_blocked = value


class Vertex(_GeoBase, _GInfo):
    node_list = WeakValueDictionary()

    def __init__(self, pos, *, ids=_standalone_ids):
        super().__init__()
        self.ids = ids
        self.vid = next(ids.vertices)
        Vertex.node_list[self.vid] = self
        self.pos = np.array(pos, dtype=float)
        self.edges = set()

    # position actions
    def set_pos(self, new_pos):
        self.pos = np.array(new_pos, dtype=float)

    # edge actions
    def set_edges(self, edges):
        self.edges = set(edges)

    def set_is_fixed(self, is_fixed):
        self.is_fixed = is_fixed

    def remove_edges(self, *half_edges):
        for half_edge in half_edges:
            self.edges.remove(half_edge)

    def replace_edge(self, old_edge, new_edge):
        self._replace(self.edges, old_edge, new_edge)

    def add_edges(self, new_edges):
        self.edges.update(new_edges)

    # properties and aliases
    @property
    def x(self):
        return self.pos[0]

    @property
    def y(self):
        return self.pos[1]

    @property
    def z(self):
        return self.pos[2]

    @property
    def xy(self):
        return self.pos[:2]

    @property
    def faces(self):
        return {e.face for e in self.edges}

    @property
    def half_edges(self):
        return self.edges

    @property
    def dim(self):
        return len(self.pos)

    def __sub__(self, other):
        return self.pos - other.pos

    def is_same_id(self, other):
        return self.ids is other.ids and self.vid == other.vid

    @xy.setter
    def xy(self, value):
        if len(value) != 2:
            raise ValueError("The input must have exactly two elements.")
        self.pos[:2] = value

    @staticmethod
    def get_by_vid(nid):
        return Vertex.node_list.get(nid)

    @staticmethod
    def clear():
        Vertex.node_list.clear()
        _standalone_ids.vertices = count()


class Edge(_GeoBase, _GInfo):
    edge_list = WeakValueDictionary()

    def __init__(self, origin, to, is_blocked=False):
        super().__init__()
        self.__eid = next(origin.ids.edges)
        Edge.edge_list[self.eid] = self

        # half edge with direction origin -> to
        self.ori = origin
        self.to = to
        self.face = None
        self.twin = None
        self.next = None
        self.prev = None

        self.is_blocked = is_blocked

    @property
    def id(self):
        return self.__eid

    def set_properties(self, face, twin, prev, next, diag_vertex=None):
        self.face = face
        self.twin = twin
        self.next = next
        self.prev = prev

    def get_dir(self):
        return (self.to.xy - self.ori.xy) / np.linalg.norm(
            self.to.xy - self.ori.xy
        )

    def get_orth(self):
        return np.array([self.get_dir()[1], -self.get_dir()[0]])

    def get_mid(self):
        return self.get_center()

    def get_center(self):
        return (self.ori.xy + self.to.xy) / 2

    def get_length(self):
        return np.linalg.norm(self.to.xy - self.ori.xy)

    @property
    def eid(self):
        return self.__eid

    @property
    def diagonal_vertex(self):
        if self.next.to == self.prev.ori:
            return self.next.to
        print(f"Edge{self.eid} info is not correct (diagonal_vertex)")
        print(f"Edge{self.eid} next: {self.next.eid} prev: {self.prev.eid}")
        return None

    @property
    def is_outer(self):
        return not self.twin

    @property
    def is_inner(self):
        return self.is_blocked and self.twin is not None

    @staticmethod
    def get_by_eid(eid):
        return Edge.edge_list.get(eid)

    # geometry utils
    def disconnect(self):
        if self.is_outer:
            return

        self.prev.next = self.twin.next
        self.next.prev = self.twin.prev
        self.twin.prev.next = self.next
        self.twin.next.prev = self.prev

    @staticmethod
    def clear():
        Edge.edge_list.clear()
        _standalone_ids.edges = count()


class Face(_GeoBase, _GInfo):
    face_list = WeakValueDictionary()

    def __init__(self, *, ids=_standalone_ids):
        super().__init__()
        self.__fid = next(ids.faces)
        Face.face_list[self.fid] = self
        self.edges = []  # order matters, do not use set

    @property
    def adjs(self):
        """Get adjacent faces"""
        return {e.twin.face for e in self.edges if e.twin}

    @property
    def half_edges(self):
        return self.edges

    def set_edges(self, edges):
        self.edges = list(edges)

    def replace_edge(self, old_edge, new_edge):
        self._replace(self.edges, old_edge, new_edge)

    @property
    def verts(self):
        return [e.ori for e in self.edges]

    @property
    def area(self):
        a, b, c = self.verts
        return ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2

    @property
    def flipped(self):
        return self.area < 0

    @property
    def neighbors(self):
        return self.adjs

    @property
    def fid(self):
        return self.__fid

    @property
    def id(self):
        return self.__fid

    @property
    def xy(self):
        return self.center

    @property
    def x(self):
        return self.center[0]

    @property
    def y(self):
        return self.center[1]

    @property
    def center(self):
        a, b, c = self.verts
        return (a.xy + b.xy + c.xy) / 3

    def get_shared_edge(self, other: "Face"):
        for e in self.half_edges:
            if e.twin and e.twin.face == other:
                return e
        return None

    @staticmethod
    def get_by_fid(fid):
        return Face.face_list.get(fid)

    def __gt__(self, other):
        return self.fid > other.fid

    def __lt__(self, other):
        return self.fid < other.fid

    @staticmethod
    def clear():
        Face.face_list.clear()
        _standalone_ids.faces = count()


# alias
Point = Vertex
Line = Edge
