import {RandomState} from './random.ts';
import {evaluate} from './routing.ts';
import {position} from './types.ts';
import type {Edge, Floor, Frame, Opening, Point, Settings, Triangle, View} from './types.ts';

type NumericSetting = Exclude<keyof Settings, 'method'>;
const limits: Record<NumericSetting, [initial: number, min: number, max: number]> = {
  learning_rate: [0.02, 0.0001, 1],
  difference_step: [0.001, 0.000001, 0.1],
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
      Object.keys(input).some(key => key !== 'method' && !Object.hasOwn(limits, key))) {
    throw new Error('Invalid optimizer settings.');
  }
  const values = input as Record<string, unknown>;
  const method = Object.hasOwn(values, 'method') ? values.method : 'mcmc';
  if (method !== 'mcmc' && method !== 'gd' && method !== 'adam') {
    throw new Error('Choose mcmc, gd or adam.');
  }
  const options = {method} as Settings;
  for (const key of Object.keys(limits) as NumericSetting[]) {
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

// Differentiate in normalized distance, not wall ratios. Every probe starts
// from the same placement and trips. The browser allows one door per pair.
function gradientStep(floor: Floor, samples: Point[], options: Settings, current: Opening[],
                      score: number, step: number, rate: number, m: number[], v: number[]) {
  return current.map((door, i) => {
    const span = length(door.edge), margin = door.width / (2 * span);
    const clamp = (r: number) => Math.max(margin, Math.min(1 - margin, r));
    function probe(delta: number): [number, number] {
      const ratio = clamp(door.ratio + delta / span);
      const distance = (ratio - door.ratio) * span;
      if (Math.abs(distance) <= 1e-12) return [0, score];
      const trial = current.slice();
      trial[i] = {...door, ratio};
      const value = evaluate(floor, trial, samples).score;
      return Number.isFinite(value) ? [distance, value] : [0, score];
    }
    const [left, a] = probe(-options.difference_step);
    const [right, b] = probe(options.difference_step);
    const gradient = right > left ? (b - a) / (right - left) : 0;
    let direction = gradient;
    if (options.method === 'adam') {
      m[i] = 0.9 * m[i] + 0.1 * gradient;
      v[i] = 0.999 * v[i] + 0.001 * gradient ** 2;
      direction = (m[i] / (1 - 0.9 ** step)) / (Math.sqrt(v[i] / (1 - 0.999 ** step)) + 1e-8);
    }
    return {...door, ratio: clamp(door.ratio - rate * direction / span)};
  });
}

export function* optimize(floor: Floor, options: Settings): Generator<Frame | {result: View}> {
  if (floor.message) throw new Error(floor.message);
  const rng = new RandomState(options.seed);
  const samples = sample(floor.triangles, options.samples, rng);
  let current = floor.doors.map(door => ({...door}));
  const mcmc = options.method === 'mcmc';
  const shared = mcmc ? current.map(door => sharedEdges(floor, door)) : [];
  const m = current.map(() => 0), v = current.map(() => 0);
  let score = evaluate(floor, current, samples).score;
  if (!Number.isFinite(score)) {
    throw new Error('Check door and entrance positions before optimizing.');
  }
  let best = current, bestScore = score;
  let temperature = options.temperature;
  for (let step = 1; step <= options.iterations; step++) {
    const decay = options.decay ** (step - 1);
    const sigma = options.sigma * decay, rate = options.learning_rate * decay;
    // Proposals are fresh records: rejection leaves current and best intact.
    const candidate = mcmc
      ? current.map((door, i) => move(door, shared[i], rng.normal() * sigma))
      : gradientStep(floor, samples, options, current, score, step, rate, m, v);
    const {score: trial, paths} = evaluate(floor, candidate, samples);
    const delta = trial - score;
    const accepted = mcmc
      ? rng.random() < (delta <= 0 ? 1 : Math.exp(-delta / temperature))
      : Number.isFinite(trial) && (options.method === 'adam' || delta <= 0);
    if (accepted) {
      current = candidate;
      score = trial;
      if (score < bestScore) {
        best = current;
        bestScore = score;
      }
    }
    yield {
      step, ...(mcmc ? {temperature, sigma} : {learning_rate: rate}),
      score: bestScore, trial: Number.isFinite(trial) ? trial : null,
      accepted, positions: positions(floor, candidate), routes: screenPaths(floor, preview(paths)),
    };
    temperature *= options.cooling;
  }
  yield {result: snapshot(floor, best, samples)};
}
