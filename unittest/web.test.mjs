import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {examples} from '../studio/examples.js';
import {blank, maple} from '../studio/house.js';
import {readSearch} from '../studio/search.js';
import {createTriangulator} from '../web/cdt.ts';
import {study} from '../web/engine.ts';
import {buildFloor} from '../web/floor.ts';
import {evaluate} from '../web/routing.ts';

const cdt = new WebAssembly.Module(readFileSync(new URL('../web/public/cdt.wasm', import.meta.url)));
const triangulate = createTriangulator(cdt);
const run = (action, data) => [...study({action, data}, triangulate)];
const prepare = (plan, connect = false) => run('prepare', {plan, connect})[0];

test('the full gallery loads and optimizes locally, preserving the original floor plan', () => {
  for (const {id, name} of examples) {
    const settings = {seed:7, iterations:12, samples:30};
    const [view] = id === 'house' ? run('prepare', {plan:maple(), settings}) :
      run('example', {index:id, name, settings});
    assert.equal(view.plan.name, name);
    assert.equal(view.message, '');
    const original = structuredClone(view.plan);
    const [{before}, ...steps] = run('optimize', {plan:view.plan, settings});
    const {result} = steps.pop();
    assert.deepEqual(view.plan, original);
    assert.deepEqual(before.plan.entrance, result.plan.entrance);
    assert.equal(steps.length, settings.iterations);
    let best = before.metrics.score;
    for (const [i, frame] of steps.entries()) {
      assert.equal(frame.step, i + 1);
      assert.equal(frame.positions.length, original.doors.length);
      assert.equal(frame.routes.length, 10);
      if (frame.accepted) best = Math.min(best, frame.trial);
      assert.equal(frame.score, best);
    }
    assert.equal(result.metrics.score, best);
    assert.equal(result.traffic.length, settings.samples - 1);
    assert.deepEqual(before.traffic.map(path => path[0]), result.traffic.map(path => path[0]));
  }
});

test('walk scores follow the shorter funnel, even for trips in the same triangle pair', () => {
  const [view] = run('example',{index:0});
  const floor = buildFloor(view.plan,false,triangulate);
  // The nested room is [0.35, 0.65]². Walk straight, then around each side.
  const samples = [[.05,.3],[.95,.3],[.95,.4],[.05,.4],[.05,.6],[.95,.6]];
  const {paths,traffic,score} = evaluate(floor,floor.doors,samples);
  const coords = path => path.map(p => p.map(n => +n.toFixed(8)));
  assert.deepEqual(coords(paths[0]), samples.slice(0,2));
  assert.deepEqual(coords(paths[2]), [samples[2],[.65,.35],[.35,.35],samples[3]]);
  assert.deepEqual(coords(paths[4]), [samples[4],[.35,.65],[.65,.65],samples[5]]);
  const walk = .9 + .1 + .2 + 2 * (.3 + 2 * Math.hypot(.3,.05));
  assert.ok(Math.abs(traffic - walk) < 1e-10);
  // Entry access bends at the upper left corner before reaching the door.
  const access = Math.hypot(.35,.16) + .15;
  assert.ok(Math.abs(score - (walk/3 + 2*access)) < 1e-10);
});

test('wall edits split intersections, merge overlaps, reconnect and route cycles', () => {
  const plan = blank('Partitions', 8, 5);
  assert.match(prepare(plan).message, /Divide/);
  plan.walls.push([[4,0],[4,5]], [[0,2],[8,2]], [[1,2],[6,2]]);
  const connected = prepare(plan,true);
  assert.equal(connected.walls.length,12);
  assert.equal(connected.rooms.length,4);
  assert.equal(connected.plan.doors.length,3);
  assert.deepEqual(prepare(connected.plan),connected);
  plan.doors = [[4,1],[4,3],[1,2],[6,2]].map(at => ({at}));
  const cycle = prepare(plan);
  assert.ok(Number.isFinite(cycle.metrics.score));
  assert.equal(cycle.traffic.length,99);
  plan.walls.splice(5);
  const repaired = prepare(plan,true);
  assert.equal(repaired.plan.doors.length,1);
  assert.equal(repaired.rooms.length,2);
});

test('OBJ import supports XZ, XY and relative indices, with JSON round trips', () => {
  const text = 'v 0 0 0\nv 8 0 0\nv 8 0 5\nv 0 0 5\nl 1 2 3 4 1\nv 3 0 0\nv 3 0 5\nl -2/1 -1/2';
  const [view] = run('import',{text,name:'Loft'});
  assert.deepEqual(run('import',{text:text.replaceAll(' 0 5',' 5 0'),name:'Loft'})[0],view);
  assert.equal(view.rooms.length,2);
  assert.deepEqual(prepare(JSON.parse(JSON.stringify(view.plan))),view);
  assert.throws(() => run('import',{text:text+'\nl 0 1',name:'Loft'}), /index/);
});

test('metric OBJ wall graphs and their portable Studio plans agree', () => {
  const base = new URL('../assets/metric/',import.meta.url);
  const files = readdirSync(base).filter(f => f.endsWith('.obj'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const text = readFileSync(new URL(file,base),'utf8');
    const plan = JSON.parse(readFileSync(new URL(file.replace(/\.obj$/,'.json'),base),'utf8'));
    const settings = {samples:40,seed:13};
    const [raw] = run('import',{name:plan.name,text,settings});
    const [view] = run('prepare',{plan,settings});
    assert.equal(raw.message,'',file);
    assert.equal(view.message,'',file);
    assert.deepEqual(raw.plan.walls,view.plan.walls,file);
    assert.equal(view.rooms.length,plan.labels.length,file);
    assert.equal(view.plan.doors.length,plan.doors.length,file);
    assert.equal(view.traffic.length,settings.samples-1,file);
  }
});

test('invalid plans and settings are rejected without poisoning future edits', () => {
  const plan = maple();
  assert.throws(() => prepare({walls:blank('Box',8,5).walls.slice(1)}), /boundary/);
  assert.throws(() => prepare({...plan, doors:[plan.doors[0],plan.doors[0]]}), /one door/);
  assert.throws(() => prepare({...plan, entrance:[3,3]}), /exterior/);
  assert.throws(() => run('example',{index:'../configs.toml'}), /gallery/);
  for (const settings of [{iterations:0},{seed:1.1},{samples:1001},{sigma:NaN},{unknown:true},
                          {method:'unknown'},{learning_rate:0},{difference_step:NaN}]) {
    assert.throws(() => run('prepare',{plan, settings}));
  }
  assert.ok(prepare(plan).metrics.score > 0);
});

test('gradient methods keep the same trips, show updates rather than probes, and restore the best', () => {
  const [view] = run('example',{index:'twin-studios'});
  for (const method of ['gd','adam']) {
    const settings = {method, iterations:12, learning_rate:0.025, decay:0.98};
    const [{before}, ...frames] = run('optimize',{plan:view.plan,settings});
    const {result} = frames.pop();
    assert.deepEqual(before,view);
    assert.equal(frames.length,settings.iterations);
    for (const [i,frame] of frames.entries()) {
      assert.equal(frame.learning_rate,settings.learning_rate * settings.decay ** i);
      assert.equal(frame.temperature,undefined);
      assert.equal(frame.positions[0][0],5);
      const plan = {...view.plan, doors:[{...view.plan.doors[0],at:frame.positions[0]}]};
      assert.ok(Math.abs(prepare(plan).metrics.score - frame.trial) < 1e-8);
    }
    assert.ok(result.metrics.score < before.metrics.score);
    assert.equal(result.metrics.score,Math.min(...frames.map(frame => frame.trial)));
    assert.deepEqual(result.plan.entrance,view.plan.entrance);
  }
});

test('the browser optimizer feeds the existing streamed playback and replay format', async () => {
  const settings = {iterations:20, samples:30, seed:2, cooling:0.98, decay:0.95};
  const plan = maple();
  const records = run('optimize',{plan,settings});
  assert.deepEqual(run('optimize',{plan,settings}),records);
  const stream = new Response(records.map(r => JSON.stringify(r)+'\n').join('')).body;
  const seen = [];
  const {before,after,frames} = await readSearch(stream,settings,frame => seen.push(frame));
  assert.equal(seen.length,settings.iterations+1);
  assert.ok(seen.some(frame => frame.accepted === false));
  assert.ok(frames.at(-1).restored);
  assert.ok(after.metrics.score <= before.metrics.score);
  assert.equal(frames.at(-1).score,after.metrics.score);
});
