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

function aStar(faces: Face[]): Corridor {
  const centers = faces.map(([a, b, c]): Point => [
    (a.origin[0] + b.origin[0] + c.origin[0]) / 3,
    (a.origin[1] + b.origin[1] + c.origin[1]) / 3,
  ]);
  const cost = new Float64Array(faces.length), priority = new Float64Array(faces.length);
  const parent: Side[] = [];
  return (start, end) => {
    cost.fill(Infinity);
    cost[start] = priority[start] = 0;
    const frontier = new Set([start]);
    while (frontier.size) {
      // Each triangle has at most three neighbors. Scan the small frontier
      // with live priorities, breaking ties by face ID like Python's heap.
      let current = -1;
      for (const f of frontier) {
        if (current < 0 || priority[f] < priority[current] ||
            (priority[f] === priority[current] && f < current)) current = f;
      }
      if (current === end) {
        const path: Side[] = [];
        while (current !== start) {
          path.push(parent[current]);
          current = parent[current].face;
        }
        return path.reverse();
      }
      frontier.delete(current);
      for (const side of faces[current]) {
        if (!side.twin) continue;
        const next = side.twin.face;
        const candidate = cost[current] + distance(centers[current], centers[next]);
        if (!(candidate < cost[next])) continue;
        cost[next] = candidate;
        priority[next] = candidate + distance(centers[next], centers[end]);
        parent[next] = side;
        frontier.add(next);
      }
    }
    return null;
  };
}

function funnel(portals: Side[], start: Point, end: Point): Point[] {
  const path = [start];
  let apex = start, left = start, right = start, li = 0, ri = 0;
  // Finish with a zero-width portal at the destination. On crossing a side,
  // commit the opposite corner and resume just after its portal.
  for (let i = 0; i <= portals.length; i++) {
    const portal = portals[i];
    const l = portal ? portal.origin : end, r = portal ? portal.twin!.origin : end;
    if (turn(apex, right, r) <= 0) {
      if (apex === right || turn(apex, left, r) > 0) {
        right = r;
        ri = i;
      } else {
        if (path.at(-1) !== left) path.push(left);
        apex = right = left;
        i = ri = li;
        continue;
      }
    }
    if (turn(apex, left, l) >= 0) {
      if (apex === left || turn(apex, right, l) < 0) {
        left = l;
        li = i;
      } else {
        if (path.at(-1) !== right) path.push(right);
        apex = left = right;
        i = li = ri;
      }
    }
  }
  if (path.at(-1) !== end) path.push(end);
  return path;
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
  const corridor = tree(faces) ?? aStar(faces);
  const cache = new Map<number, Side[]>();
  function route(start: Point, end: Point, a: number, b: number) {
    if (a < 0 || b < 0) return null;
    if (a === b) return start === end ? [start] : [start, end];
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
