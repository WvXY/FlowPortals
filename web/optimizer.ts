import {RandomState} from './random.ts';
import {evaluate} from './routing.ts';
import {position} from './types.ts';
import type {Edge, Floor, Frame, Opening, Point, Settings, Triangle, View} from './types.ts';

const limits: Record<keyof Settings, [initial: number, min: number, max: number]> = {
  iterations: [200, 1, 1000],
  samples: [100, 2, 1000],
  seed: [0, 0, 99999],
  sigma: [0.05, 0.001, 0.2],
  decay: [0.99, 0.9, 1],
  temperature: [0.01, 0.0001, 1],
  cooling: [0.99, 0.9, 1],
};

export function settings(raw: unknown): Settings {
  const input = raw ?? {};
  if (typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
      Object.keys(input).some(key => !Object.hasOwn(limits, key))) {
    throw new Error('Invalid optimizer settings.');
  }
  const values = input as Record<string, unknown>;
  const options = {} as Settings;
  for (const key of Object.keys(limits) as (keyof Settings)[]) {
    const [initial, min, max] = limits[key];
    const value = Object.hasOwn(values, key) ? values[key] : initial;
    if (typeof value !== 'number' || !(min <= value && value <= max)) {
      throw new Error(`${key} must be a number from ${min} to ${max}.`);
    }
    if (Number.isInteger(initial) && !Number.isInteger(value)) {
      throw new Error(`${key} must be a whole number.`);
    }
    options[key] = value;
  }
  return options;
}

function sample(triangles: Triangle[], count: number, rng: RandomState): Point[] {
  const areas = triangles.map(([a, b, c]) =>
    ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2);
  const total = areas.reduce((sum, area) => sum + area, 0);
  let cumulative = 0;
  const weights = areas.map(area => cumulative += area / total);
  const cdf = weights.map(weight => weight / cumulative);

  // RandomState.choice draws all faces before any barycentric coordinates.
  // Always use the original CDT so placements have identical sample trips.
  const chosen = Array.from({length: count}, () => {
    const draw = rng.random();
    return triangles[cdf.findIndex(limit => draw < limit)];
  });
  return chosen.map(([a, b, c]) => {
    let u = rng.random(), v = rng.random();
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    return [
      a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]),
      a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]),
    ];
  });
}

function preview(paths: Point[][]): Point[][] {
  if (paths.length <= 10) return paths.slice();
  return Array.from({length: 10}, (_, i) => paths[Math.floor(i * (paths.length - 1) / 9)]);
}

function positions(floor: Floor, doors: Opening[]): Point[] {
  return doors.map(door => floor.screen(position(door)));
}

function screenPaths(floor: Floor, paths: Point[][]): Point[][] {
  return paths.map(path => path.map(point => floor.screen(point)));
}

function snapshot(floor: Floor, doors: Opening[], samples: Point[]): View {
  const {plan, walls, rooms, message, scale} = floor;
  const at = positions(floor, doors);
  const view: View = {
    plan: {...plan, doors: plan.doors.map((door, i) => ({...door, at: at[i]}))},
    walls, rooms, message, metrics: null, traffic: [], routes: [],
  };
  if (message) return view;

  const {score, traffic, paths} = evaluate(floor, doors, samples);
  if (!Number.isFinite(score)) {
    throw new Error('Unable to route all trips. Check door and entrance positions.');
  }
  view.metrics = {
    score,
    walk: scale * traffic / paths.length,
    // Undo the historical flow weighting to recover mean entrance access.
    access: scale * (score / 2 - traffic / samples.length),
  };
  view.traffic = screenPaths(floor, paths);
  view.routes = preview(view.traffic);
  return view;
}

export function prepare(floor: Floor, options: Settings): View {
  const samples = floor.message ? [] :
    sample(floor.triangles, options.samples, new RandomState(options.seed));
  return snapshot(floor, floor.doors.map(door => ({...door})), samples);
}

function length({a, b}: Edge): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return Math.sqrt(dx * dx + dy * dy);
}

function sharedEdges(floor: Floor, {edge, width}: Opening): Edge[] {
  const left = edge.room, right = edge.twin!.room;
  const shared: Edge[] = [];
  for (const wall of floor.edges) {
    const side = wall.room === left ? wall : wall.twin;
    if (side?.room === left && side.twin?.room === right && length(side) > width) {
      shared.push(side);
    }
  }
  // Sort the original left room's sides, then interleave their twins.
  return shared.sort((a, b) => a.id - b.id).flatMap(side => [side, side.twin!]);
}

function move({edge, ratio, width}: Opening, shared: Edge[], delta: number): Opening {
  const span = length(edge);
  const margin = width / (2 * span);
  ratio += delta / span;
  if (margin <= ratio && ratio <= 1 - margin) return {edge, ratio, width};

  // Cross the junction without carrying overshoot. At a dead end turn back
  // along the same wall, retaining this reversed orientation for later steps.
  const forward = ratio > 1 - margin;
  const next = shared.find(side => side !== edge && side !== edge.twin &&
    (forward ? side.a === edge.b : side.b === edge.a)) ?? edge.twin!;
  const limit = width / (2 * length(next));
  return {edge: next, ratio: forward ? limit : 1 - limit, width};
}

export function* optimize(floor: Floor, options: Settings): Generator<Frame | {result: View}> {
  if (floor.message) throw new Error(floor.message);
  const rng = new RandomState(options.seed);
  const samples = sample(floor.triangles, options.samples, rng);
  let current = floor.doors.map(door => ({...door}));
  const shared = current.map(door => sharedEdges(floor, door));
  let score = evaluate(floor, current, samples).score;
  if (!Number.isFinite(score)) {
    throw new Error('Check door and entrance positions before optimizing.');
  }
  let best = current, bestScore = score;
  let temperature = options.temperature;
  for (let step = 1; step <= options.iterations; step++) {
    const sigma = options.sigma * options.decay ** (step - 1);
    // Proposals are fresh records: rejection leaves current and best intact.
    const candidate = current.map((door, i) => move(door, shared[i], rng.normal() * sigma));
    const {score: trial, paths} = evaluate(floor, candidate, samples);
    const delta = trial - score;
    const probability = delta <= 0 ? 1 : Math.exp(-delta / temperature);
    const accepted = rng.random() < probability; // Draw even for improvements.
    if (accepted) {
      current = candidate;
      score = trial;
      if (score < bestScore) {
        best = current;
        bestScore = score;
      }
    }
    yield {
      step, temperature, sigma, score: bestScore, trial: Number.isFinite(trial) ? trial : null,
      accepted, positions: positions(floor, candidate), routes: screenPaths(floor, preview(paths)),
    };
    temperature *= options.cooling;
  }
  yield {result: snapshot(floor, best, samples)};
}
