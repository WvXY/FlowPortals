import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createTriangulator} from '../web/cdt.ts';
import {study} from '../web/engine.ts';
import {blank} from '../studio/house.js';
import {distance} from '../studio/plan.js';
import {mapURL} from '../studio/maze-maps.js';
import {buildMesh,carve,connected,restoreMaze,saveMaze} from '../studio/maze-graph.js';
import {createStudy,doorSearch,exitRoute,lineOfSight,measure,optionsFor,placement,savePlacement,scoreDoors} from '../studio/lab-analysis.js';
import {fittedPlan,portalWorld} from '../studio/lab-portals.js';

const cdt=createTriangulator(new WebAssembly.Module(readFileSync(new URL('../web/public/cdt.wasm',import.meta.url))));
const prepare=(plan,action='maze')=>[...study({action,data:{plan}},cdt)][0];
const load=name=>prepare(JSON.parse(readFileSync(mapURL(name),'utf8')));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);

for (const goal of ['visibility','worst','mean']) test(`${goal} slides only doors and restores the fixed reference study`,()=>{
  const view=load('fp_closed_rooms_6');
  const maze=carve(buildMesh(view),42);
  const baseline=structuredClone(saveMaze(maze,view.plan));
  const state=placement(maze,goal==='visibility' ? 'visibility' : 'exits');
  state.target='doors';
  if (goal!=='visibility') state.objective=goal;
  const opts=optionsFor(state), original=state.model;
  const fixed=state.sites.map(i=>original.sites[i].point.slice());
  const before=measure(original,state.sites,opts);
  const trials=[...doorSearch(original,state.sites,opts)];
  assert.ok(trials.length>1);
  assert.ok(trials.every((step,i)=>!i || step.loss<=trials[i-1].loss));
  const best=trials.at(-1);
  assert.ok(best.loss<before.loss);
  state.model=createStudy(maze,original.kind,false,best.offsets);
  assert.deepEqual(state.sites.map(i=>state.model.sites[i].point),fixed);
  assert.deepEqual(state.model.areas,original.areas);
  assert.deepEqual(state.model.world.mesh.cells.map(c=>c.center),maze.mesh.cells.map(c=>c.center));
  const after=measure(state.model,state.sites,opts);
  near(after.loss,best.loss);
  if (goal!=='visibility') {
    // Every drawn route uses the actual clipped crossing, not a now-closed
    // edge between the same pair of triangles.
    for (const i of after.values.keys()) {
      const route=exitRoute(state.model,after,i);
      near(route.slice(1).reduce((n,p,j)=>n+distance(route[j],p),0),after.values[i]);
    }
  }
  const plan=fittedPlan(view.plan,state.model);
  assert.notDeepEqual(plan.doors,view.plan.doors);
  assert.deepEqual(plan.walls,view.plan.walls);
  assert.deepEqual(plan.entrance,view.plan.entrance);
  assert.deepEqual(plan.doors.map(({at,...d})=>d),view.plan.doors.map(({at,...d})=>d));
  const editor=prepare(plan,'prepare');
  assert.equal(editor.message,'');
  assert.ok(editor.plan.doors.every((d,i)=>distance(d.at,plan.doors[i].at)<1e-6));
  const saved=JSON.parse(JSON.stringify({...saveMaze(maze,view.plan),experiment:savePlacement(state)}));
  const copy=restoreMaze(buildMesh(prepare(saved.plan)),saved);
  const restored=placement(copy,original.kind,saved.experiment);
  assert.deepEqual(savePlacement(restored),saved.experiment);
  assert.deepEqual(restored.sites.map(i=>restored.model.sites[i].point),fixed);
  near(measure(restored.model,restored.sites,opts).loss,best.loss);
  assert.deepEqual(fittedPlan(saved.plan,restored.model),plan);
  assert.deepEqual(saveMaze(maze,view.plan),baseline);
});

test('a portal spanning multiple triangle edges opens the new width and closes the old gap',()=>{
  const view=load('fp_closed_rooms_0');
  const maze=carve(buildMesh(view,'fine'),42);
  const {reference}=createStudy(maze,'visibility');
  const shifted=portalWorld(reference,[3]);
  const solids=shifted.mesh.edges.filter(e=>!shifted.open.has(e.id));
  const clear=y=>lineOfSight([1,y],[9,y],solids);
  assert.ok(clear(3));
  assert.ok(!clear(view.plan.doors[0].at[1]));
  const portals=shifted.mesh.edges.filter(e=>e.kind==='door');
  assert.ok(portals.length>1);
  near(portals.reduce((n,e)=>n+distance(e.a,e.b),0),view.plan.doors[0].width*.95);
  for (const e of portals) assert.ok(shifted.open.has(e.id));
});

test('all parallel-door trials preserve order and gaps; invalid and disconnected placements cannot win',()=>{
  const view=load('parallel/fp_closed_rooms_0');
  const maze=carve(buildMesh(view),42);
  const model=createStudy(maze,'exits',true);
  assert.throws(()=>portalWorld(model.reference,[2,3]),/0.20/);
  assert.throws(()=>portalWorld(model.reference,[3,2]),/order/);
  assert.throws(()=>portalWorld(model.reference,[0,8]),/fit/);
  assert.throws(()=>portalWorld(model.reference,[2]),/each/);
  assert.throws(()=>portalWorld(model.reference,[NaN,8]),/fit/);
  const isolated=[3.95,model.offsets[1]];
  assert.equal(scoreDoors(model,[0],{},isolated),Infinity);
  assert.throws(()=>createStudy(maze,'exits',true,isolated),/disconnect/);
  for (const {offsets} of doorSearch(model,[0],{})) {
    assert.ok(offsets[1]-offsets[0]>=1.1-1e-6);
    assert.ok(connected(portalWorld(model.reference,offsets)));
  }
});

test('visibility trials agree with the full table at a grazing corner and handle a plan without doors',()=>{
  const view=load('fp_wo_wall_5');
  const maze=carve(buildMesh(view),42);
  const model=createStudy(maze,'visibility',true);
  const a=[10,5/6], b=[9,13/6];
  const blockers=model.world.mesh.edges.filter(e=>!model.world.open.has(e.id));
  assert.equal(lineOfSight(a,b,blockers),lineOfSight(b,a,blockers));
  near(measure(model,[8,35],{range:6}).loss,scoreDoors(model,[8,35],{range:6},model.offsets));
  const empty=carve(buildMesh(prepare(blank('One room',8,8))),1);
  assert.deepEqual([...doorSearch(createStudy(empty,'visibility'),[0],{})],[]);
});
