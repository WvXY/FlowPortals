// Reproduce the Navmesh Lab examples without requiring a browser or server.
import {readFileSync} from 'node:fs';
import {createTriangulator} from '../web/cdt.ts';
import {study} from '../web/engine.ts';
import {mapURL,mapGroups} from '../studio/maze-maps.js';
import {buildMesh,carve} from '../studio/maze-graph.js';
import {createStudy,measure,spreadSites,optimizeSites} from '../studio/lab-analysis.js';

const cdt=createTriangulator(new WebAssembly.Module(readFileSync(new URL('../web/public/cdt.wasm',import.meta.url))));
const maps=Object.values(mapGroups).flatMap(group=>Object.keys(group));
const results={};
for (const name of maps) {
  const plan=JSON.parse(readFileSync(mapURL(name),'utf8'));
  const [view]=study({action:'maze',data:{plan}},cdt);
  const maze=carve(buildMesh(view,'medium'),42,0);
  for (const dividers of [false,true]) for (const kind of ['visibility','exits']) {
    const model=createStudy(maze,kind,dividers);
    const sites=spreadSites(model,2);
    for (const goal of kind==='visibility' ? ['coverage'] : ['worst','mean']) {
      const options={range:6,objective:goal};
      const before=measure(model,sites,options);
      const best=optimizeSites(model,sites,options);
      const after=measure(model,best,options);
      const row=results[`${dividers?'Maze':'Plan'} · ${goal}`] ??= {initial:0,optimized:0,improved:0};
      const value=m=>goal==='coverage' ? m.coverage*100 : m.loss;
      row.initial+=value(before)/maps.length;
      row.optimized+=value(after)/maps.length;
      if (after.loss<before.loss-1e-10) row.improved++;
    }
  }
}
console.log(`Map means over ${maps.length} layouts · two sites · 6 m sight · medium mesh · seed 42`);
for (const [title,r] of Object.entries(results)) {
  console.log(`${title.padEnd(16)} ${r.initial.toFixed(2)} → ${r.optimized.toFixed(2)} ${title.endsWith('coverage')?'%':'m'} · ${r.improved}/${maps.length} improved`);
}
