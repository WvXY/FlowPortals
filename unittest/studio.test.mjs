// Tests for the browser-independent drawing and geometry helpers. Run with node --test.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {examples, suggestedView} from '../studio/examples.js';
import {blank} from '../studio/house.js';
import {clearEntry, doorTransform, drawing, obj, openingAt, partition, projection, roomAt} from '../studio/plan.js';
import {Playhead} from '../studio/playback.js';
import {csv, readSearch, results, tripHistogram} from '../studio/search.js';
import {compact, fromSlider, toSlider, lastTrial, setupTuning} from '../studio/tuning.js';

const plan = blank('West & East', 10, 6);
const view = {
  plan,
  rooms:[{id:0, name:'A < B', area:60, at:[5,3], triangles:[
    [[0,0],[0,6],[10,6]], [[0,0],[10,0],[10,6]],
  ]}],
  walls:plan.walls.map(([a,b],i) => ({a,b,rooms:[0],inward:[[0,1],[-1,0],[0,-1],[1,0]][i]})),
};

test('gallery contains five standalone templates, the furnished home and three benchmark cases', () => {
  assert.equal(new Set(examples.map(item => item.id)).size,9);
  for (const {id,name,mode} of examples) {
    const layers = suggestedView(mode);
    assert.ok(['none','detour','gradient','heat'].includes(layers.map));
    assert.equal(layers.routes,mode==='routes');
    assert.equal(layers.mesh,mode==='mesh');
    if (typeof id==='number' || id==='house') continue;
    const path = new URL(`../examples/${id}.json`,import.meta.url);
    const template = JSON.parse(readFileSync(path,'utf8'));
    assert.equal(template.name,name);
    assert.ok(template.doors.length>0);
  }
});

test('thumbnail shows the entire plan without editing labels or dimensions', () => {
  const options = {zoom:1,pan:[0,0],thumbnail:true};
  const {fit,w,h} = projection(view,480,248,options);
  assert.ok(fit*w < 480 && fit*h < 248 && fit*h > 150);
  const thumbnail = drawing(view,480,248,options);
  assert.doesNotMatch(thumbnail,/>Entry<|NaN|undefined|m²/);
  assert.match(thumbnail,/data-door="entry"/);
});

test('wall tool clips dividers to the room and snaps in tenths of a meter', () => {
  assert.deepEqual(partition(view,[4.12,2],true), [[4.1,0],[4.1,6]]);
  assert.deepEqual(partition(view,[5,2.22],false), [[0,2.2],[10,2.2]]);
  assert.equal(partition(view,[4,-1],true), undefined);
  assert.equal(roomAt(view,[2,4]).name, 'A < B');
  const split = {...view, walls:[...view.walls,{a:[3,0],b:[3,6],rooms:[0,1]}]};
  assert.deepEqual(partition(split,[5,3],false), [[3,3],[10,3]]);
  assert.deepEqual(openingAt(split,[3,.1],false,1).at, [3,.5]);
  assert.deepEqual(openingAt(split,[3,.1],true).at, [3,0]);
  split.walls.push({a:[8,0],b:[8,6],rooms:[1,2]});
  // Dragging a door near a different room pair must not change connectivity.
  assert.deepEqual(openingAt(split,[8,4],false,1,[3,1]).at, [3,4]);
});

test('wide spans render as sliding doors or passages without a giant swing arc', () => {
  const wall = {a:[5,0],b:[5,6],rooms:[0,1]};
  for (const [width,kind] of [[.9,'swing'],[1.2,'swing'],[1.3,'sliding'],[1.8,'sliding'],[2.8,'passage']]) {
    const door = {at:[5,3],width,hinge:1,swing:-1};
    const split = {...view,walls:[...view.walls,wall],plan:{...plan,doors:[door]}};
    for (const thumbnail of [false,true]) {
      const svg = drawing(split,800,600,{zoom:1,pan:[0,0],thumbnail,selection:{door:0}});
      const interior = svg.split('data-door="0"')[1].split('data-door="entry"')[0];
      assert.ok(interior.includes(`data-opening="${kind}"`));
      assert.equal(interior.includes(` A${width} ${width} `),kind==='swing');
      assert.ok(interior.includes(`width="${width}"`)); // Full-width drag target.
      assert.match(svg,/data-door="entry"[^>]*><g [^>]*data-opening="swing"/);
      assert.doesNotMatch(svg,/NaN|undefined/);
    }
    assert.deepEqual(door,{at:[5,3],width,hinge:1,swing:-1});
  }
});

test('a partition through the entrance moves it clear of the new corner', () => {
  const copy = structuredClone(plan);
  clearEntry(copy, [[5,0],[5,6]]);
  assert.equal(copy.entrance[1],6);
  assert.ok(Math.abs(copy.entrance[0]-5) >= .5);
});

test('export escapes user labels and preserves dimensions and wall connectivity', () => {
  const svg = drawing(view,1200,800,{labels:true,zoom:1,pan:[0,0],dimensions:true});
  assert.match(svg,/West &#38; East/);
  assert.match(svg,/A &#60; B/);
  assert.match(svg,/10.00 m/);
  assert.doesNotMatch(svg,/NaN|undefined/);
  assert.equal(obj(plan), 'v 0 0 0\nv 10 0 0\nv 10 0 6\nv 0 0 6\nl 1 2\nl 2 3\nl 3 4\nl 4 1\n');
});


test('playhead respects the streamed buffer, speed, pause and best-frame hold', () => {
  const clock = new Playhead(10);
  clock.advance(clock.interval*8,1,2);
  assert.equal(clock.index,2);
  clock.seek(6,4);
  assert.equal(clock.index,4);
  clock.advance(clock.interval*5,2,10);
  assert.equal(clock.index,4);
  clock.paused = false;
  clock.advance(clock.interval,2,10);
  assert.equal(clock.index,6);
  clock.advance(clock.interval*6,1,10);
  assert.equal(clock.restored,false);
  assert.equal(clock.advance(clock.interval,1,11),false);
  assert.equal(clock.restored,true);
  assert.equal(clock.advance(1200,1,11),true);
});

test('live follows computed positions, including pause and the restored best', () => {
  const clock = new Playhead(200);
  clock.advance(16,'live',43);
  assert.equal(clock.index,43);
  clock.seek(4,43);
  clock.advance(16,'live',167);
  assert.equal(clock.index,4);
  clock.paused = false;
  clock.advance(16,'live',201);
  assert.equal(clock.restored,true);
  assert.equal(clock.advance(300,'live',201),true);
});

test('camera-only updates match full render transforms without changing the map scale', () => {
  const options = {zoom:2.5,pan:[-30,51],dimensions:true,mapped:true};
  const moved = projection(view,550,650,options);
  const original = projection(view,550,650,{...options,zoom:1,pan:[0,0]});
  const svg = drawing(view,550,650,options);
  assert.ok(svg.includes(`transform="${moved.transform}"`));
  assert.equal(moved.unit,original.unit);
  assert.notEqual(moved.transform,original.transform);
});

test('stream and replay keep rejected trials separate from the restored best', async () => {
  const snapshot = (x,score) => ({metrics:{score},routes:[],plan:{doors:[{at:[x,1]}]}});
  const records = [
    {before:snapshot(0,2)},
    {step:1,positions:[[1,1]],trial:1.8,accepted:true,score:1.8,routes:[]},
    {step:2,positions:[[2,1]],trial:2.2,accepted:false,score:1.8,routes:[]},
    {result:snapshot(1,1.8)},
  ];
  const encoded = new TextEncoder().encode(records.map(r => JSON.stringify(r)).join('\n')+'\n');
  const stream = new ReadableStream({start(controller) {
    controller.enqueue(encoded.slice(0,53));
    controller.enqueue(encoded.slice(53));
    controller.close();
  }});
  const seen = [];
  const {frames,scores} = await readSearch(stream,{iterations:2},f => seen.push(f));
  assert.deepEqual(scores,[2,1.8,1.8]);
  assert.deepEqual(seen,frames.slice(0,3));
  assert.equal(frames[2].accepted,false);
  assert.deepEqual(frames.map(f => f.positions[0][0]),[0,1,2,1]);
  assert.equal(frames[3].restored,true);
});

test('temperature has fine adjustment across decades without changing other fields', () => {
  for (const n of [.0001,.001,.01,.1,1]) {
    assert.equal(fromSlider('temperature',toSlider('temperature',n)),n);
  }
  assert.equal(fromSlider('samples',437),437);
  assert.equal(toSlider('cooling',.9985),.9985);
  assert.equal(fromSlider('temperature',-2.5),.003162);
});

test('schedule preview uses the last actual trial, not the next step', () => {
  const settings = {temperature:.01, cooling:.99, sigma:.05, decay:1};
  assert.deepEqual(lastTrial({...settings,iterations:1}), {temperature:.01,sigma:.05});
  const last = lastTrial({...settings,iterations:200});
  assert.equal(last.temperature,.01*.99**199);
  assert.equal(last.sigma,.05);
  assert.equal(compact(.00000052),'5.20e-7');
});

test('selecting optimizers preserves tuning, sends only active fields and reuses trips', () => {
  // Exercise the form controller without a browser or real local storage.
  const defaults = {iterations:12,samples:20,seed:7,decay:.99,temperature:.01,cooling:.99,sigma:.05,
    learning_rate:.02,difference_step:.001};
  const controls = {}, events = {}, method = {value:'mcmc'}, changes = [];
  const fields = Object.entries(defaults).map(([name,value]) => controls[name] = {
    name, value, validity:{valid:true}, get valueAsNumber() { return Number(this.value); },
  });
  const group = (search,...names) => ({dataset:{search},querySelectorAll:() => names.map(n => controls[n])});
  const groups = [group('mcmc','temperature','cooling','sigma'),group('gradient','learning_rate','difference_step')];
  let saved;
  const localStorage = {getItem:() => saved ?? null, setItem:(_,value) => { saved = value; }};
  const form = {
    ownerDocument:{defaultView:{localStorage},getElementById:id => controls[id] ??= {}},
    elements:{namedItem:() => method},
    querySelectorAll:key => ({'input[type=number][name]':fields,'[data-search]':groups,'[data-input]':[]})[key],
    checkValidity:() => true, addEventListener:(type,listener) => { events[type] = listener; },
    reset() { method.value='mcmc'; for (const f of fields) f.value = defaults[f.name]; },
  };
  const select = value => {
    method.value = value;
    events.input({target:{dataset:{}}});
    events.change();
  };
  const read = setupTuning(form,resample => changes.push(resample));
  const original = read();
  assert.equal(original.method,'mcmc');
  assert.ok(!('learning_rate' in original));
  select('gd');
  assert.deepEqual(read(),{method:'gd',iterations:12,samples:20,seed:7,decay:.99,learning_rate:.02,difference_step:.001});
  assert.equal(controls['size-label'].textContent,'Learning rate');
  controls.learning_rate.value = .035;
  events.change();
  select('adam');
  const adam = read();
  assert.equal(adam.method,'adam');
  assert.equal(adam.learning_rate,.035);
  select('mcmc');
  assert.deepEqual(read(),original);
  assert.deepEqual(changes,[false,false,false,false]);
  assert.equal(JSON.parse(saved).learning_rate,.035);
  form.reset();
  const restored = setupTuning(form,() => {});
  select('adam');
  assert.deepEqual(restored(),adam);
  controls.defaults.onclick();
  assert.deepEqual(restored(),original);
  assert.equal(JSON.parse(saved).learning_rate,.02);
});

test('gradient schedules and reports use the learning rate, not temperature', () => {
  const settings = {method:'adam', learning_rate:0.02, difference_step:0.001, decay:0.95, samples:25, iterations:3};
  assert.deepEqual(lastTrial(settings), {learning_rate:0.02 * 0.95 ** 2});
  for (const key of ['learning_rate','difference_step']) {
    assert.equal(fromSlider(key,toSlider(key,settings[key])),settings[key]);
  }
  const view = {metrics:{score:2,walk:5,access:6}};
  const run = {before:view,after:view,scores:[2,2,2,2],settings};
  assert.match(results(run),/Flow score · Adam/);
  assert.match(results(run),/Try another optimizer/);
  assert.match(results(run),/Learning rate/);
  assert.doesNotMatch(results(run),/Temperature|undefined/);
  assert.match(csv(run),/method,adam/);
});

test('score panel counts every sampled walk, including bends and the longest trip', () => {
  const chart = tripHistogram([[[0,0],[3,0],[3,4]],[[1,1],[1,2]],[[1,2],[1,1]]]);
  assert.match(chart,/3 walking trips up to 7 meters/);
  assert.match(chart,/7\.0 m: 1 trip</);
  assert.equal([...chart.matchAll(/: (\d+) trips?</g)].reduce((sum,m) => sum + Number(m[1]),0),3);
  assert.equal(tripHistogram([]),'');
});

test('comparison and CSV preserve the parameters of the completed run', () => {
  const settings = {iterations:1,samples:437,temperature:.0025,cooling:.9985,sigma:.04,decay:1,seed:9};
  const view = {metrics:{score:2,walk:5,access:6}};
  const run = {before:view,after:view,scores:[2,2],settings};
  const report = results(run), table = csv(run);
  for (const [key,value] of Object.entries(settings)) {
    assert.ok(report.includes(`<strong>${value}</strong>`));
    assert.ok(table.split('\r\n').includes(`${key},${value}`));
  }
});

test('doors animate along walls, not across corners', () => {
  const walls = [
    {a:[0,0],b:[5,0],rooms:[0,1]},
    {a:[5,0],b:[5,5],rooms:[0,1]},
  ];
  assert.equal(doorTransform(walls,[1,0],[3,0],.5),'translate(2,0) rotate(0)');
  assert.equal(doorTransform(walls,[4,0],[5,1],.5),'translate(4,0) rotate(0)');
  assert.equal(doorTransform(walls,[5,1],null,0),'translate(5,1) rotate(90)');
});
