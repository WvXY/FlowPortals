"""Shared, headless setup for the door placement experiments."""

import numpy as np

from f_layout import FLayout
from g_primitives import Point
from s_door_component import DoorComponent
from s_door_system import DoorSystem
from s_ecs import ECS
from u_loader import UConfig, ULoader
from u_obj_loader import UObjData


def build_layout(data: UObjData) -> FLayout:
    layout = FLayout()
    layout.from_obj_data(data)
    layout.init_rooms()
    layout.set_room_connections()
    return layout


def load_case(case_id: int) -> tuple[FLayout, UConfig]:
    config, data = ULoader.load_config().get_config_and_obj(case_id)
    return build_layout(data), config


def _edge(layout, eid):
    edge = layout.get_by_eid(eid)
    if edge is None:
        raise ValueError(f"Unknown edge {eid}")
    return edge


def _door(layout, room_a, room_b, length=None):
    left, right = layout.get_by_rid(room_a), layout.get_by_rid(room_b)
    if left is None or right is None:
        raise ValueError(f"Unknown room in door {room_a} -> {room_b}")
    if length is None:
        return DoorComponent(left, right)
    return DoorComponent(left, right, length)


def create_door_system(layout: FLayout, config: UConfig) -> DoorSystem:
    ecs = ECS()
    system = DoorSystem(
        ecs, layout, rng=np.random.RandomState(config.random_seed)
    )
    for spec, eid in zip(config.doors, config.initial_edges, strict=True):
        door = _door(layout, *spec)
        if eid is not None:
            door.bind_edge = _edge(layout, eid)
        ecs.add_door_component(door)

    entrance = DoorComponent(None, None)
    eid, entrance.ratio = config.front_door
    entrance.need_optimization = False
    entrance.bind_edge = _edge(layout, eid)
    entrance.e_len = entrance.bind_edge.get_length()
    ecs.add_door_component(entrance)
    system.activate_all()
    return system


def single_door_system(layout: FLayout, *, eid=None, ratio=0.5, seed=0):
    system = DoorSystem(ECS(), layout, rng=np.random.RandomState(seed))
    door = _door(layout, 0, 1)
    door.ratio = ratio
    if eid is not None:
        door.bind_edge = _edge(layout, eid)
    system.ecs.add_door_component(door)
    system.activate_all()
    return system


def make_sample_points(fp, n=300, *, rng=np.random):
    """Sample the unit square, optionally rejecting points outside a layout."""
    if fp is not None and not any(face.area > 0 for face in fp.faces):
        raise ValueError("Cannot sample a layout without walkable faces")
    points = []
    while len(points) < n:
        # Draw at most the number still needed. This consumes exactly the
        # same random stream as rejecting one point at a time.
        batch = [Point(xy) for xy in rng.random((n - len(points), 2))]
        if fp is None:
            return batch
        faces = fp.locate_points(batch)
        points.extend(p for p, face in zip(batch, faces) if face is not None)
    return points
