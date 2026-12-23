// Overlay different openings on one reference mesh. A change in door position
// must not resample a room, move a sensor or renumber an exterior exit.
import {distance} from './plan.js';
import {connected} from './maze-graph.js';

const gap=.20;
const epsilon=1.1e-6; // Matches buildMesh's rounded distances in metres.
const alongWall=({a,b},x)=>{
  const t=x/distance(a,b);
  return a.map((v,i)=>v+t*(b[i]-v));
};

export function doorBounds(mounts,offsets,index) {
  const {wall,width,previous,next}=mounts[index];
  const lo=previous===undefined ? 0 : offsets[previous]+mounts[previous].width/2+gap;
  const hi=next===undefined ? distance(wall.a,wall.b) : offsets[next]-mounts[next].width/2-gap;
  return [lo+width/2,hi-width/2];
}

export function validateOffsets(mesh,offsets) {
  if (!Array.isArray(offsets) || offsets.length!==mesh.mounts.length) {
    throw new Error('Expected one position for each interior door.');
  }
  for (const [i,x] of offsets.entries()) {
    const [lo,hi]=doorBounds(mesh.mounts,offsets,i);
    if (!Number.isFinite(x) || x<lo-epsilon || x>hi+epsilon) {
      throw new Error('Doors must fit their original walls, stay in order and keep a 0.20 m gap.');
    }
  }
}

export function fittedPlan(plan,model) {
  const {mesh}=model.reference;
  const copy=structuredClone(plan);
  for (const {index,wall,along} of mesh.mounts) {
    const offset=model.offsets[index];
    if (offset!==along) copy.doors[index].at=alongWall(wall,offset).map(v=>+v.toFixed(8));
  }
  return copy;
}

// Clip each changed wall to the original triangle sides. A wide opening can
// span several sides, and one side can contain more than one open interval.
// The drawn spans, sightline blockers and routing links use these same cuts.
export function portalWorld(reference,offsets) {
  const {mesh}=reference;
  validateOffsets(mesh,offsets);
  const changed=new Map();
  for (const d of mesh.mounts) if (offsets[d.index]!==d.along) changed.set(d.wall,[]);
  if (!changed.size) return reference;
  for (const {index,wall,width} of mesh.mounts) {
    const x=offsets[index];
    changed.get(wall)?.push([x-.475*width,x+.475*width]);
  }
  for (const cuts of changed.values()) cuts.sort((a,b)=>a[0]-b[0]);
  const cells=mesh.cells.map(cell=>({...cell,edges:[]})), edges=[], open=new Set();
  function add(edge,passable) {
    const part={...edge,id:edges.length};
    edges.push(part);
    for (const id of part.ids) cells[id].edges.push(part);
    if (passable) open.add(part.id);
  }
  for (const edge of mesh.edges) {
    const {wall}=edge, cuts=changed.get(wall);
    if (!cuts) {add(edge,reference.open.has(edge.id));continue;}
    const x=distance(wall.a,edge.a), y=distance(wall.a,edge.b);
    let cursor=Math.min(x,y);
    const end=Math.max(x,y);
    function span(stop,kind) {
      if (stop<=cursor+1e-9) return;
      add({wall,ids:edge.ids,kind,a:alongWall(wall,cursor),b:alongWall(wall,stop),
        mid:alongWall(wall,(cursor+stop)/2)},kind==='door');
      cursor=stop;
    }
    for (const [lo,hi] of cuts) {
      if (hi<=cursor || lo>=end) continue;
      span(lo,'wall');span(Math.min(end,hi),'door');
    }
    span(end,'wall');
  }
  const world={...reference,mesh:{...mesh,cells,edges},open};
  return connected(world) ? world : null;
}
