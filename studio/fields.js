// A display-only grid in plan coordinates. The optimizer always scores on the
// original navmesh. Rasterize the room boundaries once, then just reopen links
// under the current door cuts as the playhead moves.
import {bounds, clamp, nearest} from './plan.js';

const offsets = [[1,0],[0,1],[1,1],[-1,1],[-1,0],[0,-1],[-1,-1],[1,-1]];
const cross = (x,y,u,v) => x*v-y*u;

export function gridFor(view, resolution=128) {
  const {x,y,w,h} = bounds(view);
  const pitch = Math.max(w,h)/resolution;
  const cols = Math.max(1,Math.round(w/pitch)), rows = Math.max(1,Math.round(h/pitch));
  const dx = w/cols, dy = h/rows, count = cols*rows;
  const cellX = i => x + (i%cols+.5)*dx;
  const cellY = i => y + (Math.floor(i/cols)+.5)*dy;
  const rooms = new Int16Array(count).fill(-1);
  const links = new Uint8Array(count);
  const stride = offsets.map(([u,v]) => u+cols*v);
  const costs = offsets.map(([u,v]) => Math.hypot(dx*u,dy*v));
  function visit(points, margin, fn) {
    const xs = points.map(p => (p[0]-x)/dx), ys = points.map(p => (p[1]-y)/dy);
    const left = Math.max(0,Math.floor(Math.min(...xs))-margin);
    const right = Math.min(cols-1,Math.floor(Math.max(...xs))+margin);
    const top = Math.max(0,Math.floor(Math.min(...ys))-margin);
    const bottom = Math.min(rows-1,Math.floor(Math.max(...ys))+margin);
    for (let r=top;r<=bottom;r++) for (let c=left;c<=right;c++) {
      const i = r*cols+c;
      fn(i,cellX(i),cellY(i));
    }
  }
  for (const room of view.rooms) for (const tri of room.triangles) {
    visit(tri,0,(i,px,py) => {
      const [a,b,c] = tri;
      const side = (p,q) => cross(q[0]-p[0],q[1]-p[1],px-p[0],py-p[1]);
      const s = side(a,b), t = side(b,c), u = side(c,a);
      if (Math.min(s,t,u)>=-1e-10 || Math.max(s,t,u)<=1e-10) rooms[i] = room.id;
    });
  }
  for (let i=0;i<count;i++) if (rooms[i]>=0) {
    for (let k=0;k<8;k++) {
      const j = i+stride[k], col = i%cols+offsets[k][0];
      if (col>=0 && col<cols && rooms[j]>=0) links[i] |= 1<<k;
    }
  }

  // Each bit is one traversable direction. Block intersections, including
  // diagonals and partitions that have the same room on both sides.
  const cuts = new Map();
  for (const wall of view.walls) {
    const {a,b} = wall, wx = b[0]-a[0], wy = b[1]-a[1];
    const len = Math.hypot(wx,wy), portals = [];
    cuts.set(wall,portals);
    visit([a,b],1,(i,px,py) => {
      for (let k=0;k<4;k++) {
        if (!(links[i] & 1<<k)) continue;
        const vx = dx*offsets[k][0], vy = dy*offsets[k][1];
        const den = cross(vx,vy,wx,wy);
        if (!den) continue;
        const t = cross(a[0]-px,a[1]-py,wx,wy)/den;
        const along = cross(a[0]-px,a[1]-py,vx,vy)/den;
        if (t < -1e-8 || t > 1+1e-8 || along < -1e-8 || along > 1+1e-8) continue;
        const j = i+stride[k];
        links[i] &= ~(1<<k);
        links[j] &= ~(1<<(k+4));
        if (!wall.inward && along>0 && along<1) portals.push({i,j,k,at:along*len});
      }
    });
  }
  return {x,y,w,h,dx,dy,cols,rows,count,cellX,cellY,rooms,links,stride,costs,cuts};
}

export function openDoors(view, grid, positions) {
  const links = grid.links.slice();
  view.plan.doors.forEach((door,index) => {
    const center = positions?.[index] ?? door.at;
    const {wall} = nearest(view.walls,center,w => !w.inward && w.rooms[0] !== w.rooms[1]);
    const along = Math.hypot(center[0]-wall.a[0],center[1]-wall.a[1]);
    // Match DoorSystem's 95% clear opening, with a one-cell minimum for display.
    const radius = Math.max(.475*door.width, .51*Math.max(grid.dx,grid.dy));
    for (const {i,j,k,at} of grid.cuts.get(wall)) if (Math.abs(at-along) <= radius) {
      links[i] |= 1<<k;
      links[j] |= 1<<(k+4);
    }
  });
  return links;
}

// Door proposals do not move the entry. Only reuse the closest cell if it
// remains reachable and was the nearest even without checking open links.
const entries = new WeakMap();
function entryCell(grid,links,entry) {
  const cached = entries.get(grid);
  if (cached && cached.x===entry[0] && cached.y===entry[1] && links[cached.start]) return cached;
  let start = -1, gap = Infinity, nearest = Infinity, closest = -1;
  for (let i=0;i<grid.count;i++) if (grid.rooms[i]>=0) {
    const d = Math.hypot(grid.cellX(i)-entry[0],grid.cellY(i)-entry[1]);
    if (d<nearest) { nearest = d; closest = i; }
    if (links[i] && d<gap) { start = i; gap = d; }
  }
  const result = {x:entry[0],y:entry[1],start,gap};
  if (start===closest) entries.set(grid,result);
  return result;
}

// Shortest walks on the eight-neighbor grid. Keep the next hop to the entry
// for direction arrows. There is no color for outside or unreachable cells.
export function distanceField(grid, links, entry) {
  const {count,stride,costs} = grid;
  const values = new Float64Array(count).fill(Infinity);
  const toward = new Int32Array(count).fill(-1);
  const {start,gap} = entryCell(grid,links,entry);
  if (start<0) return {values,toward};
  values[start] = gap;
  // Parallel numeric arrays reuse heap slots instead of allocating a pair
  // for every relaxation. Preserve the original tie order for the arrows.
  const distances = [gap], cells = [start];
  let size = 1;
  while (size) {
    const cost = distances[0], i = cells[0];
    size--;
    if (size) {
      const last = distances[size];
      let p = 0;
      while (2*p+1<size) {
        let child = 2*p+1;
        if (child+1<size && distances[child+1]<distances[child]) child++;
        if (distances[child]>=last) break;
        distances[p] = distances[child];
        cells[p] = cells[child];
        p = child;
      }
      distances[p] = last;
      cells[p] = cells[size];
    }
    if (cost>values[i]) continue;
    for (let k=0;k<8;k++) if (links[i] & 1<<k) {
      const j = i+stride[k], next = cost+costs[k];
      if (next>=values[j]) continue;
      values[j] = next;
      toward[j] = i;
      let p = size++;
      while (p && distances[(p-1)>>1]>next) {
        const parent = (p-1)>>1;
        distances[p] = distances[parent];
        cells[p] = cells[parent];
        p = parent;
      }
      distances[p] = next;
      cells[p] = j;
    }
  }
  return {values,toward,start};
}

// Deposit route length (not just waypoints) at sub-cell intervals, then
// diffuse it across open links only. Never blur straight through a wall.
export function trafficField(grid, links, paths) {
  const {x,y,dx,dy,cols,rows,count,rooms} = grid;
  let values = new Float32Array(count), tmp = new Float32Array(count);
  for (const path of paths) for (let i=1;i<path.length;i++) {
    const [ax,ay] = path[i-1], vx = path[i][0]-ax, vy = path[i][1]-ay;
    const len = Math.hypot(vx,vy), n = Math.ceil(2*Math.hypot(vx/dx,vy/dy));
    for (let j=0;j<n;j++) {
      const t = (j+.5)/n;
      const c = clamp(Math.floor((ax+vx*t-x)/dx),0,cols-1);
      const r = clamp(Math.floor((ay+vy*t-y)/dy),0,rows-1);
      if (rooms[r*cols+c]>=0) values[r*cols+c] += len/n;
    }
  }
  for (let pass=0;pass<24;pass++) {
    for (let i=0;i<count;i++) {
      const v = values[i], mask = links[i];
      let delta = 0;
      if ((mask & 51) === 51) {
        // Open interior: four cardinal neighbors, no per-edge tests.
        delta = (values[i+1]-v)+(values[i+cols]-v)+(values[i-1]-v)+(values[i-cols]-v);
      } else {
        if (mask&1) delta += values[i+1]-v;
        if (mask&2) delta += values[i+cols]-v;
        if (mask&16) delta += values[i-1]-v;
        if (mask&32) delta += values[i-cols]-v;
      }
      tmp[i] = v+delta*.2;
    }
    [values,tmp] = [tmp,values];
  }
  for (let i=0;i<count;i++) if (rooms[i]<0) values[i] = NaN;
  return {values};
}

const grids = new WeakMap();
export function computeField(view,mode,frame) {
  if (!grids.has(view.walls)) grids.set(view.walls,gridFor(view));
  const grid = grids.get(view.walls), links = openDoors(view,grid,frame?.positions);
  const paths = frame?.routes ?? view.traffic ?? view.routes;
  const field = mode === 'heat' ? trafficField(grid,links,paths) : distanceField(grid,links,view.plan.entrance);
  const entryOffset = field.values[field.start] ?? 0;
  let peak = 0;
  for (let i=0;i<grid.count;i++) {
    if (!Number.isFinite(field.values[i])) continue;
    if (mode==='detour') {
      // Subtract an unobstructed walk on the *same* grid, so diagonal
      // discretization alone never shows up as a detour.
      const {cols,dx,dy} = grid, root = field.start;
      const u = Math.abs(i%cols-root%cols), v = Math.abs(Math.floor(i/cols)-Math.floor(root/cols));
      const diagonal = Math.min(u,v);
      const direct = diagonal*grid.costs[2]+(u-diagonal)*dx+(v-diagonal)*dy;
      field.values[i] = Math.max(0,field.values[i]-direct-entryOffset);
    }
    peak = Math.max(peak,field.values[i]);
  }
  return {...field,grid,peak,mode,trips:paths.length};
}
