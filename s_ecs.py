class ECS:
    """Store doors and track which ones share a room."""

    def __init__(self):
        self.next_entity_id = 0
        self.doors = {}
        self.connections = {}

    def create_entity(self):
        entity_id = self.next_entity_id
        self.next_entity_id += 1
        return entity_id

    def add_door_component(self, door_comp):
        entity_id = self.create_entity()
        self.connections[door_comp] = []
        rooms = set(door_comp.rooms) - {None}
        for other in self.doors.values():
            if rooms.intersection(other.rooms):
                self.connections[door_comp].append(other)
                self.connections[other].append(door_comp)
        self.doors[entity_id] = door_comp
        return entity_id

    def get_door_component(self, entity_id):
        return self.doors.get(entity_id)

    def get_adjacent_doors(self, door_comp):
        return self.connections.get(door_comp, [])

    def remove_door_component(self, entity_id):
        door = self.doors.pop(entity_id, None)
        if door is not None:
            for neighbor in self.connections.pop(door):
                self.connections[neighbor].remove(door)
