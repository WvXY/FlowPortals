// Maze cells are actual triangles, not pixels in a rasterized floor plan.
// Work on a copy: neither wall edits nor the seed can change the Studio plan.
import {distance, nearest} from './plan.js';

const key = (a,b) => a < b ? `${a}:${b}` : `${b}:${a}`;
const mix = (a,b,t) => a.map((x,i) => x + (b[i]-x)*t);
const area = (a,b,c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
const compare = (a,b) => a[0]-b[0] || a[1]-b[1] || (a[2] ?? 0)-(b[2] ?? 0);
const sorted = (...ids) => ids.sort((a,b) => a-b);
export const densities = {original:0,coarse:72,medium:156,fine:300};

function adjacency(faces) {
  const sides = new Map();
  faces.forEach((face,i) => {
    for (let j=0;j<3;j++) {
      const a = face[j], b = face[(j+1)%3], k = key(a,b);
      if (!sides.has(k)) sides.set(k,{a,b,ids:[]});
      sides.get(k).ids.push(i);
    }
  });
  return sides;
}

// Flip unconstrained diagonals when the opposite angles sum to more than π.
// This keeps refinement from leaving long fans at door jambs. One pass never
// moves a triangle twice; wall and portal edges are never flipped.
function improve(points,faces,locked) {
  function cot(a,b,p) {
    return ((a[0]-p[0])*(b[0]-p[0])+(a[1]-p[1])*(b[1]-p[1]))/Math.abs(area(a,b,p));
  }
  for (let pass=0;pass<12;pass++) {
    const changed = new Set();
    for (const [k,{a,b,ids:[i,j]}] of adjacency(faces)) {
      if (j===undefined || locked.has(k) || changed.has(i) || changed.has(j)) continue;
      const c = faces[i].find(id => id!==a && id!==b);
      const d = faces[j].find(id => id!==a && id!==b);
      const [A,B,C,D] = [a,b,c,d].map(id => points[id]);
      if (area(C,D,A)*area(C,D,B)>=0 || cot(A,B,C)+cot(A,B,D)>=-1e-9) continue;
      faces[i] = sorted(a,c,d);
      faces[j] = sorted(b,c,d);
      changed.add(i); changed.add(j);
    }
    if (!changed.size) break;
  }
}

export function buildMesh(view,density='medium') {
  if (!Object.hasOwn(densities,density)) throw new Error('Unknown mesh density.');
  const triangles = view.rooms.flatMap(room => room.triangles);
  const unique = new Map(triangles.flat().map(p => [p.join(','),p]));
  const points = [...unique.values()].sort(compare);
  const ids = new Map(points.map((p,i) => [p.join(','),i]));
  const id = p => ids.get(p.join(','));
  const faces = triangles.map(t => sorted(...t.map(id))).sort(compare);
  const locked = new Map();
  const openings = new Map(view.walls.map(w => [w,[]]));
  const mounts=[];
  for (const door of view.plan.doors) {
    const hit = nearest(view.walls,door.at,w => w.rooms.length===2 && w.rooms[0]!==w.rooms[1],door.width);
    if (!hit || hit.gap>.03) throw new Error('An opening is off its shared wall.');
    // Snapping a saved 8-decimal coordinate back onto a sloped wall may
    // change it by 1e-8 m. Stable cuts keep refinement and saved IDs intact.
    const {wall} = hit, along = +distance(wall.a,hit.at).toFixed(6);
    const mount={wall,along,width:door.width,index:mounts.length};
    mounts.push(mount);
    openings.get(wall).push(mount);
  }
  // Always split both sides at the same vertex. Splitting only the triangle
  // being refined would leave a crack in the dual graph.
  function split(a,b,at) {
    const mid = points.push(at)-1, count = faces.length;
    for (let i=0;i<count;i++) {
      if (!faces[i].includes(a) || !faces[i].includes(b)) continue;
      const c = faces[i].find(v => v!==a && v!==b);
      faces[i] = sorted(a,mid,c);
      faces.push(sorted(mid,b,c));
    }
    return mid;
  }
  for (const [wall,doors] of openings) {
    let a = id(wall.a), end = -Infinity;
    const b = id(wall.b), length = distance(wall.a,wall.b);
    doors.sort((a,b) => a.along-b.along);
    for (const [i,mount] of doors.entries()) {
      const {along,width}=mount;
      mount.previous=doors[i-1]?.index;
      mount.next=doors[i+1]?.index;
      if (along-width/2 < end+.2-1.1e-6) throw new Error('Leave 0.20 m between openings on a wall.');
      end = along+width/2;
      // Match the optimizer's 95% walkable span, even on a reversed edge.
      for (const sign of [-1,1]) {
        const p = mix(wall.a,wall.b,(along+sign*.475*width)/length);
        const m = split(a,b,p);
        locked.set(key(a,m),{wall,kind:sign<0 ? 'wall' : 'door'});
        a = m;
      }
    }
    locked.set(key(a,b),{wall,kind:'wall'});
  }
  // Bisect the longest eligible edge. Reconnect only inside the original
  // free space. Doorways remain single playable, permanently open portals.
  const target = densities[density];
  if (target) improve(points,faces,locked);
  let steps = 0;
  while (faces.length < target) {
    let longest = 0, side;
    for (const [k,e] of adjacency(faces)) {
      if (locked.get(k)?.kind==='door') continue;
      const length = distance(points[e.a],points[e.b]);
      if (length>longest+1e-9) { longest=length; side=e; }
    }
    if (!side) break;
    const {a,b} = side;
    const m = split(a,b,mix(points[a],points[b],.5));
    const constraint=locked.get(key(a,b));
    if (constraint) {
      locked.delete(key(a,b));
      locked.set(key(a,m),constraint); locked.set(key(m,b),constraint);
    }
    if (++steps%8===0) improve(points,faces,locked);
  }
  if (target) improve(points,faces,locked);
  if (faces.length<2) throw new Error('Choose a finer density to create at least two cells.');
  faces.sort(compare);
  const cells = faces.map(face => {
    const vertices = face.map(i => points[i]);
    const center = [0,1].map(k => vertices.reduce((sum,v) => sum+v[k],0)/3);
    return {vertices,center,edges:[]};
  });
  const edges = [];
  for (const [k,{a,b,ids}] of adjacency(faces)) {
    const constraint=locked.get(k);
    const kind = ids.length===1 ? 'wall' : constraint?.kind ?? 'free';
    const edge = {id:edges.length,a:points[a],b:points[b],mid:mix(points[a],points[b],.5),ids,kind,wall:constraint?.wall};
    edges.push(edge);
    for (const face of ids) cells[face].edges.push(edge);
  }
  const mesh = {cells,edges,density,start:0,mounts};
  if (view.plan.entrance) {
    const entry = cellAt(mesh,view.plan.entrance);
    if (entry>=0) mesh.start=entry;
  }
  return mesh;
}

export function cellAt(mesh,p) {
  return mesh.cells.findIndex(({vertices:[a,b,c]}) => {
    const signs = [area(a,b,p),area(b,c,p),area(c,a,p)];
    return Math.min(...signs)>=-1e-9 || Math.max(...signs)<=1e-9;
  });
}

export function neighbors(maze,i) {
  const moves = [];
  for (const edge of maze.mesh.cells[i].edges) {
    if (!maze.open.has(edge.id)) continue;
    const [a,b] = edge.ids;
    moves.push({to:i===a ? b : a,edge});
  }
  return moves;
}

function search(maze,from) {
  const parent = new Int32Array(maze.mesh.cells.length).fill(-1);
  const queue = [from];
  parent[from] = from;
  for (const i of queue) {
    for (const {to} of neighbors(maze,i)) if (parent[to]===-1) {
      parent[to]=i; queue.push(to);
    }
  }
  return {parent,queue};
}

// A minimum number of cell crossings, not a geometric walk-distance score.
export function shortest(maze,from=maze.start) {
  const {parent} = search(maze,from);
  const path = [maze.goal];
  if (parent[maze.goal]===-1) return [];
  while (path.at(-1)!==from) path.push(parent[path.at(-1)]);
  return path.reverse();
}

function seededRandom(seed) {
  let state = seed;
  return () => ((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
}

export function carve(mesh,seed,loops=0) {
  if (!Number.isInteger(seed) || seed<0 || seed>999999 || !Number.isInteger(loops) || loops<0 || loops>100) {
    throw new Error('Use a seed from 0 to 999999 and a loop percentage from 0 to 100.');
  }
  // Randomized Kruskal: join the authored doorways first, then remove
  // internal walls until all cells are reachable. Extra crossings form loops.
  const random = seededRandom(seed);
  const parent = mesh.cells.map((_,i) => i);
  function root(i) {
    while (parent[i]!==i) { parent[i]=parent[parent[i]]; i=parent[i]; }
    return i;
  }
  const open = new Set(), free = [], spare = [];
  function join(e) {
    const [a,b] = e.ids.map(root);
    if (a===b && e.kind==='free') spare.push(e.id);
    else { parent[b]=a; open.add(e.id); }
  }
  for (const edge of mesh.edges) {
    if (edge.kind==='door') join(edge);
    if (edge.kind==='free') free.push(edge);
  }
  for (let i=free.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1));
    [free[i],free[j]]=[free[j],free[i]];
  }
  free.forEach(join);
  for (const id of spare.slice(0,Math.round(spare.length*loops/100))) open.add(id);
  const maze = {mesh,open,seed,loops,start:mesh.start};
  const {queue} = search(maze,maze.start);
  if (queue.length!==mesh.cells.length) throw new Error('Disconnected map. Connect all rooms with doors in Editor first.');
  maze.goal = queue.at(-1);
  return maze;
}

// Maximize the minimum number of moves, not the length of an arbitrary
// detour. Neither the source mesh nor the caller's current puzzle is changed.
export function optimizeMaze(maze, attempts=512) {
  const {mesh,start,goal} = maze;
  const current = {...maze,open:new Set(maze.open)};
  const random = seededRandom(maze.seed);
  const pick = items => items[Math.floor(random()*items.length)];
  const editable = mesh.edges.filter(e => e.kind==='free');
  let route = shortest(current), best = maze, longest = route.length;
  if (!route.length) throw new Error('The exit must be reachable before optimizing.');
  if (editable.every(e => current.open.has(e.id))) return best;

  for (let step=0;step<attempts;step++) {
    // To lengthen the shortest route we must interrupt it somewhere.
    const i = Math.floor(random()*(route.length-1));
    const cut = mesh.cells[route[i]].edges.find(e => e.ids.includes(route[i+1]));
    if (cut.kind!=='free') continue;
    current.open.delete(cut.id);
    const {parent} = search(current,start);
    // A bridge splits this connected graph in two. Rejoin the components
    // across another edge. For a cycle, any other closed edge is feasible.
    const choices = editable.filter(({id,ids:[a,b]}) => id!==cut.id && !current.open.has(id) &&
      (parent[goal]!==-1 || (parent[a]===-1)!==(parent[b]===-1)));
    if (!choices.length) { current.open.add(cut.id); continue; }
    const added = pick(choices);
    current.open.add(added.id);
    const next = shortest(current);
    const gain = next.length-route.length;
    // Anneal in units of moves. Keep the best layout, even if the last
    // accepted swap was a temporary step back to escape a local optimum.
    const temperature = 3 * Math.pow(.05,step/attempts);
    if (gain>=0 || random()<Math.exp(gain/temperature)) {
      route = next;
      if (route.length>longest) {
        best = {...maze,open:new Set(current.open)};
        longest = route.length;
      }
    } else {
      current.open.delete(added.id);
      current.open.add(cut.id);
    }
  }
  return best;
}

export function connected(maze) {
  return search(maze,maze.start).queue.length===maze.mesh.cells.length;
}

export function toggleWall(maze,edge) {
  if (edge.kind!=='free') return false;
  if (!maze.open.delete(edge.id)) { maze.open.add(edge.id); return true; }
  if (connected(maze)) return true;
  maze.open.add(edge.id);
  return false;
}

// Draw via portal midpoints: a direct centroid-to-centroid segment can leave
// two skew triangles even when the triangles share a walkable edge.
export function trace(mesh,path) {
  const points = [];
  for (let i=0;i<path.length;i++) {
    const cell = mesh.cells[path[i]];
    if (i) points.push(cell.edges.find(e => e.ids.includes(path[i-1])).mid);
    points.push(cell.center);
  }
  return points;
}

// Give every available move a distinct arrow key, even on acute triangles.
export function directions(maze,at) {
  const [x,y] = maze.mesh.cells[at].center;
  const moves = neighbors(maze,at);
  let best = -Infinity, result = {};
  function assign(i,map,score) {
    if (i===moves.length) {
      if (score>best) { best=score; result=map; }
      return;
    }
    const {to,edge} = moves[i];
    const dx = edge.mid[0]-x, dy = edge.mid[1]-y, len = Math.hypot(dx,dy);
    for (const [key,value] of Object.entries({up:-dy,right:dx,down:dy,left:-dx})) {
      if (!(key in map)) assign(i+1,{...map,[key]:to},score+value/len);
    }
  }
  assign(0,{},0);
  return result;
}

export function saveMaze(maze,plan) {
  const {mesh,start,goal,open,seed,loops} = maze;
  return {format:'flowportals-maze-1',plan,density:mesh.density,seed,loops,start,goal,
    closed:mesh.edges.filter(e => e.kind==='free' && !open.has(e.id)).map(e => e.id)};
}

export function restoreMaze(mesh,record) {
  const {start,goal,closed,seed,loops} = record;
  const inMesh = i => Number.isInteger(i) && i>=0 && i<mesh.cells.length;
  if (record.format!=='flowportals-maze-1' || record.density!==mesh.density || !inMesh(start) || !inMesh(goal) || start===goal ||
      !Array.isArray(closed) || closed.length>mesh.edges.length || closed.some(id => !Number.isInteger(id) || mesh.edges[id]?.kind!=='free')) {
    throw new Error('The maze has invalid walls or endpoints.');
  }
  const maze = carve(mesh,seed,loops);
  maze.start=start; maze.goal=goal;
  maze.open = new Set(mesh.edges.filter(e => e.kind!=='wall').map(e => e.id));
  for (const id of closed) maze.open.delete(id);
  if (search(maze,start).queue.length!==mesh.cells.length) throw new Error('The saved walls disconnect this maze.');
  return maze;
}
