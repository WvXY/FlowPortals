class DoorComponent:

    def __init__(self, room0, room1, door_length=0.07):
        self.bind_edge = None  # e.g., FEdge
        self.bind_rooms = [room0, room1]

        # Door geometry properties
        self.d_len = door_length
        self.e_len = None
        self.ratio = None  # equivalent to "current position" of the door
        self.move_limit = None

        # Cached new geometry (vertices, edges, faces) after splitting
        self.verts = []
        self.edges = []
        self.faces = []
        self.shared_edges = []
        self.opening = None  # Walkable half-edge between the two jambs.

        # Status / flags
        self.is_active = False
        self.is_synced = True
        self.need_optimization = True

        # For storing some last-known states (history)
        self.history = {
            "bind_edge": None,
            "ratio": None,
        }

    @property
    def rooms(self):
        return self.bind_rooms

    def __repr__(self):
        rooms = [room.rid if room else None for room in self.rooms]
        edge = self.bind_edge.eid if self.bind_edge else None
        return (
            f"DoorComponent(rooms={rooms}, edge={edge}, "
            f"ratio={self.ratio}, is_active={self.is_active})"
        )
