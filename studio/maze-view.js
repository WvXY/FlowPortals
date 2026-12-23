import {bounds,clamp,escape} from './plan.js';
import {directions,shortest,trace} from './maze-graph.js';
import {studyLayers} from './lab-overlay.js';

export function projection(view,width,height,{zoom,pan}) {
  const {x,y,w,h} = bounds(view);
  const fit = Math.min((width-48)/w,(height-48)/h);
  const scale = Math.max(.001,fit*zoom);
  return ([u,v]) => [width/2+pan[0]+scale*(u-x-w/2), height/2+pan[1]+scale*(v-y-h/2)];
}

const arrows = {up:'↑',down:'↓',left:'←',right:'→'};
const colors = ['#29423a','#283d38','#263b36','#293f39','#243b34'];
const lime = '#c1f675', gold = '#ffb75a';

// The exported SVG and the live board share a renderer. A clean puzzle export
// always places the marker back at the start and omits the player's history.
export function drawMaze(maze,view,width,height,{mode='play',zoom=1,pan=[0,0],path=[maze.start],
    showMesh=true,trail=true,solution=false,print=false,study=null}) {
  const {mesh,start,goal,open} = study?.model.world ?? maze;
  const project = projection(view,width,height,{zoom,pan});
  const point = v => project(v).map(n => +n.toFixed(3));
  const center = i => point(mesh.cells[i].center);
  const at = path.at(-1), playing = !study && mode==='play' && !print && at!==goal;
  const moves = new Map(Object.entries(playing ? directions(maze,at) : {}).map(([k,v]) => [v,k]));
  const seen = new Set(trail ? path : []);
  const size = clamp(Math.min(width,height)*.017,7,13);
  const overlay = study && studyLayers(study,point,size,print);
  const walls = {solid:[],maze:[],open:[],door:[]}, hits = [];
  const tiles = mesh.cells.map(({vertices},i) => {
    const tint = overlay ? overlay.colors[i] : moves.has(i) ? '#4b6847' : i===at ? '#547540' : i===goal ? '#705130' : seen.has(i) ? '#24504a' : colors[showMesh ? i%colors.length : 0];
    return `<polygon data-cell="${i}" ${moves.has(i) ? `data-move="${i}"` : ''} points="${vertices.map(point).join(' ')}" fill="${tint}" stroke="${tint}" stroke-width=".8"/>`;
  });
  for (const e of mesh.edges) {
    const line = `M${point(e.a)}L${point(e.b)}`;
    const kind = e.kind==='wall' ? 'solid' : e.kind==='door' ? 'door' : open.has(e.id) ? 'open' : 'maze';
    walls[kind].push(line);
    if (!overlay && mode==='walls' && e.kind==='free') hits.push(`<path data-edge="${e.id}" d="${line}" stroke="#fff" stroke-width="15" stroke-opacity="0" pointer-events="stroke"/>`);
  }
  function strokes(kind,color,line,attrs='') {
    if (!walls[kind].length) return '';
    return `<path d="${walls[kind].join('')}" fill="none" stroke="${color}" stroke-width="${line}" ${attrs}/>`;
  }
  function route(ids,color,dashed) {
    if (ids.length<2) return '';
    return `<polyline fill="none" stroke="${color}" stroke-width="${dashed ? 3 : 2.4}" ${dashed?'stroke-dasharray="5 6"':'opacity=".8"'} points="${trace(mesh,ids).map(point).join(' ')}"/>`;
  }
  const marker = (i,graphic) => `<g transform="translate(${center(i)})">${graphic}</g>`;
  const dot = (r,c,attrs='') => `<circle r="${r}" fill="${c}" ${attrs}/>`;
  const hints = [...moves].map(([i,dir]) => marker(i,`${dot(size*.91,'#1e3429',`stroke="${lime}" stroke-width="1.4"`)}<text text-anchor="middle" y="${size*.44}" font-size="${size*1.42}" font-weight="bold" fill="${lime}">${arrows[dir]}</text>`));
  const wallWeight = clamp(Math.min(width,height)*.005,2.6,5);
  return `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escape(view.plan.name)} ${study?.model.kind ?? 'maze'}, ${mesh.cells.length} triangles">
    ${print ? '<rect width="100%" height="100%" fill="#15221f"/>' : ''}
    ${tiles.join('')}
    <g pointer-events="none" stroke-linejoin="round" stroke-linecap="round">
      ${showMesh || (!overlay && mode==='walls') ? strokes('open',overlay?'#142d2b':'#71978a',1,'opacity=".6" stroke-dasharray="3 4"') : ''}
      ${strokes('door','#59dbc8',wallWeight*.9,'stroke-dasharray="2 5"')}
      ${strokes('solid','#eff6e7',wallWeight*1.45)}
      ${strokes('maze','#abc1b8',wallWeight)}
      ${overlay ? overlay.lines : `
      ${trail ? route(path,'#57dfcc',false) : ''}
      ${solution ? route(shortest(maze,at),gold,true) : ''}
      ${at!==start ? marker(start,dot(size*.68,'none',`stroke="${lime}" stroke-width="2.2"`)) : ''}
      ${hints.join('')}
      ${marker(goal,`${dot(size*1.8,gold,'opacity=".15"')}${dot(size*1.12,gold,'stroke="#332918" stroke-width="2"')}<g transform="scale(${size/10})"><path stroke="#442804" stroke-width="1.8" d="M-3.5 6V-6"/><path d="M-3.5-6H6L3-2.5 6 1h-9.5Z" fill="#442804"/></g>`)}
      ${marker(at,`${dot(size*1.85,lime,'opacity=".18"')}${dot(size,lime,'stroke="#142017" stroke-width="2.5"')}${dot(size*.35,'#25411a')}`)}
      `}
    </g>
    ${overlay ? overlay.controls : hits.join('')}
  </svg>`;
}
