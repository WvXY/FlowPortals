import {finishes, furniture, windows} from './house.js';

export const escape = value => String(value).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
export const clamp = (x,low,high) => Math.max(low,Math.min(x,high));
const length = w => distance(w.a,w.b);
const divider = w => w.rooms.length === 2 && w.rooms[0] !== w.rooms[1];
const wallAngle = w => Math.atan2(w.b[1]-w.a[1],w.b[0]-w.a[0]) * 180 / Math.PI;

export function nearest(walls, p, valid = () => true, width = 0) {
  let best = null;
  for (const wall of walls) {
    const len = length(wall);
    if (len <= width || !valid(wall)) continue;
    const [x,y] = wall.a, dx = (wall.b[0]-x)/len, dy = (wall.b[1]-y)/len;
    const t = clamp((p[0]-x)*dx + (p[1]-y)*dy, width/2, len-width/2);
    const at = [x+t*dx, y+t*dy], gap = distance(p,at);
    if (!best || gap < best.gap) best = {wall, at, gap};
  }
  return best;
}

export function openingAt(view, point, entry, width=.9, original) {
  if (entry) {
    const outer = nearest(view.walls, point, w => w.inward);
    return nearest([outer.wall], point, () => true, Math.min(length(outer.wall)*.7,1));
  }
  // A drag changes placement, not the pair of rooms connected by the door.
  const rooms = original && nearest(view.walls, original, divider).wall.rooms;
  return nearest(view.walls, point, w => divider(w) && (!rooms || w.rooms.every(id => rooms.includes(id))), width);
}

// Split the room under the pointer. Intersection endpoints also work with sloped OBJ walls.
export function partition(view, p, vertical) {
  const axis = vertical ? 0 : 1, other = 1 - axis;
  const position = Math.round(p[axis] * 10) / 10;
  let low = -Infinity, high = Infinity;
  for (const {a,b} of view.walls) {
    if (a[axis] === b[axis]) {
      if (Math.abs(a[axis]-position) < .12 && p[other] >= Math.min(a[other],b[other]) && p[other] <= Math.max(a[other],b[other])) return;
      continue;
    }
    const t = (position-a[axis]) / (b[axis]-a[axis]);
    if (t < -1e-8 || t > 1+1e-8) continue;
    const y = a[other] + (b[other]-a[other])*t;
    if (y < p[other]) low = Math.max(low,y);
    else high = Math.min(high,y);
  }
  if (!Number.isFinite(high-low) || high-low < .2 || !roomAt(view,p)) return;
  return [low, high].map(n => vertical ? [position,n] : [n,position]);
}

// When a partition ends at the entrance, keep the entry on the perimeter
// but slide it clear of the new corner, so it opens into just one room.
export function clearEntry(plan, line) {
  if (!plan.entrance) return;
  const [a,b] = line;
  const outer = nearest(plan.walls.map(([a,b]) => ({a,b})),plan.entrance).wall;
  const junction = [a,b].find(point => nearest([outer],point).gap < .001);
  if (!junction || distance(junction,plan.entrance) > .5) return;
  const sides = [outer.a,outer.b].map(end => ({a:junction,b:end})).filter(w => length(w) > .1);
  if (!sides.length) return;
  const side = nearest(sides,plan.entrance).wall;
  plan.entrance = nearest([side],plan.entrance,() => true,Math.min(1.12,length(side)*.8)).at;
}

export function roomAt(view, p) {
  return view.rooms.find(r => r.triangles.some(tri => {
    const sides = tri.map(([x,y],i) => {
      const [u,v] = tri[(i+1)%3];
      return (p[0]-x)*(v-y) - (p[1]-y)*(u-x);
    });
    return sides.every(n => n >= -1e-9) || sides.every(n => n <= 1e-9);
  }));
}

const segment = (a,b,color,width,attrs='') => `<path d="M${a}L${b}" stroke="${color}" stroke-width="${width}" ${attrs}/>`;
const dot = (p,r,color) => `<circle cx="${p[0]}" cy="${p[1]}" r="${r}" fill="${color}"/>`;
export const highlight = (a,b,color='#e96627',size=.13) => segment(a,b,color,size,'stroke-linecap="round" opacity=".78"');
const orange = '#ec6928', teal = '#00896e';

function dimension(x,y,len,angle,unit) {
  const w = len / unit, h = 30;
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${unit})" stroke="#8d9991" stroke-width="1">
    <path fill="none" d="M0 -10V-39 M${w} -10V-39 M-5 -${h}H${w+5} M-4 -26l8 -8M${w-4} -26l8 -8"/>
    <text x="${w/2}" y="-26" font-size="12.5" font-weight="500" fill="#59635c" paint-order="stroke" stroke="#f2f4f1" stroke-width="9" stroke-linejoin="round">${len.toFixed(2)} m</text></g>`;
}

// A drawing convention, not a change to the clear width or a code check.
export function openingKind(width) {
  return width <= 1.2 ? 'swing' : width <= 1.8 ? 'sliding' : 'passage';
}

function swing(width, hinge, direction, color, thick, selected) {
  const r = width / 2;
  return `<g transform="scale(${-hinge} ${direction})" stroke="${color}">
    <path d="M${-r} 0h${width} A${width} ${width} 0 0 1 ${-r} ${width} Z" stroke-width="${thick*.22}" fill="${color}" fill-opacity="${selected ? .29 : .115}"/>
    <path d="M${-r} 0v${width}" stroke-linecap="round" stroke-width="${thick*.53}"/>
    <path d="M${-r} 0h${width}" opacity=".38" stroke-width="${thick*.4}"/>
  </g>`;
}

function wideOpening(kind, width, thick, selected) {
  const r = width/2;
  const band = `<rect x="${-r}" y="${-thick*.64}" width="${width}" height="${thick*1.28}" fill="${orange}" opacity="${selected ? .28 : .10}"/>`;
  if (kind === 'passage') {
    return band + segment([-r,0],[r,0],orange,thick*.23,`stroke-dasharray="${thick} ${thick*.75}" opacity=".7"`);
  }
  // Two short panels with arrows moving apart, all inside the opening so
  // the symbol cannot cover an adjacent door or project into another room.
  const h = Math.min(thick*.65,r*.17);
  return band + [-1,1].map(sign => `<g transform="scale(${sign} 1)" stroke="${orange}" fill="none" stroke-linejoin="round">
    <path d="M${r*.1} 0H${r*.64}m${-h} ${-h}l${h} ${h}l${-h} ${h}" stroke-width="${h*.52}"/>
    <path d="M${r*.73} 0H${r}" stroke-width="${h*1.15}"/>
  </g>`).join('');
}

function opening(view, door, index, thick, selected, unit, thumbnail=false) {
  const entry = index === 'entry', at = door.at;
  const {wall} = nearest(view.walls, at, entry ? w => w.inward : divider);
  const width = entry ? Math.min(1, length(wall)*.70) : door.width;
  const angle = wallAngle(wall);
  const direction = entry ? Math.sign(wall.inward[1]*(wall.b[0]-wall.a[0]) - wall.inward[0]*(wall.b[1]-wall.a[1])) : door.swing;
  const color = entry ? teal : orange, kind = openingKind(width);
  let graphic = `<g transform="translate(${at}) rotate(${angle})" data-opening="${kind}">
    ${segment([-width/2,0],[width/2,0],'white',thick*2.1)}
    ${kind === 'swing' ? swing(width,door.hinge ?? 1,direction,color,thick,selected) : wideOpening(kind,width,thick,selected)}
    <path d="M${-width/2} ${-thick*.68}v${thick*1.36}M${width/2} ${-thick*.68}v${thick*1.36}" stroke="${color}" stroke-width="${thick*.54}"/>
    ${selected ? `<circle r="${thick}" fill="${color}" stroke="white" stroke-width="${thick*.28}"/>` : ''}
    <rect x="${-width/2}" y="${-thick*1.7}" width="${width}" height="${thick*3.4}" fill="transparent"/>
  </g>`;
  if (entry && !thumbnail) {
    const [nx,ny] = wall.inward;
    const offset = Math.abs(nx)>.5 ? 44 : 34;
    graphic += `<g fill="${teal}" transform="translate(${at}) scale(${unit})">
      <path transform="translate(${-nx*16} ${-ny*16}) rotate(${angle}) scale(1 ${direction})" fill="none" stroke="${teal}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M0 -7V7m-5-5 5 5 5-5"/>
      <text font-weight="600" font-size="12.5" x="${-nx*offset}" y="${-ny*offset+4}">Entry</text>
    </g>`;
  }
  return `<g data-door="${index}" style="cursor:grab">${graphic}</g>`;
}

function label(room, font) {
  const [x,y] = room.at;
  return `<g transform="translate(${x} ${y})" font-size="${font}" paint-order="stroke" stroke="white" stroke-opacity=".91" stroke-width="${font*.26}" stroke-linejoin="round">
    <text fill="#242c28" font-weight="600" y="${-font*.1}">${escape(room.name)}</text>
    <text fill="#626e66" font-size="${font*.85}" y="${font*1.23}">${room.area.toFixed(1)} m²</text>
  </g>`;
}

export function bounds(view) {
  const points = view.plan.walls.flat();
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y};
}

function routeLines(routes,unit) {
  return routes.map(route => `<polyline points="${route.join(' ')}" stroke="#3164ed" stroke-width="${unit*1.8}" stroke-dasharray="${unit*5} ${unit*4}" stroke-linejoin="round" fill="none"/>${dot(route[0],unit*3,'#3164ed')}${dot(route.at(-1),unit*3,'#3164ed')}`).join('');
}

// Reuse the plan, furniture and door symbols throughout playback. Never slide
// diagonally through a room when the optimizer turns onto another wall.
export function doorTransform(walls, at, next, fraction) {
  const {wall} = nearest(walls,at,divider);
  if (fraction && next && nearest(walls,next,divider).wall === wall) {
    at = at.map((x,i) => x + fraction*(next[i]-x));
  }
  return `translate(${at}) rotate(${wallAngle(wall)})`;
}

export function moveDoors(host, view, frame, next, fraction, showRoutes) {
  const paths = host.querySelector('.route-lines');
  // Routes belong to exact optimizer states, not the in-between positions.
  if (showRoutes) {
    fraction = 0;
    if (paths.dataset.frame !== String(frame.step) || frame.restored) {
      paths.innerHTML = routeLines(frame.routes,Number(paths.dataset.unit));
      paths.dataset.frame = frame.restored ? 'best' : frame.step;
    }
  }
  frame.positions.forEach((at,i) => {
    const door = host.querySelector(`[data-door="${i}"] > g`);
    door.setAttribute('transform',doorTransform(view.walls,at,next?.positions[i],fraction));
  });
}

export function projection(view, width, height, options) {
  const {x,y,w,h} = bounds(view);
  const {compare, zoom, pan} = options;
  // Drawing tools and the timeline sit outside the viewport. Reserve space
  // here only for dimensions, the entrance and comparison captions.
  const padX = options.thumbnail ? 42 : width<450 ? 74 : width<660 ? 92 : 112;
  const padY = options.thumbnail ? 42 : compare ? 143 : height<400 ? 88 : 104;
  const fit = Math.max(.01,Math.min((width-padX)/w,(height-padY)/h));
  const scale = fit*zoom, unit = 1/fit;
  const tx = width/2 - (x+w/2)*scale + pan[0] + (options.dimensions ? 10 : 0);
  const ty = height/2 - (y+h/2)*scale + pan[1] + (compare ? 23 : 0);
  return {x,y,w,h,fit,unit,transform:`translate(${tx} ${ty}) scale(${scale})`};
}

// The wall orientation and the entry arrow can change during a drag. Only
// replace the moving symbol, leaving the rest of the SVG and its layers alone.
export function dragOpening(host,view,{door,at}) {
  const world = host.querySelector('.world');
  const symbol = world.querySelector(`[data-door="${door}"]`);
  const spec = {...view.plan.doors[door],at};
  symbol.outerHTML = opening(view,spec,door,Number(world.dataset.thick),true,Number(world.dataset.unit));
}

export function drawing(view, width, height, options) {
  const {plan} = view, {selection,drag} = options;
  const {x,y,w,h,fit,unit,transform} = projection(view,width,height,options);
  const small = width < 600, mobile = width < 450;
  const thick = Math.max(Math.max(w,h)*.008,unit*(options.thumbnail ? 4 : 2.5));
  const font = unit * clamp(fit*.29, mobile ? 9 : small ? 11 : 12, 16);
  const surfaces = view.rooms.map(r => {
    const d = r.triangles.map(t => `M${t.join('L')}Z`).join('');
    const fill = selection?.room === r.id ? '#e6f8d0' : '#fff';
    return `<path data-room="${r.id}" d="${d}" fill="${fill}" stroke="${fill}" stroke-width="${unit*.9}"/>`;
  });
  const lines = view.walls.map(wall => segment(wall.a,wall.b,'#303633',thick*(wall.inward ? 1.52 : 1),'stroke-linecap="square"'));
  const routes = options.routes && !drag ? routeLines(view.routes,unit) : '';
  const door = (spec,index) => opening(view,drag?.door===index ? {...spec,at:drag.at} : spec,index,thick,selection?.door===index,unit,options.thumbnail);
  const showFurniture = plan.furnished && options.furniture;
  const mesh = options.mesh ? view.rooms.flatMap(r => r.triangles).map(t => `<path d="M${t.join('L')}Z" stroke="#566787" stroke-opacity=".42" stroke-width="${unit*.75}" fill="none"/>`).join('') : '';
  const points = options.points && view.traffic?.length ? [view.traffic[0][0],...view.traffic.map(path => path.at(-1))].map(p => dot(p,unit*2.6,'#27366a')).join('') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" text-anchor="middle" font-family="Inter,Roboto,Arial,sans-serif" role="img" aria-label="${escape(plan.name)} floor plan">
    <g class="world" data-unit="${unit}" data-thick="${thick}" transform="${transform}">
      ${options.dimensions ? dimension(x,y,w,0,unit)+dimension(x,y+h,h,-90,unit) : ''}
      <g class="floor-surfaces">${surfaces.join('')}</g>
      ${plan.furnished && !options.mapped && !options.thumbnail ? finishes : ''}
      <g class="field-layer" pointer-events="none">${options.layer || ''}</g>
      ${showFurniture ? `<g opacity="${options.mapped ? .32 : 1}">${furniture}</g>` : ''}
      <g pointer-events="none">${mesh}<g stroke="white" stroke-width="${unit*.9}">${points}</g></g>
      ${lines.join('')}${plan.furnished ? windows : ''}
      ${plan.doors.map(door).join('')}${plan.entrance ? door({at:plan.entrance},'entry') : ''}
      <g pointer-events="none"><g class="route-lines" data-unit="${unit}">${routes}</g>${options.labels ? view.rooms.map(r => label(r,font)).join('') : ''}</g>
      <g class="preview" pointer-events="none"></g>
    </g>
    ${options.mapKey || ''}
  </svg>`;
}

export function obj(plan) {
  const vertices = [...new Set(plan.walls.flat().map(p => p.join(' 0 ')))];
  const lines = plan.walls.map(w => `l ${w.map(p => vertices.indexOf(p.join(' 0 '))+1).join(' ')}`);
  return [...vertices.map(v => `v ${v}`), ...lines].join('\n')+'\n';
}
