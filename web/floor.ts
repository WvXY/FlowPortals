import type { Edge, Floor, Opening, Plan, Point, Room, Triangle, Triangulate, Wall } from "./types.ts";
import { position } from "./types.ts";
import { cleanName, cross, distance, items, point, record, screenRound, wallGraph } from "./input.ts";

export { importObj } from "./input.ts";

const MAX_ROOMS = 32;
const MAX_DOORS = 32;
const BOUNDARY_ERROR = "Close the outer boundary and keep all partitions inside.";

function coordinates(vertices: Point[]) {
  const xs = vertices.map(p => p[0]), ys = vertices.map(p => p[1]);
  const left = Math.min(...xs), bottom = Math.max(...ys);
  const scale = Math.max(Math.max(...xs) - left, bottom - Math.min(...ys));
  if (scale > 1000) throw new Error("The plan must be at most 1000 m across.");
  if (vertices.every(p => Math.abs(cross(vertices[0], vertices[vertices.length - 1], p)) < 1e-7)) {
    throw new Error("Draw a closed boundary with a nonzero area.");
  }
  function normal([x, y]: Point): Point {
    return [(x - left) / scale, (y - bottom) / -scale];
  }
  function screen([x, y]: Point): Point {
    return [screenRound(left + x * scale), screenRound(bottom - y * scale)];
  }
  return { scale, normal, screen };
}

type Coordinates = ReturnType<typeof coordinates>;
interface Face {
  triangle: Triangle;
  sides: Edge[];
  area: number;
  center: Point;
  room: number;
}

function layout(points: Point[], constraints: [number, number][], triangulate: Triangulate) {
  let indices: ReturnType<Triangulate>;
  try {
    indices = triangulate(points, constraints);
  } catch {
    throw new Error("Check the boundary for overlapping walls or gaps.");
  }
  const directed = new Map<number, Edge>();
  const key = (i: number, j: number) => i * points.length + j;
  const faces: Face[] = indices.map((ids, f) => {
    const [a, b, c] = ids.map(i => points[i]);
    if (!a || !b || !c) throw new Error(BOUNDARY_ERROR);
    const sides = ids.map((i, side) => {
      const j = ids[(side + 1) % 3];
      if (directed.has(key(i, j))) throw new Error(`Duplicate directed edge: ${i} -> ${j}`);
      const twin = directed.get(key(j, i)) ?? null;
      const edge: Edge = { a: points[i], b: points[j], id: 3 * f + side, room: -1, twin };
      if (twin) twin.twin = edge;
      directed.set(key(i, j), edge);
      return edge;
    });
    return {
      triangle: [a, b, c], sides, area: cross(a, b, c) / 2, room: -1,
      center: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3],
    };
  });

  // Interior walls follow sorted endpoint order. Boundary walls have only one side.
  const blocked = new Set<Edge>();
  const edges = constraints.map(([a, b]) => {
    const edge = directed.get(key(a, b)) ?? directed.get(key(b, a));
    if (!edge) throw new Error(BOUNDARY_ERROR);
    blocked.add(edge);
    if (edge.twin) blocked.add(edge.twin);
    return edge;
  });

  // Legacy room numbers start with face 0, then seed from highest face ID down.
  const groups: Face[][] = [];
  for (const seed of [faces[0], ...faces.slice(1).reverse()]) {
    if (seed.room !== -1) continue;
    const id = groups.length;
    if (id >= MAX_ROOMS) throw new Error(`Use at most ${MAX_ROOMS} rooms.`);
    groups.push([]);
    seed.room = id;
    const stack = [seed];
    while (stack.length) {
      for (const side of stack.pop()!.sides) {
        side.room = id;
        if (!side.twin || blocked.has(side)) continue;
        const next = faces[Math.floor(side.twin.id / 3)];
        if (next.room === -1) {
          next.room = id;
          stack.push(next);
        }
      }
    }
  }
  for (const face of faces) groups[face.room].push(face);
  return { edges, blocked, faces, groups };
}

function contains({ triangle: [a, b, c], area }: Face, p: Point): boolean {
  const threshold = -2e-12 * area;
  return area > 0 && cross(a, b, p) >= threshold && cross(b, c, p) >= threshold && cross(c, a, p) >= threshold;
}

function makeRooms(raw: unknown, { faces, blocked, groups }: ReturnType<typeof layout>,
                   { normal, screen, scale }: Coordinates): Room[] {
  const labels = new Map<number, Plan["labels"][number]>();
  for (const label of items(raw ?? [], "labels", MAX_ROOMS)) {
    if (label === null) continue;
    if (!record(label) || !("at" in label)) throw new Error("Each label needs a position.");
    const at = point(label.at), p = normal(at);
    const face = faces.find(f => contains(f, p));
    // Ignore stale labels outside the plan or crossed by a new wall.
    if (!face || face.sides.some(e => blocked.has(e) && Math.abs(cross(e.a, e.b, p)) < 1e-12)) continue;
    const name = cleanName(label.name ?? `Room ${face.room + 1}`);
    if (!labels.has(face.room)) labels.set(face.room, { at, name });
  }

  return groups.map((group, id) => {
    let area = 0, correction = 0, x = 0, y = 0;
    let largest = group[0];
    for (const face of group) {
      if (face.area > largest.area) largest = face;
      x += face.center[0] * face.area;
      y += face.center[1] * face.area;
      // Compensate for small triangles when summing areas of very different sizes.
      const next = area + face.area;
      correction += area >= face.area ? area - next + face.area : face.area - next + area;
      area = next;
    }
    area += correction;
    const center: Point = [x / area, y / area];
    const label = labels.get(id) ?? {
      at: screen(group.some(f => contains(f, center)) ? center : largest.center),
      name: `Room ${id + 1}`,
    };
    const triangles = group.map(({ triangle: [a, b, c] }): Triangle => [screen(a), screen(b), screen(c)]);
    return { id, ...label, area: area * scale ** 2, triangles };
  });
}

function length({ a, b }: Edge): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return Math.sqrt(dx * dx + dy * dy);
}

function direction({ a, b }: Edge, len: number): Point {
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
}

function makeWall(a: Point, b: Point, edge: Edge): Wall {
  const wall: Wall = { a: [...a], b: [...b], rooms: [edge.room] };
  if (edge.twin) wall.rooms.push(edge.twin.room);
  else {
    const [dx, dy] = direction(edge, length(edge));
    wall.inward = [-dy, -dx];
  }
  return wall;
}

function openings(raw: Record<string, unknown>, connect: boolean, edges: Edge[], rooms: Room[],
                  { scale, normal, screen }: Coordinates, parallel: boolean) {
  // A zero width denotes the fixed entrance marker; it does not cut a wall.
  function snap(at: unknown, width = 0): Opening | null {
    const p = normal(point(at));
    let best = Infinity, match: Opening | null = null;
    for (const edge of edges) {
      if (width && (!edge.twin || edge.room === edge.twin.room)) continue;
      if (!width && edge.twin) continue;
      const len = length(edge);
      if (len <= width + 1e-10) continue;
      const margin = width / (2 * len);
      const [dx, dy] = direction(edge, len);
      const projected = ((p[0] - edge.a[0]) * dx + (p[1] - edge.a[1]) * dy) / len;
      const ratio = Math.min(Math.max(projected, margin), 1 - margin);
      const gap = distance(p, [edge.a[0] + dx * ratio * len, edge.a[1] + dy * ratio * len]);
      if (gap < best) {
        best = gap;
        match = { edge, ratio, width };
      }
    }
    return best * scale <= 0.03 ? match : null;
  }

  // Components join only through doors, not merely through a shared wall.
  const group = rooms.map(room => room.id);
  const pairs = new Set<string>();
  const doors: Opening[] = [];
  const specs: Plan["doors"] = [];
  function add(door: Opening, width: number, hinge = 1, swing = 1) {
    const left = door.edge.room, right = door.edge.twin!.room;
    const pair = `${Math.min(left, right)}:${Math.max(left, right)}`;
    if (!parallel && pairs.has(pair)) {
      if (connect) return;
      throw new Error("Use only one door between each pair of rooms.");
    }
    if (doors.length >= MAX_DOORS) throw new Error(`Use at most ${MAX_DOORS} doors.`);
    pairs.add(pair);
    const before = group[right], after = group[left];
    for (let i = 0; i < group.length; i++) if (group[i] === before) group[i] = after;
    doors.push(door);
    specs.push({ at: screen(position(door)), width, hinge, swing });
  }

  const { doors: requested = [] } = raw;
  for (const spec of items(requested, "doors", MAX_DOORS)) {
    if (!record(spec) || !("at" in spec)) throw new Error("Each door needs a position.");
    const { width = 0.9, hinge = 1, swing = 1 } = spec;
    if (typeof width !== "number" || !(0.05 <= width && width <= 100)) {
      throw new Error("Door width must be a number from 0.05 to 100.");
    }
    if ((hinge !== 1 && hinge !== -1) || (swing !== 1 && swing !== -1)) {
      throw new Error("Door hinge and swing must be 1 or -1.");
    }
    const door = snap(spec.at, width / scale);
    if (door) add(door, width, hinge, swing);
    else if (!connect) throw new Error("Place the door on a shared wall with room for its width.");
  }

  let at = raw.entrance;
  if (connect) {
    for (const edge of [...edges].sort((a, b) => length(b) - length(a))) {
      if (!edge.twin || group[edge.room] === group[edge.twin.room]) continue;
      const width = Math.min(0.9, length(edge) * scale * 0.8);
      if (width >= 0.05) add({ edge, ratio: 0.5, width: width / scale }, width);
    }
    if (at == null) {
      // Break equal lengths by CDT creation order rather than plan endpoint order.
      const outer = edges.filter(e => !e.twin).sort((a, b) => length(b) - length(a) || a.id - b.id);
      if (!outer.length) throw new Error(BOUNDARY_ERROR);
      const { a, b } = outer[0];
      at = screen([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    }
  }
  const entrance = at == null ? null : snap(at);
  if (at != null && !entrance) throw new Error("Place the entrance on an exterior wall.");
  let message = "";
  if (group.length < 2) message = "Divide the plan into rooms, then add a door.";
  else if (new Set(group).size > 1) message = "Add doors to connect all rooms.";
  else if (!entrance) message = "Add an entrance on an exterior wall.";
  return { doors, specs, entrance, message };
}

/** Canonical editable geometry and uncut CDT faces, before any optimization. */
export function buildFloor(rawPlan: unknown, connect: boolean, triangulate: Triangulate, parallel = false): Floor {
  if (!record(rawPlan) || !("walls" in rawPlan) || typeof connect !== "boolean" ||
      (rawPlan.furnished !== undefined && typeof rawPlan.furnished !== "boolean")) {
    throw new Error("Expected a floor plan with walls and optional furnishings.");
  }
  const { vertices, constraints } = wallGraph(rawPlan.walls);
  const coords = coordinates(vertices);
  const mesh = layout(vertices.map(coords.normal), constraints, triangulate);
  const { edges, faces } = mesh;
  const walls = constraints.map(([a, b], i) => makeWall(vertices[a], vertices[b], edges[i]));
  const rooms = makeRooms(rawPlan.labels, mesh, coords);
  const { doors, specs, entrance, message } = openings(rawPlan, connect, edges, rooms, coords, parallel);
  const { scale, screen } = coords;
  const { name = "Untitled plan", furnished = false } = rawPlan;
  const plan: Plan = {
    name: cleanName(name),
    walls: walls.map(({ a, b }) => [a, b]),
    doors: specs,
    entrance: entrance && screen(position(entrance)),
    labels: rooms.map(({ at, name }) => ({ at, name })),
    furnished,
  };
  const triangles = faces.map(face => face.triangle);
  return { plan, rooms, walls, message, scale, screen, triangles, edges, doors, entrance };
}
