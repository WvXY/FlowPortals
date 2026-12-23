// Both experiments sample triangle centers and weight each sample by its
// triangle area. A small refined triangle must not count as a large room.
import {distance} from './plan.js';
import {neighbors} from './maze-graph.js';
import {doorBounds,portalWorld} from './lab-portals.js';

const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);

// A ray grazing a solid endpoint is blocked. Open door edges are absent
// from the blocker list, so visibility can pass through the actual cuts.
export function lineOfSight(p,q,blockers) {
  // Canonical orientation makes grazing rays identical in the all-site
  // table and in the smaller fixed-observer table used during a door move.
  if (p[0]>q[0] || (p[0]===q[0] && p[1]>q[1])) [p,q]=[q,p];
  const left=Math.min(p[0],q[0]), right=Math.max(p[0],q[0]);
  const top=Math.min(p[1],q[1]), bottom=Math.max(p[1],q[1]);
  for (const {a,b} of blockers) {
    if (Math.max(a[0],b[0])<left || Math.min(a[0],b[0])>right ||
        Math.max(a[1],b[1])<top || Math.min(a[1],b[1])>bottom) continue;
    const u=cross(p,q,a),v=cross(p,q,b),s=cross(a,b,p),t=cross(a,b,q);
    if (Math.min(u,v)<=1e-10 && Math.max(u,v)>=-1e-10 &&
        Math.min(s,t)<=1e-10 && Math.max(s,t)>=-1e-10) return false;
  }
  return true;
}

function visibilitySites(world,selected) {
  const {cells,edges}=world.mesh;
  const blockers=edges.filter(e=>!world.open.has(e.id));
  if (selected) {
    const sites=[];
    for (const i of selected) {
      const point=cells[i].center;
      const cost=Float64Array.from(cells,({center})=>lineOfSight(point,center,blockers) ? distance(point,center) : Infinity);
      sites[i]={cell:i,point,cost};
    }
    return sites;
  }
  const sites=cells.map(({center},i)=>({point:center,cell:i,cost:new Float64Array(cells.length)}));
  for (let i=0;i<sites.length;i++) for (let j=0;j<i;j++) {
    const a=sites[i], b=sites[j];
    a.cost[j]=b.cost[i]=lineOfSight(a.point,b.point,blockers) ? distance(a.point,b.point) : Infinity;
  }
  return sites;
}

function exitSites(world,selected) {
  const {cells,edges}=world.mesh;
  // Adjacent centroids can lie across a solid corner from each other. Travel
  // via the shared portal midpoint, the same polyline used for rendering.
  const graph=cells.map(({center},i)=>neighbors(world,i).map(({to,edge})=>({
    to, mid:edge.mid, length:distance(center,edge.mid)+distance(edge.mid,cells[to].center),
  })));
  // Dijkstra from each eligible perimeter midpoint. Cache both distances and
  // the next hop for interactive route inspection and repeated site swaps.
  return edges.filter(e=>e.ids.length===1).map((edge,i)=>{
    if (selected && !selected.includes(i)) return null;
    const cell=edge.ids[0], point=edge.mid;
    const cost=new Float64Array(cells.length).fill(Infinity);
    const next=new Int32Array(cells.length).fill(-1), via=[];
    const frontier=new Set([cell]);
    cost[cell]=distance(point,cells[cell].center);
    while (frontier.size) {
      let u=-1;
      for (const i of frontier) if (u===-1 || cost[i]<cost[u]) u=i;
      frontier.delete(u);
      for (const {to,length,mid} of graph[u]) {
        const candidate=cost[u]+length;
        if (candidate<cost[to]) {
          cost[to]=candidate; next[to]=u; via[to]=mid; frontier.add(to);
        }
      }
    }
    return {cell,point,edge,cost,next,via};
  });
}

export function createStudy(maze,kind,dividers=false,offsets=maze.mesh.mounts.map(d=>d.along)) {
  if (kind!=='visibility' && kind!=='exits') throw new Error('Unknown navmesh experiment.');
  const {mesh}=maze;
  const open=dividers ? new Set(maze.open) : new Set(mesh.edges.filter(e=>e.kind!=='wall').map(e=>e.id));
  const reference={...maze,open};
  const world=portalWorld(reference,offsets);
  if (!world) throw new Error('These doors would disconnect the maze.');
  const areas=mesh.cells.map(({vertices})=>Math.abs(cross(...vertices))/2);
  const total=areas.reduce((sum,x)=>sum+x,0);
  const sites=kind==='visibility' ? visibilitySites(world) : exitSites(world);
  return {world,reference,offsets:offsets.slice(),kind,dividers,areas,total,sites};
}

// Place the first site by the original entrance. Spread further ones out in
// plan space. This is a reproducible starting layout, not the optimized one.
export function spreadSites(study,count,initial=[]) {
  const {world,sites}=study;
  const selected=initial.slice(0,count);
  if (!selected.length) {
    const start=world.mesh.cells[world.mesh.start].center;
    let first=0;
    for (const [i,s] of sites.entries()) {
      if (distance(s.point,start)<distance(sites[first].point,start)) first=i;
    }
    selected.push(first);
  }
  while (selected.length<Math.min(count,sites.length)) {
    let best=-1, gap=-1;
    for (const [i,site] of sites.entries()) {
      if (selected.includes(i)) continue;
      const nearest=Math.min(...selected.map(j=>distance(sites[j].point,site.point)));
      if (nearest>gap) { best=i;gap=nearest; }
    }
    selected.push(best);
  }
  return selected;
}

export function measure(study,selected,{range=Infinity,objective='worst'}={}) {
  const {sites,areas,total,kind}=study;
  const values=new Float64Array(areas.length);
  const owners=new Int32Array(areas.length).fill(-1);
  let covered=0,overlap=0,sum=0,worst=0;
  for (let i=0;i<areas.length;i++) {
    let nearest=Infinity, count=0;
    for (const j of selected) {
      const d=sites[j].cost[i];
      if (d<nearest) {nearest=d;owners[i]=j;}
      if (d!==Infinity && d<=range) count++;
    }
    if (kind==='visibility') {
      values[i]=count;
      if (count) covered+=areas[i];
      if (count>1) overlap+=areas[i];
    } else {
      values[i]=nearest;
      sum+=areas[i]*nearest;
      if (nearest>values[worst]) worst=i;
    }
  }
  if (kind==='visibility') return {values,covered,overlap,coverage:covered/total,loss:1-covered/total};
  const mean=sum/total, maximum=values[worst];
  return {values,owners,mean,maximum,worst,loss:objective==='mean' ? mean : maximum};
}

// Hold all but one site fixed and try every alternative. Repeat until a
// local optimum or the pass limit. Never replace a layout with a worse one.
export function optimizeSites(study,selected,options) {
  const {sites}=study;
  const result=selected.slice();
  let best=measure(study,result,options);
  for (let pass=0;pass<4;pass++) {
    let changed=false;
    for (let slot=0;slot<result.length;slot++) {
      const original=result[slot], occupied=new Set(result);
      let winner=original;
      for (let i=0;i<sites.length;i++) {
        if (occupied.has(i)) continue;
        result[slot]=i;
        const trial=measure(study,result,options);
        if (trial.loss<best.loss-1e-10) {best=trial;winner=i;}
      }
      result[slot]=winner;
      if (winner!==original) changed=true;
    }
    if (!changed) break;
  }
  return result;
}

export function exitRoute(study,metrics,cell=metrics.worst) {
  const target=study.sites[metrics.owners[cell]];
  if (!target) throw new Error('No reachable exit from this triangle.');
  const {cells}=study.world.mesh;
  const path=[cells[cell].center];
  // Several portals may link the same cells. Trace the exact one Dijkstra used.
  while (cell!==target.cell) {
    path.push(target.via[cell]);cell=target.next[cell];path.push(cells[cell].center);
  }
  return [...path,target.point];
}

// A study record stores only controls and site IDs. Never trust imported
// measurements or geometry: reconstruct those from the validated puzzle.
export function placement(maze,kind,record) {
  const model=createStudy(maze,kind,record?.dividers ?? false,record?.doorOffsets);
  const sites=record?.sites ?? spreadSites(model,2);
  const range=record?.range ?? 6, objective=record?.objective ?? 'worst';
  const active=record?.active ?? 0, probe=record?.probe ?? null, detail=record?.detail ?? true;
  const target=record?.target ?? 'sites';
  if (record && (!['sites','doors'].includes(target) || typeof record.dividers!=='boolean' || !Array.isArray(record.sites) ||
      !sites.length || sites.length>6 || new Set(sites).size!==sites.length ||
      sites.some(i=>!Number.isInteger(i) || !model.sites[i]) ||
      !Number.isInteger(active) || active<0 || active>=sites.length || typeof detail!=='boolean' ||
      (probe!==null && (kind!=='exits' || !Number.isInteger(probe) || !maze.mesh.cells[probe])) ||
      ![0,3,6,9,12,20].includes(range) || !['mean','worst'].includes(objective))) {
    throw new Error('This experiment has invalid locations or settings.');
  }
  return {model,sites:sites.slice(),range,objective,active,probe,detail,target,history:[]};
}

export function savePlacement(state) {
  const {model,sites,range,objective,active,probe,detail}=state;
  return {kind:model.kind,dividers:model.dividers,sites:sites.slice(),range,objective,active,probe,detail,
    target:state.target,doorOffsets:model.offsets.slice()};
}

export function optionsFor(state) {
  return {range:state.range || Infinity,objective:state.objective};
}

// Score only the selected rows during a search. The samples, area weights,
// perimeter edges and site coordinates belong to the same reference mesh
// throughout. Build the complete site table only for a committed result.
export function scoreDoors(model,selected,options,offsets) {
  const world=portalWorld(model.reference,offsets);
  if (!world) return Infinity;
  const sites=model.kind==='visibility' ? visibilitySites(world,selected) : exitSites(world,selected);
  return measure({...model,sites},selected,options).loss;
}

// Visibility changes discontinuously when a sightline clears a jamb, so use
// bounded coordinate sweeps rather than relying on local derivatives. Keep
// each door on its original segment, in order, even with parallel openings.
export function* doorSearch(model,selected,options) {
  const {mounts}=model.reference.mesh;
  let offsets=model.offsets.slice(), loss=measure(model,selected,options).loss;
  const fixed=selected.slice();
  let step=0;
  for (let pass=0;pass<2;pass++) {
    let changed=false;
    for (let i=0;i<mounts.length;i++) {
      const [min,max]=doorBounds(mounts,offsets,i);
      // Leave a return at wall ends where possible, plus a small rounding
      // allowance for exporting sloped wall coordinates at nominal clearance.
      const lo=min+(mounts[i].previous===undefined ? Math.min(.2,(max-min)/4) : 1e-5);
      const hi=max-(mounts[i].next===undefined ? Math.min(.2,(max-min)/4) : 1e-5);
      if (hi-lo<1e-5) continue;
      const start=offsets[i];
      for (const refine of [false,true]) {
        const radius=(hi-lo)/12;
        const a=refine ? Math.max(lo,offsets[i]-radius) : lo;
        const b=refine ? Math.min(hi,offsets[i]+radius) : hi;
        const count=refine ? 6 : 12;
        for (let j=0;j<=count;j++) {
          const x=a+(b-a)*j/count;
          if (Math.abs(x-offsets[i])<1e-6) continue;
          const trial=offsets.slice();trial[i]=x;
          const score=scoreDoors(model,fixed,options,trial);
          if (score<loss-1e-10) {loss=score;offsets=trial;}
          yield {step:++step,loss,offsets};
        }
      }
      if (offsets[i]!==start) changed=true;
    }
    if (!changed) break;
  }
}
