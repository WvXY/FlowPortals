import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {blank} from '../studio/house.js';
import {createStudy,exitRoute,lineOfSight,measure,optimizeSites,optionsFor,placement,savePlacement,spreadSites} from '../studio/lab-analysis.js';
import {buildMesh,carve,restoreMaze,saveMaze} from '../studio/maze-graph.js';
import {mapGroups,mapURL} from '../studio/maze-maps.js';
import {drawMaze} from '../studio/maze-view.js';
import {distance} from '../studio/plan.js';
import {createTriangulator} from '../web/cdt.ts';
import {study} from '../web/engine.ts';

const tri=createTriangulator(new WebAssembly.Module(readFileSync(new URL('../web/public/cdt.wasm',import.meta.url))));
const planFor=name=>JSON.parse(readFileSync(mapURL(name),'utf8'));
const prepare=plan=>[...study({action:'maze',data:{plan}},tri)][0];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);

test('sightlines cross real portals but not partitions, corners or the outside of a concave plan',()=>{
  const view=prepare(planFor('parallel/fp_closed_rooms_0'));
  const mesh=buildMesh(view);
  const walls=mesh.edges.filter(e=>e.kind==='wall');
  for (const {at:[,y]} of view.plan.doors) assert.ok(lineOfSight([1,y],[8,y],walls));
  assert.ok(!lineOfSight([1,5],[8,5],walls));
  const jamb=mesh.edges.find(e=>e.kind==='door').a;
  assert.ok(!lineOfSight([1,jamb[1]],[8,jamb[1]],walls));
  const elbow=buildMesh(prepare(planFor('fp_wo_wall_1')));
  assert.ok(!lineOfSight([4,1],[9,6],elbow.edges.filter(e=>e.ids.length===1)));
});

test('visibility uses triangle areas, range limits and union coverage, not a count of cells',()=>{
  const maze=carve(buildMesh(prepare(blank('Hall',10,8)),'coarse'),4);
  const model=createStudy(maze,'visibility');
  near(model.total,80);
  near(measure(model,[0]).coverage,1);
  const both=measure(model,[0,1]);
  near(both.covered,80);near(both.overlap,80);
  const tiny=measure(model,[0],{range:.0001});
  near(tiny.covered,model.areas[0]);
  near(tiny.overlap,0);
  const withWalls=createStudy(maze,'visibility',true);
  assert.ok(measure(withWalls,[0]).coverage<1);
});

test('every exit is on the perimeter and its measured walk matches the drawn route',()=>{
  const maze=carve(buildMesh(prepare(planFor('final_1')),'coarse'),27);
  for (const dividers of [false,true]) {
    const model=createStudy(maze,'exits',dividers);
    const selected=spreadSites(model,3), result=measure(model,selected);
    assert.ok(model.sites.every(site=>site.edge.ids.length===1));
    let sum=0;
    for (let i=0;i<result.values.length;i++) {
      const route=exitRoute(model,result,i);
      assert.deepEqual(route[0],maze.mesh.cells[i].center);
      assert.deepEqual(route.at(-1),model.sites[result.owners[i]].point);
      const length=route.slice(1).reduce((s,p,k)=>s+distance(route[k],p),0);
      near(length,result.values[i]);
      near(length,Math.min(...selected.map(id=>model.sites[id].cost[i])));
      sum+=model.areas[i]*length;
    }
    near(result.mean,sum/model.total);
    near(result.loss,Math.max(...result.values));
    near(measure(model,selected,{objective:'mean'}).loss,result.mean);
  }
});

test('one-site optimization finds the exhaustive optimum for all three objectives',()=>{
  const maze=carve(buildMesh(prepare(planFor('fp_closed_rooms_6'))),42);
  for (const [kind,options] of [['visibility',{range:6}],['exits',{objective:'mean'}],['exits',{objective:'worst'}]]) {
    const model=createStudy(maze,kind), selected=spreadSites(model,1);
    const optimum=Math.min(...model.sites.map((_,i)=>measure(model,[i],options).loss));
    const result=optimizeSites(model,selected,options);
    near(measure(model,result,options).loss,optimum);
  }
});

test('all maps support studies with and without the current maze, without editing the puzzle',()=>{
  for (const name of Object.values(mapGroups).flatMap(group=>Object.keys(group))) {
    const view=prepare(planFor(name));
    const maze=carve(buildMesh(view,'coarse'),42);
    const snapshot=saveMaze(maze,view.plan);
    for (const kind of ['visibility','exits']) {
      const plain=createStudy(maze,kind), divided=createStudy(maze,kind,true);
      const sites=spreadSites(plain,2), options={range:6,objective:'worst'};
      const initial=measure(plain,sites,options), blocked=measure(divided,sites,options);
      assert.ok(blocked.loss>=initial.loss-1e-8,name);
      for (const model of [plain,divided]) {
        const chosen=optimizeSites(model,sites,options);
        assert.equal(new Set(chosen).size,2);
        assert.ok(measure(model,chosen,options).loss<=measure(model,sites,options).loss,name);
      }
    }
    assert.deepEqual(saveMaze(maze,view.plan),snapshot);
  }
});

test('saved studies restore their positions, controls and overlays, and reject bad locations',()=>{
  const view=prepare(planFor('parallel/fp_closed_rooms_2'));
  const maze=carve(buildMesh(view),42);
  for (const kind of ['visibility','exits']) {
    const state=placement(maze,kind);
    state.range=0;state.objective='mean';state.active=1;
    if (kind==='exits') state.probe=12;
    else state.detail=false;
    state.sites=optimizeSites(state.model,state.sites,optionsFor(state));
    const file=JSON.parse(JSON.stringify({...saveMaze(maze,view.plan),experiment:savePlacement(state)}));
    const copy=restoreMaze(buildMesh(prepare(file.plan)),file);
    const restored=placement(copy,file.experiment.kind,file.experiment);
    assert.deepEqual(savePlacement(restored),file.experiment);
    restored.metrics=measure(restored.model,restored.sites,optionsFor(restored));
    near(restored.metrics.loss,measure(state.model,state.sites,optionsFor(state)).loss);
    const svg=drawMaze(copy,view,800,500,{study:restored,print:true});
    assert.ok(svg.includes(kind));
    assert.doesNotMatch(svg,/NaN|undefined|Infinity|data-move|data-site/);
    for (const bad of [{sites:[-1]},{sites:[0,0]},{sites:[]},{sites:[100000]},{range:-1},{objective:'other'},{active:9},{probe:-2},{detail:'false'}]) {
      assert.throws(()=>placement(maze,kind,{...file.experiment,...bad}),/invalid/);
    }
  }
});
