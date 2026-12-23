import type { Point, Segment } from "./types.ts";

const MAX_WALLS = 128;

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function items(value: unknown, field: string, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit) {
    throw new Error(`Expected a list of up to ${limit} ${field}.`);
  }
  return value;
}

// Python counts Unicode code points, whereas JS string lengths count UTF-16 units.
function tooLong(text: string, limit: number): boolean {
  return text.length > limit && (text.length > 2 * limit || [...text].length > limit);
}

export function cleanName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || tooLong(name, 120)) {
    throw new Error("Names must contain 1–120 characters.");
  }
  return name;
}

function validCoordinate(x: unknown): x is number {
  return typeof x === "number" && Math.abs(x) <= 1e6;
}

// NumPy rounds screen values after scaling, with ties to even.
export function screenRound(x: number): number {
  const scaled = x * 1e8;
  const lower = Math.floor(scaled);
  return (scaled - lower === 0.5 && lower % 2 === 0 ? lower : Math.round(scaled)) / 1e8;
}

function coordinate(x: unknown): number {
  if (!validCoordinate(x)) {
    throw new Error("Coordinate must be a number from -1000000.0 to 1000000.0.");
  }
  // Python round(x, 8) rounds the actual double, not its scaled approximation.
  // Exact decimal ties can only occur at odd multiples of 2^-9.
  return Number.isInteger(x * 512) ? screenRound(x) : Number(x.toFixed(8));
}

export function point(value: unknown): Point {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error("Use two coordinates [x, y] for each point.");
  }
  return [coordinate(value[0]), coordinate(value[1])];
}

export function cross(a: Point, b: Point, p: Point): number {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function compare(a: Point, b: Point): number {
  return a[0] - b[0] || a[1] - b[1];
}

interface Line { a: Point; b: Point; cuts: Set<Point> }

function cutAt({ a, b, cuts }: Line, p: Point): void {
  if (compare(a, p) < 0 && compare(p, b) < 0 && Math.abs(cross(a, b, p)) <= 1e-7 * distance(a, b)) {
    cuts.add(p);
  }
}

/** Split intersections and overlaps, then remove obsolete straight-through joints. */
export function wallGraph(raw: unknown) {
  const points = new Map<string, Point>();
  function intern(p: Point): Point {
    const key = p.join(",");
    const existing = points.get(key);
    if (existing) return existing;
    points.set(key, p);
    return p;
  }

  const unique = new Map<string, Line>();
  for (const wall of items(raw, "walls", MAX_WALLS)) {
    if (!Array.isArray(wall) || wall.length !== 2) {
      throw new Error("Each wall needs a start and an end point.");
    }
    const [a, b] = [intern(point(wall[0])), intern(point(wall[1]))].sort(compare);
    if (distance(a, b) < 1e-4) throw new Error("Remove zero-length walls.");
    unique.set(`${a}:${b}`, { a, b, cuts: new Set([a, b]) });
  }

  const lines = [...unique.values()];
  for (const [i, first] of lines.entries()) {
    const { a, b } = first;
    for (let j = i + 1; j < lines.length; j++) {
      const second = lines[j];
      const { a: c, b: d } = second;
      cutAt(first, c);
      cutAt(first, d);
      cutAt(second, a);
      cutAt(second, b);
      const s = cross(c, d, a), t = cross(c, d, b);
      if (s * t >= 0 || cross(a, b, c) * cross(a, b, d) >= 0) continue;
      if ([...first.cuts].some(p => second.cuts.has(p))) continue;
      const ratio = s / (s - t);
      const joint = intern([
        coordinate(a[0] + ratio * (b[0] - a[0])),
        coordinate(a[1] + ratio * (b[1] - a[1])),
      ]);
      first.cuts.add(joint);
      second.cuts.add(joint);
    }
  }

  const graph = new Map<Point, Set<Point>>();
  function link(a: Point, b: Point) {
    if (!graph.has(a)) graph.set(a, new Set());
    graph.get(a)!.add(b);
  }
  for (const { cuts } of lines) {
    const chain = [...cuts].sort(compare);
    for (let i = 1; i < chain.length; i++) {
      link(chain[i - 1], chain[i]);
      link(chain[i], chain[i - 1]);
    }
  }
  for (const [p, neighbors] of graph) {
    if (neighbors.size !== 2) continue;
    const [a, b] = neighbors;
    if (Math.abs(cross(a, b, p)) > 1e-7 * distance(a, b)) continue;
    graph.get(a)!.delete(p);
    graph.get(b)!.delete(p);
    link(a, b);
    link(b, a);
    graph.delete(p);
  }

  const vertices = [...graph.keys()].sort(compare);
  const ids = new Map(vertices.map((p, i) => [p, i]));
  const constraints: [number, number][] = [];
  for (const [i, a] of vertices.entries()) {
    for (const b of [...graph.get(a)!].sort(compare)) {
      const j = ids.get(b)!;
      if (i < j) constraints.push([i, j]);
    }
  }
  if (constraints.length < 3 || constraints.length > MAX_WALLS) {
    throw new Error(`Use a closed plan with 3–${MAX_WALLS} wall segments.`);
  }
  for (const [i, a] of vertices.entries()) {
    for (let j = i + 1; j < vertices.length; j++) {
      if (distance(a, vertices[j]) < 1e-4) throw new Error("Two wall joints are too close together.");
    }
  }
  return { vertices, constraints };
}

/** Read only in-memory Wavefront vertices and polylines, never referenced files. */
export function importObj(text: unknown, name: unknown): { name: string; walls: Segment[] } {
  if (typeof text !== "string" || tooLong(text, 262144)) {
    throw new Error("Supply OBJ text up to 256 KiB.");
  }
  const vertices: number[][] = [];
  const edges: [number, number][] = [];
  const lines = text.split(/\r\n|[\n\r\v\f\x1c-\x1e\u0085\u2028\u2029]/);
  for (const [i, line] of lines.entries()) {
    const [kind, ...args] = line.split("#", 1)[0].trim().split(/\s+/);
    if (kind === "v") {
      if (args.length < 3 || vertices.length >= 512) {
        throw new Error("Use up to 512 OBJ vertices with XYZ coordinates.");
      }
      vertices.push(args.slice(0, 3).map(field => {
        const token = field.replace(/(?<=\d)_(?=\d)/g, "");
        const x = Number(token);
        if (!/^[+\-.\deE]+$/.test(token) || !validCoordinate(x)) {
          throw new Error(`Invalid OBJ vertex on line ${i + 1}.`);
        }
        return x;
      }));
    } else if (kind === "l") {
      if (args.length < 2 || edges.length + args.length - 1 > MAX_WALLS) {
        throw new Error(`Use OBJ lines with up to ${MAX_WALLS} walls in total.`);
      }
      const ids = args.map(field => {
        const token = field.split("/", 1)[0].replace(/(?<=\d)_(?=\d)/g, "");
        const index = Number(token);
        if (!/^[+-]?\d+$/.test(token) || !index || Math.abs(index) > vertices.length) {
          throw new Error(`Invalid OBJ index on line ${i + 1}.`);
        }
        return index > 0 ? index - 1 : vertices.length + index;
      });
      for (let k = 1; k < ids.length; k++) edges.push([ids[k - 1], ids[k]]);
    }
  }
  if (edges.length < 3) throw new Error("Include vertices (v) and lines (l) forming a closed boundary.");
  const [dx, dy, dz] = [0, 1, 2].map(axis => {
    const coords = vertices.map(v => v[axis]);
    return Math.max(...coords) - Math.min(...coords);
  });
  if (Math.min(dy, dz) > 1e-7) throw new Error("OBJ walls must be flat in the XZ or XY plane.");
  const points: Point[] = vertices.map(([x, y, z]) => [x, dz > dy ? z : y]);
  if (!dx || !Math.max(dy, dz) || edges.some(([a, b]) => compare(points[a], points[b]) === 0)) {
    throw new Error("Draw a closed plan with no zero-length walls.");
  }
  return { name: cleanName(name), walls: edges.map(([a, b]) => [points[a], points[b]]) };
}
