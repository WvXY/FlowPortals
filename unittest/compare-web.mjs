// Optional integration test: run with the project's Python environment active.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {examples} from '../studio/examples.js';
import {maple} from '../studio/house.js';
import {createTriangulator} from '../web/cdt.ts';
import {study} from '../web/engine.ts';

const triangulate = createTriangulator(new WebAssembly.Module(
  readFileSync(new URL('../web/public/cdt.wasm', import.meta.url))));
const reference = `
import json, sys
from e_studio import study
for job in json.load(sys.stdin):
    view = next(study('/api/' + job['action'], job['data']))
    records = study('/api/optimize', {'plan': view['plan'], 'settings': job['data'].get('settings')})
    print(json.dumps([view, *records], allow_nan=False))
`;
const jobs = examples.map(({id, name}) => id === 'house'
  ? {action:'prepare', data:{plan:maple()}}
  : {action:'example', data:{index:id, name}});
// Exercise both gradient updates on a bounded multi-door plan with non-default tuning.
for (const method of ['gd','adam']) {
  const settings = {method, samples:40, seed:7, iterations:12, learning_rate:0.018, difference_step:0.002};
  jobs.push({action:'example', data:{index:1, settings}});
}
const lines = execFileSync(process.env.PYTHON || 'python', ['-c', reference], {
  input:JSON.stringify(jobs), encoding:'utf8', maxBuffer:32 * 1024 * 1024,
}).trim().split('\n');

// Compare complete views, every trial (including rejected placements) and the
// restored result. Include the failing field, not a dump of thousands of paths.
function compare(actual, expected, field) {
  if (actual === expected) return;
  if (typeof actual === 'number' && typeof expected === 'number') {
    assert.ok(Math.abs(actual - expected) < 1e-9, `${field}: ${actual} vs ${expected}`);
  } else if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    assert.equal(Array.isArray(actual), Array.isArray(expected), field);
    assert.equal(Object.keys(actual).length, Object.keys(expected).length, field);
    for (const key of Object.keys(expected)) compare(actual[key], expected[key], `${field}.${key}`);
  } else {
    assert.fail(`${field}: ${actual} vs ${expected}`);
  }
}

assert.equal(lines.length, jobs.length);
for (const [i, job] of jobs.entries()) {
  const [view] = study(job, triangulate);
  const settings = job.data.settings;
  const records = study({action:'optimize', data:{plan:view.plan, settings}}, triangulate);
  const label = `${view.plan.name} (${settings?.method ?? 'mcmc'})`;
  compare([view, ...records], JSON.parse(lines[i]), label);
  console.log(`${label}: Python and TypeScript agree`);
}
