import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTriangulator} from '../web/cdt.ts';
import {study} from '../web/engine.ts';
import {buildMesh,carve,cellAt,densities,directions,neighbors,optimizeMaze,restoreMaze,saveMaze,shortest,toggleWall,trace} from '../studio/maze-graph.js';
import {mapGroups,mapURL} from '../studio/maze-maps.js';
import {drawMaze} from '../studio/maze-view.js';
import {blank,maple} from '../studio/house.js';

const tri = createTriangulator(new WebAssembly.Module(readFileSync(new URL('../web/public/cdt.wasm',import.meta.url))));
const prepare = plan => [...study({action:'maze',data:{plan}},tri)][0];
const load = id => JSON.parse(readFileSync(mapURL(id),'utf8'));
function reachable(maze) {
  const seen = new Set([maze.start]);
  for (const cell of seen) for (const {to} of neighbors(maze,cell)) seen.add(to);
  return seen.size;
}

test('all bundled mazes preserve floor area, door cuts, reachability and saved edits', () => {
  const maps = Object.values(mapGroups).flatMap(group => Object.keys(group));
  assert.equal(new Set(maps).size,32);
  for (const id of maps) {
    const plan=load(id), view=prepare(plan);
    const before=structuredClone(view);
    for (const density of Object.keys(densities)) {
      const mesh=buildMesh(view,density), maze=carve(mesh,42,0);
      const area=mesh.cells.reduce((total,{vertices:[a,b,c]}) => {
        const size=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;
        assert.ok(size>0,id);
        return total+size;
      },0);
      assert.ok(Math.abs(area-view.rooms.reduce((n,r) => n+r.area,0))<1e-6,id);
      assert.equal(mesh.edges.filter(e=>e.kind==='door').length,plan.doors.length,id);
      assert.ok(mesh.edges.every(e=>e.kind==='free' || maze.open.has(e.id)===(e.kind==='door')),id);
      assert.equal(reachable(maze),mesh.cells.length,id);
      assert.equal(mesh.start,cellAt(mesh,view.plan.entrance),id);
      const path=shortest(maze);
      assert.equal(path[0],maze.start);
      assert.equal(path.at(-1),maze.goal);
      assert.ok(path.length>1);
      assert.equal(trace(mesh,path).length,path.length*2-1);
      for (const [i,cell] of mesh.cells.entries()) {
        const moves=Object.values(directions(maze,i));
        assert.deepEqual(moves.sort(),neighbors(maze,i).map(n=>n.to).sort());
      }
      const record=JSON.parse(JSON.stringify(saveMaze(maze,view.plan)));
      const restored=restoreMaze(buildMesh(prepare(record.plan),density),record);
      assert.deepEqual(shortest(restored),path,`${id} at ${density}`);
      assert.deepEqual(restored.open,maze.open);
    }
    assert.deepEqual(view,before);
  }
});

test('the editor plan stays separate; walls cannot isolate cells or close real portals',()=>{
  const plan=maple(), before=structuredClone(plan), view=prepare(plan);
  const mesh=buildMesh(view), maze=carve(mesh,12,0);
  assert.equal(maze.open.size,mesh.cells.length-1);
  assert.deepEqual(carve(mesh,12).open,maze.open);
  assert.notDeepEqual(carve(mesh,13).open,maze.open);
  const locked=mesh.edges.filter(e=>e.kind!=='free');
  for (const e of locked) assert.equal(toggleWall(maze,e),false);
  const bridge=mesh.edges.find(e=>maze.open.has(e.id) && e.kind==='free');
  assert.equal(toggleWall(maze,bridge),false);
  assert.ok(maze.open.has(bridge.id));
  const closed=mesh.edges.find(e=>e.kind==='free' && !maze.open.has(e.id));
  assert.ok(toggleWall(maze,closed));
  assert.equal(maze.open.size,mesh.cells.length);
  maze.start=2; maze.goal=0;
  const record=saveMaze(maze,view.plan);
  assert.deepEqual(restoreMaze(mesh,record).open,maze.open);
  assert.ok(toggleWall(maze,closed));
  assert.equal(reachable(maze),mesh.cells.length);
  assert.deepEqual(plan,before);
  const all=carve(mesh,12,100);
  assert.ok(mesh.edges.every(e=>all.open.has(e.id)===(e.kind!=='wall')));
  assert.throws(()=>restoreMaze(mesh,{...record,closed:[locked[0].id]}),/invalid/);
  assert.throws(()=>restoreMaze(mesh,{...record,goal:record.start}),/invalid/);
  assert.throws(()=>restoreMaze(mesh,{...record,closed:mesh.edges.filter(e=>e.kind==='free').map(e=>e.id)}),/disconnect/);
});

test('OBJ import, single-room plans, disconnected maps and bad inputs',()=>{
  const text=readFileSync(new URL('../assets/metric/final_2.obj',import.meta.url),'utf8');
  const [view]=study({action:'import',data:{text,name:'My map'}},tri);
  assert.ok(shortest(carve(buildMesh(view),4)).length>2);
  const room=blank('Simple',10,7);
  assert.equal(buildMesh(prepare(room),'original').cells.length,2);
  assert.throws(()=>buildMesh(view,'unknown'),/density/);
  assert.throws(()=>carve(buildMesh(view),-3),/seed/);
  const split=load('fp_closed_rooms_0');
  split.doors=[];
  assert.throws(()=>carve(buildMesh(prepare(split)),7),/Disconnected/);
  const overlap=load('parallel/fp_closed_rooms_0');
  overlap.doors[1].at=overlap.doors[0].at;
  assert.throws(()=>buildMesh(prepare(overlap)),/0.20/);
  assert.throws(()=>mapURL('../README'),/Unknown/);
});

test('solution SVG uses portal midpoints, escapes names and omits play hints on export',()=>{
  const v=prepare(blank('One < Two',12,9));
  const maze=carve(buildMesh(v),4);
  const board=drawMaze(maze,v,900,700,{});
  assert.match(board,/data-move=/);
  const svg=drawMaze(maze,v,1500,1100,{solution:true,print:true});
  assert.match(svg,/One &#60; Two/);
  assert.match(svg,/polyline/);
  assert.doesNotMatch(svg,/NaN|undefined|data-move=|< Two/);
});


test('route optimization keeps authored portals, connectivity, endpoints and passage budget',()=>{
  for (const [name,loops] of [['fp_closed_rooms_6',0],['parallel/final_0',25],['fp_wo_wall_6',50]]) {
    const view=prepare(load(name)), mesh=buildMesh(view);
    const maze=carve(mesh,42,loops);
    // The search must honor a hand-placed start and exit, not retarget them.
    if (loops) { maze.start=7; maze.goal=mesh.cells.length-3; }
    const before=structuredClone(maze), originalSteps=shortest(maze).length;
    const best=optimizeMaze(maze);
    assert.deepEqual(maze,before);
    assert.equal(best.mesh,mesh);
    assert.equal(best.start,maze.start);
    assert.equal(best.goal,maze.goal);
    assert.equal(best.open.size,maze.open.size);
    assert.equal(reachable(best),mesh.cells.length);
    for (const e of mesh.edges) if (e.kind!=='free') assert.equal(best.open.has(e.id),maze.open.has(e.id));
    assert.ok(shortest(best).length>originalSteps,name);
    assert.deepEqual(optimizeMaze(maze).open,best.open);
    const saved=saveMaze(best,view.plan);
    assert.deepEqual(shortest(restoreMaze(mesh,saved)),shortest(best));
  }
});

test('a maze with no improving swap stays intact',()=>{
  const mesh=buildMesh(prepare(maple()),'coarse');
  const allOpen=carve(mesh,12,100);
  assert.equal(optimizeMaze(allOpen),allOpen);
  const fixed=carve(mesh,9);
  [fixed.start,fixed.goal]=mesh.edges.find(e=>e.kind==='door').ids;
  assert.equal(optimizeMaze(fixed),fixed);
});
