import type {Frame, Triangulate, View} from './types.ts';
import {buildFloor, importObj} from './floor.ts';
import {optimize, prepare, settings} from './optimizer.ts';
import benchmarks from './benchmark-plans.json' with {type: 'json'};
import courtyard from '../examples/courtyard-office.json' with {type: 'json'};
import clinic from '../examples/harbor-clinic.json' with {type: 'json'};
import library from '../examples/prism-library.json' with {type: 'json'};
import gallery from '../examples/switchback-gallery.json' with {type: 'json'};
import studios from '../examples/twin-studios.json' with {type: 'json'};

// Only the three OBJ-derived cases need projection by the Python reference.
// Always take editable examples from the same JSON files as local Studio.
const templates = new Map<string | number, {name: string}>([
  ['courtyard-office', courtyard], ['harbor-clinic', clinic],
  ['prism-library', library], ['switchback-gallery', gallery], ['twin-studios', studios],
  [0, benchmarks[0]], [1, benchmarks[1]], [2, benchmarks[2]],
]);

export interface Job {
  action: 'prepare' | 'example' | 'import' | 'optimize' | 'maze';
  data: {
    plan?: unknown;
    connect?: boolean;
    settings?: unknown;
    index?: string | number;
    text?: string;
    name?: string;
  };
}

export type Record = View | {before: View} | Frame | {result: View};

// Keep the same record boundaries as e_studio.study: a single view for an
// edit, or a baseline, one frame per proposal, then the restored best view.
export function* study({action, data}: Job, triangulate: Triangulate): Generator<Record> {
  const options = settings(data.settings);
  let plan = data.plan;
  if (action === 'import') {
    plan = importObj(data.text, data.name);
  } else if (action === 'example') {
    const template = data.index === undefined ? undefined : templates.get(data.index);
    if (!template) throw new Error('Choose a plan from the examples gallery.');
    plan = {...template, name: data.name ?? template.name};
  } else if (action === 'maze') {
    // The game cuts its own portals, including repeated pairs, without
    // sending them through the one-door-per-pair scoring implementation.
    const {plan: canonical, rooms, walls, message} = buildFloor(plan, false, triangulate, true);
    yield {plan:canonical, rooms, walls, message, metrics:null, routes:[], traffic:[]};
    return;
  } else if (action !== 'prepare' && action !== 'optimize') {
    throw new Error('Unknown editor action.');
  }
  const floor = buildFloor(plan, action === 'import' || data.connect === true, triangulate);
  const before = prepare(floor, options);
  if (action !== 'optimize') {
    yield before;
    return;
  }
  if (before.message) throw new Error(before.message);
  yield {before};
  yield* optimize(floor, options);
}
