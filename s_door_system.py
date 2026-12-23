import numpy as np

from u_geometry import projection_on_edge, remove_vertex, split_half_edge


class DoorSystem:
    """Move doors on shared walls and keep the layout triangulation in sync."""

    def __init__(self, ecs, fp, *, rng=np.random):
        self.rng = rng
        self.ecs = ecs
        self.fp = fp

    def activate_all(self):
        # Collect shared walls before any of them are split.
        for door in self.ecs.doors.values():
            if not door.need_optimization:
                continue
            left, right = door.rooms
            if left is None or right is None or door.d_len <= 0:
                raise ValueError(
                    f"Expected two rooms and a positive length for {door}"
                )
            door.shared_edges = [
                edge
                for edge in left.get_shared_edges(right)
                if edge.get_length() > door.d_len
            ]
            if not door.shared_edges:
                raise ValueError(f"No shared wall fits {door}")
            if (
                door.bind_edge is not None
                and door.bind_edge not in door.shared_edges
            ):
                raise ValueError(f"Invalid starting wall for {door}")
        for door in self.ecs.doors.values():
            self.activate(door)

    def deactivate_all(self):
        for door in reversed(self.ecs.doors.values()):
            self.deactivate(door)

    def _movable_doors(self):
        return (
            door
            for door in self.ecs.doors.values()
            if door.need_optimization and door.is_active
        )

    def propose(self, sigma=0.1):
        for door in self._movable_doors():
            self.step(door, sigma=sigma)

    def move_all_by(self, delta):
        for door in self._movable_doors():
            self.step(door, delta)

    def reject(self):
        for door in self._movable_doors():
            self.manually_load_history(
                door, door.history["bind_edge"], door.history["ratio"]
            )

    def load_manually(self, edges, ratios):
        if not len(edges) == len(ratios) == len(self.ecs.doors):
            raise ValueError("Expected one edge and ratio per door")
        for door, edge, ratio in zip(self.ecs.doors.values(), edges, ratios):
            self.manually_load_history(door, edge, ratio)

    def get_states(self):
        doors = self.ecs.doors.values()
        return [d.bind_edge for d in doors], [d.ratio for d in doors]

    def activate(self, door_comp):
        """Cut the opening, inheriting each new face's room from its side."""
        if door_comp.is_active:
            raise ValueError("Door is already active")
        if not door_comp.need_optimization:
            door_comp.is_active = True
            return  # The fixed entrance is a marker, not a mesh cut.

        if door_comp.ratio is None:
            door_comp.ratio = 0.5
        if door_comp.bind_edge is None:
            door_comp.bind_edge = door_comp.shared_edges[0]
        self._calc_bedge_cache(door_comp)
        low, high = door_comp.move_limit
        if not low <= door_comp.ratio <= high:
            raise ValueError(f"Door extends beyond its wall: {door_comp}")
        edge = door_comp.bind_edge
        owners = edge.face.room, edge.twin.face.room
        door_comp.verts, door_comp.edges, door_comp.faces = [], [], []
        # Cut the far jamb first so the original half-edge still contains
        # the near jamb. The second split creates the traversable segment.
        for position in self._cut_at(door_comp, door_comp.ratio):
            vertices, edges, faces = split_half_edge(edge, position)
            door_comp.verts.extend(vertices)
            door_comp.edges.extend(edges)
            door_comp.faces.extend(faces)
            for room, face in zip(owners, faces):
                room.add_face(face)

        opening = edges[0]
        opening.is_blocked = opening.twin.is_blocked = False
        door_comp.is_active = True
        self.sync_floor_plan(door_comp)

    def deactivate(self, door_comp):
        if not door_comp.is_active:
            return
        if not door_comp.need_optimization:
            door_comp.is_active = False
            return

        # A later cut can touch a jamb of an earlier door. Undo dependent
        # cuts first, then put them back once both jambs have been removed.
        suspended = []
        neighbors = self.ecs.get_adjacent_doors(door_comp).copy()
        while any(len(v.half_edges) != 8 for v in door_comp.verts):
            if not neighbors:
                raise RuntimeError(
                    f"Cannot undo dependent cuts for {door_comp}"
                )
            neighbor = neighbors.pop()
            if neighbor.is_active:
                self.deactivate(neighbor)
                suspended.append(neighbor)

        for vertex in reversed(door_comp.verts):
            remove_vertex(vertex)
        for room in door_comp.rooms:
            room.remove_faces(door_comp.faces)
        door_comp.is_active = False
        self.sync_floor_plan(door_comp)
        for neighbor in reversed(suspended):
            self.activate(neighbor)

    def step(self, door_comp, delta=None, sigma=0.1):
        if not door_comp.is_active or not door_comp.need_optimization:
            return
        if delta is None:
            delta = self.rng.normal(0, sigma)
        door_comp.history.update(
            bind_edge=door_comp.bind_edge, ratio=door_comp.ratio
        )
        ratio = door_comp.ratio + delta / door_comp.e_len
        low, high = door_comp.move_limit
        if low <= ratio <= high:
            self._move_to(door_comp, ratio)
        else:
            self._to_next_edge(door_comp, forward=ratio > high)

    def _projection_to_edge(self, door_comp, loc):
        return projection_on_edge(door_comp.bind_edge, loc)

    def xy_to_ratio(self, door_comp, pos):
        edge = door_comp.bind_edge
        return (pos - edge.ori.xy) @ edge.get_dir() / door_comp.e_len

    def ratio_to_xy(self, door_comp, ratio):
        edge = door_comp.bind_edge
        return edge.ori.xy + edge.get_dir() * ratio * door_comp.e_len

    def _cut_at(self, door_comp, ratio):
        offset = door_comp.bind_edge.get_dir() * door_comp.d_len / 2 * 0.95
        center = self.ratio_to_xy(door_comp, ratio)
        return center + offset, center - offset

    def _calc_bedge_cache(self, door_comp):
        # The unsplit length is needed even while the door is active.
        door_comp.e_len = door_comp.bind_edge.get_length()
        margin = door_comp.d_len / (2 * door_comp.e_len)
        door_comp.move_limit = [margin, 1 - margin]

    def _move_to(self, door_comp, ratio):
        door_comp.ratio = ratio
        for vertex, position in zip(
            door_comp.verts, self._cut_at(door_comp, ratio)
        ):
            vertex.xy = position

    def _to_next_edge(self, door_comp, forward):
        self.deactivate(door_comp)
        current = door_comp.bind_edge
        vertex = current.to if forward else current.ori
        # Both orientations are in shared_edges. At a dead end, turn back
        # along the same wall using its opposite half-edge.
        door_comp.bind_edge = next(
            (
                edge
                for edge in door_comp.shared_edges
                if edge not in (current, current.twin)
                and (edge.ori if forward else edge.to) is vertex
            ),
            current.twin,
        )
        self._calc_bedge_cache(door_comp)
        door_comp.ratio = door_comp.move_limit[0 if forward else 1]
        self.activate(door_comp)

    def manually_load_history(self, door_comp, edge, ratio):
        if not door_comp.need_optimization:
            return
        if door_comp.is_active and door_comp.bind_edge is edge:
            self._move_to(door_comp, ratio)
            return
        self.deactivate(door_comp)
        door_comp.bind_edge = edge
        door_comp.ratio = ratio
        self.activate(door_comp)

    def sync_floor_plan(self, door_comp):
        update = self.fp.append if door_comp.is_active else self.fp.remove
        update(door_comp.verts, door_comp.edges, door_comp.faces)
