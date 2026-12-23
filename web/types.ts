// Public Studio data is in metres, Y down. Internal mesh geometry is normalized, Y up.
export type Point = [number, number];
export type Segment = [Point, Point];
export type Triangle = [Point, Point, Point];
export type Triangulate = (points: Point[], constraints: [number, number][]) => [number, number, number][];
export interface Settings {
  method: 'mcmc' | 'gd' | 'adam';
  learning_rate: number;
  difference_step: number;
  iterations: number;
  samples: number;
  seed: number;
  sigma: number;
  decay: number;
  temperature: number;
  cooling: number;
}
export interface Plan {
  name: string;
  walls: Segment[];
  doors: {at: Point; width: number; hinge: number; swing: number}[];
  entrance: Point | null;
  labels: {at: Point; name: string}[];
  furnished: boolean;
}
export interface Room {id: number; name: string; at: Point; area: number; triangles: Triangle[]}
export interface Wall {a: Point; b: Point; rooms: number[]; inward?: Point}
export interface View {
  plan: Plan;
  walls: Wall[];
  rooms: Room[];
  message: string;
  metrics: {score: number; walk: number; access: number} | null;
  traffic: Point[][];
  routes: Point[][];
}
export interface Frame {
  step: number;
  temperature?: number;
  sigma?: number;
  learning_rate?: number;
  score: number;
  trial: number | null;
  accepted: boolean;
  positions: Point[];
  routes: Point[][];
}
// The same vertex object is shared across triangles and wall edges.
export interface Edge {a: Point; b: Point; id: number; room: number; twin: Edge | null}
export interface Opening {edge: Edge; ratio: number; width: number}
export interface Floor {
  plan: Plan;
  rooms: Room[];
  walls: Wall[];
  message: string;
  scale: number;
  screen(p: Point): Point;
  triangles: Triangle[]; // CDT order; side i of face j has edge id 3*j + i.
  edges: Edge[]; // One representative per wall in plan order, linked to its twin.
  doors: Opening[]; // Same order as plan.doors; widths are normalized.
  entrance: Opening | null;
}
export function position({edge: {a, b}, ratio}: Opening): Point {
  return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
}
