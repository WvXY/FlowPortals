// Run the same placements used by Navmesh Lab. Only interior doors may move.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mapURL,mapGroups} from '../studio/maze-maps.js';
import {createTriangulator} from '../web/cdt.ts';
import {study} from '../web/engine.ts';
import {buildMesh,carve} from '../studio/maze-graph.js';
import {createStudy,measure,spreadSites,doorSearch} from '../studio/lab-analysis.js';
import {fittedPlan} from '../studio/lab-portals.js';

const tri=createTriangulator(new WebAssembly.Module(readFileSync(new URL('../web/public/cdt.wasm',import.meta.url))));
const prepare=plan=>[...study({action:'maze',data:{plan}},tri)][0];
const totals={};
const maps=Object.values(mapGroups).flatMap(group=>Object.keys(group));
for (const name of maps) {
  const view=prepare(JSON.parse(readFileSync(mapURL(name),'utf8')));
  const maze=carve(buildMesh(view,'medium'),42);
  for (const kind of ['visibility','exits']) for (const dividers of [false,true]) {
    const model=createStudy(maze,kind,dividers), sites=spreadSites(model,2);
    for (const objective of kind==='exits'?['worst','mean']:['coverage']) {
      const options={range:6,objective};
      const before=measure(model,sites,options);
      const best=[...doorSearch(model,sites,options)].at(-1);
      const fitted=createStudy(maze,kind,dividers,best.offsets);
      const after=measure(fitted,sites,options);
      const key=`${dividers?'Maze':'Plan'} · ${objective}`;
      const row=totals[key]??={before:0,after:0,improved:0};
      buildMesh(prepare(fittedPlan(view.plan,fitted)));
      assert.deepEqual(sites.map(i=>model.sites[i].point),sites.map(i=>fitted.sites[i].point));
      assert.ok(Math.abs(after.loss-best.loss)<1e-8,`${name}: ${key}`);
      assert.ok(after.loss<=before.loss+1e-9);
      const value=m=>kind==='visibility' ? m.coverage*100 : m.loss;
      row.before+=value(before)/maps.length;
      row.after+=value(after)/maps.length;
      if (after.loss<before.loss-1e-9) row.improved++;
    }
  }
}
console.log('Sliding doors only · two fixed sites · 6 m range · medium density · seed 42');
for (const [key,r] of Object.entries(totals)) {
  console.log(`${key.padEnd(16)} ${r.before.toFixed(2)} → ${r.after.toFixed(2)} ${key.endsWith('coverage')?'%':'m'} · ${r.improved}/${maps.length} improved`);
}
