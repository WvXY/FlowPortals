import type { Floor, Opening, Point } from './types.ts';

// A face's three sides are counterclockwise. Only walkable sides have a twin;
// crossing one gives the directed portal (side.origin, side.twin.origin).
interface Side { origin: Point; face: number; twin?: Side }
type Face = Side[];
type Corridor = (start: number, end: number) => Side[] | null;

function turn(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function link(a: Side, b: Side) {
  a.twin = b;
  b.twin = a;
}

function mesh(floor: Floor) {
  const directed = new Map<Point, Map<Point, Side>>();
  const faces = floor.triangles.map((triangle, face) => triangle.map((origin, i) => {
    const side: Side = {origin, face};
    const end = triangle[(i + 1) % 3];
    const twin = directed.get(end)?.get(origin);
    if (twin) link(side, twin);
    else {
      if (!directed.has(origin)) directed.set(origin, new Map());
      directed.get(origin)!.set(end, side);
    }
    return side;
  }));
  // Keep references by original edge ID: another door can move a side to a new face.
  const sides = faces.flat();
  for (const edge of floor.edges) {
    sides[edge.id].twin = undefined;
    if (edge.twin) sides[edge.twin.id].twin = undefined;
  }
  return {faces, sides};
}

// Split a->b and b->a at p. Retain the triangles at a, append the two at b,
// and keep both new diagonals walkable, as in split_half_edge.
function split(faces: Face[], edge: Side, reverse: Side, p: Point, open: boolean) {
  const left = faces[edge.face], right = faces[reverse.face];
  const i = (left.indexOf(edge) + 1) % 3, j = (right.indexOf(reverse) + 2) % 3;
  const next = left[i], prev = right[j];
  const forward = {origin: p, face: faces.length};
  const backward = {origin: reverse.origin, face: faces.length + 1};
  if (open) link(forward, backward);

  const leftDiagonal = {origin: left[(i + 1) % 3].origin, face: forward.face};
  const rightDiagonal = {origin: p, face: backward.face};
  left[i] = {origin: p, face: edge.face};
  right[j] = {origin: prev.origin, face: reverse.face};
  link(left[i], leftDiagonal);
  link(right[j], rightDiagonal);
  reverse.origin = p;
  next.face = forward.face;
  prev.face = backward.face;
  faces.push([next, leftDiagonal, forward], [rightDiagonal, prev, backward]);
}

function placement({edge: {a, b}, ratio, width}: Opening) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const length = Math.sqrt(dx * dx + dy * dy);
  if (!(length > width && width >= 0)) return null;
  const margin = width / (2 * length);
  if (!(ratio >= margin && ratio <= 1 - margin)) return null;
  const ux = dx / length, uy = dy / length;
  const center: Point = [a[0] + ux * ratio * length, a[1] + uy * ratio * length];
  // The reference inset leaves a little wall even at a door's travel limit.
  const x = ux * width / 2 * 0.95, y = uy * width / 2 * 0.95;
  const far: Point = [center[0] + x, center[1] + y];
  const near: Point = [center[0] - x, center[1] - y];
  return {center, far, near};
}

function locator(faces: Face[]) {
  const areas = faces.map(([a, b, c]) => turn(a.origin, b.origin, c.origin));
  function inside(face: number, p: Point): boolean {
    const area = areas[face];
    if (!(area > 0)) return false;
    const sides = faces[face], a = sides[0].origin, b = sides[1].origin, c = sides[2].origin;
    const limit = -1e-12 * area;
    return turn(a, b, p) >= limit && turn(b, c, p) >= limit && turn(c, a, p) >= limit;
  }
  function locate(p: Point): number {
    // Door centers belong to both sides. Break boundary ties in face creation order.
    for (let i = 0; i < faces.length; i++) if (inside(i, p)) return i;
    return -1;
  }
  return {inside, locate};
}

// Most placements have a unique corridor. Root the dual graph once, storing
// each crossing in both directions so a trip only visits its own corridor.
function tree(faces: Face[]): Corridor | null {
  const depth = new Int32Array(faces.length).fill(-1);
  const up: Side[] = [], down: Side[] = [], stack = [0];
  depth[0] = 0;
  while (stack.length) {
    const face = stack.pop()!;
    for (const side of faces[face]) {
      if (!side.twin || side === up[face]) continue;
      const child = side.twin.face;
      if (depth[child] !== -1) return null;
      depth[child] = depth[face] + 1;
      down[child] = side;
      up[child] = side.twin;
      stack.push(child);
    }
  }
  if (depth.includes(-1)) return null;
  return (a, b) => {
    const from: Side[] = [], to: Side[] = [];
    while (a !== b) {
      if (depth[a] >= depth[b]) {
        from.push(up[a]);
        a = down[a].face;
      } else {
        to.push(down[b]);
        b = down[b].face;
      }
    }
    return from.concat(to.reverse());
  };
}

// Tighten one funnel until a leg crosses the other. Both unique corridors
// and searches around obstacles use the same forced-corner test.
function firstBend(portals: Side[], apex: Point, end?: Point, from = 0): [Point, number] | null {
  let left = apex, right = apex, li = from, ri = from;
  for (let i = from; i < portals.length + (end ? 1 : 0); i++) {
    const side = portals[i];
    const l = side ? side.origin : end!, r = side ? side.twin!.origin : end!;
    if (turn(apex, right, r) <= 0) {
      if (apex !== right && turn(apex, left, r) <= 0) return [left, li];
      right = r;
      ri = i;
    }
    if (turn(apex, left, l) >= 0) {
      if (apex !== left && turn(apex, right, l) >= 0) return [right, ri];
      left = l;
      li = i;
    }
  }
  return null;
}

// Equal length paths can touch different jambs on a straight wall. Omit
// redundant collinear points, but never remove a reversal or a real turn.
function waypoints(path: Point[]): Point[] {
  const points: Point[] = [];
  for (const c of path) {
    while (points.length >= 2) {
      const a = points.at(-2)!, b = points.at(-1)!;
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (turn(a, b, c) !== 0 || dot < 0) break;
      points.pop();
    }
    points.push(c);
  }
  return points;
}

function funnel(portals: Side[], start: Point, end: Point): Point[] {
  const path = [start];
  let i = 0;
  while (true) {
    const bend = firstBend(portals, path.at(-1)!, end, i);
    if (!bend) break;
    if (path.at(-1) !== bend[0]) path.push(bend[0]);
    i = bend[1] + 1;
  }
  if (path.at(-1) !== end) path.push(end);
  return waypoints(path);
}

// With multiple corridors, a single parent per triangle loses valid routes.
// Search from actual funnel corners, with straight-line distance as a lower
// bound. Track the face at a corner so walls meeting there cannot be crossed.
function shortestFunnel(faces: Face[], source: number, target: number, start: Point, end: Point): Point[] | null {
  const frontier: {face: number; apex: Point; cost: number; bound: number; path: Point[]}[] = [];
  const costs = new Map<Point, Map<number, number>>();
  function enqueue(face: number, apex: Point, cost: number, path: Point[]) {
    let sectors = costs.get(apex);
    if (!sectors) costs.set(apex, sectors = new Map());
    if (cost >= (sectors.get(face) ?? Infinity)) return;
    sectors.set(face, cost);
    frontier.push({face, apex, cost, bound: cost + distance(apex, end), path});
  }
  enqueue(source, start, 0, [start]);
  while (frontier.length) {
    let first = 0;
    for (let i = 1; i < frontier.length; i++) if (frontier[i].bound < frontier[first].bound) first = i;
    const [{face: home, apex, cost, path}] = frontier.splice(first, 1);
    if (cost > costs.get(apex)!.get(home)!) continue;
    const stack = [{face: home, portals: [] as Side[]}];
    while (stack.length) {
      const {face, portals} = stack.pop()!;
      const bend = firstBend(portals, apex, face === target ? end : undefined);
      if (face === target && (!bend || bend[1] === portals.length)) return waypoints([...path, end]);
      if (bend) {
        const [corner, i] = bend;
        enqueue(portals[i].twin!.face, corner, cost + distance(apex, corner), [...path, corner]);
        continue;
      }
      for (const side of faces[face]) {
        if (!side.twin) continue;
        const next = side.twin.face;
        if (next === home || portals.some(p => p.twin!.face === next)) continue;
        if (!portals.length && (apex === side.origin || apex === side.twin.origin)) {
          enqueue(next, apex, cost, path);
        } else {
          stack.push({face: next, portals: [...portals, side]});
        }
      }
    }
  }
  return null;
}

function length(path: Point[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += distance(path[i - 1], path[i]);
  return sum;
}

export function evaluate(floor: Floor, doors: Opening[], samples: Point[]): {
  score: number; traffic: number; paths: Point[][];
} {
  const unreachable = {score: Infinity, traffic: 0, paths: []};
  if (!floor.entrance || !floor.triangles.length || samples.length < 2) return unreachable;
  const {faces, sides} = mesh(floor);
  const destinations: Point[] = [];
  for (const door of doors) {
    const {edge} = door;
    const cut = placement(door);
    if (!edge.twin || !cut || !(door.width > 0)) return unreachable;
    // Far jamb first: the original side still contains the near jamb.
    split(faces, sides[edge.id], sides[edge.twin.id], cut.far, false);
    split(faces, sides[edge.id], sides[edge.twin.id], cut.near, true);
    destinations.push(cut.center);
  }

  const {inside, locate} = locator(faces);
  const entry = placement(floor.entrance);
  if (!entry) return unreachable;
  const offset: Point = [entry.center[0], entry.center[1] - 0.01];
  const entrance = inside(sides[floor.entrance.edge.id].face, offset) ? offset : entry.center;
  const corridor = tree(faces);
  const cache = new Map<number, Side[]>();
  function route(start: Point, end: Point, a: number, b: number) {
    if (a < 0 || b < 0) return null;
    if (a === b) return start === end ? [start] : [start, end];
    if (!corridor) return shortestFunnel(faces, a, b, start, end);
    const key = a * faces.length + b;
    let portals = cache.get(key);
    if (!portals) {
      const found = corridor(a, b);
      if (!found) return null;
      cache.set(key, found);
      portals = found;
    }
    return funnel(portals, start, end);
  }

  const paths: Point[][] = [];
  let traffic = 0, access = 0, previous = locate(samples[0]);
  for (let i = 1; i < samples.length; i++) {
    const current = locate(samples[i]);
    const path = route(samples[i - 1], samples[i], previous, current);
    if (!path) return unreachable;
    paths.push(path);
    traffic += length(path);
    previous = current;
  }
  const origin = locate(entrance);
  for (const end of destinations) {
    const path = route(entrance, end, origin, locate(end));
    if (!path) return unreachable;
    access += length(path) / destinations.length;
  }
  return {score: traffic / (samples.length / 2) + 2 * access, traffic, paths};
}
