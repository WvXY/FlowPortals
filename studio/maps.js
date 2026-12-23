import {computeField} from './fields.js';
import {clamp} from './plan.js';

const $ = id => document.getElementById(id);
const modes = {
  none:{note:'Choose Heatmap, Gradient or Detour above the plan to explore walking patterns.'},
  heat:{name:'Traffic', palette:['#eff5ff','#75d6f4','#ffe568','#ff762f','#d30951'],
    note:'Warm colors show concentrated walking routes, not simulated crowds. Playback previews up to 10 trips.'},
  gradient:{name:'Entry distance', palette:['#dbffeb','#49dfc1','#43b7ec','#5979ed','#6936b3'],
    note:'Estimated walk to the entrance, through doors. Arrows follow the shortest grid path back.'},
  detour:{name:'Extra walk', palette:['#e8fcfb','#61d8c6','#ffe472','#ff9756','#c6376e'],
    note:'Extra distance to the entrance compared with the same grid without walls. Warm colors mean a longer detour.'},
};

export function sharedPeak(fields) {
  const peak = Math.max(...fields.map(f => f.peak));
  return fields[0].mode==='heat' ? peak : Math.max(.1,Math.ceil(peak*10)/10);
}

const palettes = Object.fromEntries(Object.entries(modes).filter(([,m]) => m.palette).map(([key,m]) =>
  [key, m.palette.map(hex => hex.slice(1).match(/../g).map(x => parseInt(x,16)))]));

// The display reuses the same pixel buffer; tests can request a fresh one.
export function colorize({mode,values},peak,pixels = new Uint8ClampedArray(values.length*4)) {
  const colors = palettes[mode], heat = mode==='heat';
  for (let i=0;i<values.length;i++) {
    const value = values[i];
    if (!Number.isFinite(value)) { pixels.fill(0,4*i,4*i+4); continue; }
    const t = peak ? clamp(value/peak,0,1) : 0;
    const s = (heat ? Math.sqrt(t) : t)*(colors.length-1);
    const a = Math.min(colors.length-2,Math.floor(s));
    const start = colors[a], end = colors[a+1];
    for (let k=0;k<3;k++) pixels[4*i+k] = start[k]+(end[k]-start[k])*(s-a);
    pixels[4*i+3] = 255;
  }
  return pixels;
}

function arrows({grid,toward}) {
  if (!toward) return '';
  const {cols,rows,cellX,cellY,dx,dy} = grid;
  const size = Math.min(dx,dy);
  let marks = '';
  for (let row=4;row<rows;row+=9) for (let col=4;col<cols;col+=9) {
    const i = row*cols+col, j = toward[i];
    if (j<0 || grid.links[i]!==255) continue;
    const angle = Math.atan2(cellY(j)-cellY(i),cellX(j)-cellX(i))*180/Math.PI;
    marks += `<path d="M-1.45 0H1.45M.28 -1.07 1.45 0 .28 1.07" transform="translate(${cellX(i)} ${cellY(i)}) rotate(${angle}) scale(${size})"/>`;
  }
  return `<g stroke="#242147" stroke-width=".39" opacity=".7" fill="none" stroke-linecap="round" stroke-linejoin="round">${marks}</g>`;
}

// Keep one raster surface per visible plan. PNG encoding is only needed
// when the user exports a standalone SVG, never in the animation loop.
function surfaceFor(group,grid) {
  const foreign = document.createElementNS(group.namespaceURI,'foreignObject');
  foreign.setAttribute('width',grid.cols);
  foreign.setAttribute('height',grid.rows);
  foreign.setAttribute('transform',`translate(${grid.x} ${grid.y}) scale(${grid.dx} ${grid.dy})`);
  const canvas = document.createElement('canvas');
  canvas.width = grid.cols;
  canvas.height = grid.rows;
  canvas.style.display = 'block';
  foreign.append(canvas);
  const directions = document.createElementNS(group.namespaceURI,'g');
  group.replaceChildren(foreign,directions);
  const context = canvas.getContext('2d');
  const image = context.createImageData(grid.cols,grid.rows);
  return {group,canvas,context,image,directions};
}

function paint(surface,field,peak) {
  colorize(field,peak,surface.image.data);
  surface.context.putImageData(surface.image,0,0);
  surface.field = field;
  surface.peak = peak;
  surface.directions.innerHTML = arrows(field);
}

// Gallery thumbnails are static, unlike the live canvas used during search.
export function previewLayer(view,mode) {
  const field = computeField(view,mode);
  const {x,y,w,h,cols,rows} = field.grid;
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const pixels = colorize(field,sharedPeak([field]));
  canvas.getContext('2d').putImageData(new ImageData(pixels,cols,rows),0,0);
  return `<image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none" opacity=".8" href="${canvas.toDataURL()}"/>`;
}

function legend(field,peak,preview) {
  if (field.mode==='heat') {
    const n = field.trips;
    return [`${preview ? 'Preview' : 'Traffic'} · ${n} ${n===1 ? 'trip' : 'trips'}`, 'Low → High'];
  }
  return [modes[field.mode].name,`0 – ${peak.toFixed(1)} m`];
}

export class MapLayers {
  constructor(redraw) {
    this.mode = 'none';
    this.surfaces = [];
    const menu = $('map-menu');
    const toggle = open => {
      menu.hidden = !open;
      $('maps').setAttribute('aria-expanded',open);
    };
    $('maps').onclick = () => toggle(menu.hidden);
    $('close-maps').onclick = () => toggle(false);
    document.addEventListener('pointerdown',e => {
      if (!e.target.closest('#map-tools')) toggle(false);
    });
    document.addEventListener('keydown',e => {
      if (!menu.hidden && e.key==='Escape') { toggle(false); $('maps').focus(); e.stopPropagation(); }
    });
    $('map-tools').addEventListener('focusout',e => {
      if (e.relatedTarget && !$('map-tools').contains(e.relatedTarget)) toggle(false);
    });
    for (const button of document.querySelectorAll('[data-map]')) {
      const mode = button.dataset.map;
      if (mode!=='none') button.querySelector('em').style.background = `linear-gradient(135deg,${modes[mode].palette})`;
      button.onclick = () => {
        this.mode = mode;
        toggle(false);
        redraw();
      };
    }
    const opacity = $('map-opacity');
    const setPercent = () => {
      opacity.style.setProperty('--percent',`${(opacity.value-10)/.9}%`);
      $('opacity-number').textContent = `${opacity.value}%`;
    };
    setPercent();
    opacity.oninput = () => { setPercent(); this.styleLayers(); };
    $('arrows').onchange = () => this.styleLayers();
    $('drawing').addEventListener('pointermove',e => this.inspect(e));
    $('drawing').addEventListener('pointerleave',() => $('map-value').hidden = true);
  }

  active(view) { return this.mode!=='none' && !!view.metrics; }

  styleLayers() {
    for (const {canvas,directions} of this.surfaces) {
      canvas.style.opacity = $('map-opacity').valueAsNumber/100;
      directions.style.display = $('arrows').checked ? '' : 'none';
    }
  }

  updateControls(view,drag) {
    const available = !!view.metrics, active = this.active(view);
    document.querySelector('.key').hidden = active;
    $('map-legend').hidden = !active || drag;
    $('map-settings').hidden = !active;
    $('arrow-control').hidden = this.mode==='heat';
    $('map-note').textContent = available ? modes[this.mode].note : view.message;
    for (const button of document.querySelectorAll('[data-map]')) {
      button.disabled = !available && button.dataset.map!=='none';
      button.setAttribute('aria-pressed',button.dataset.map===(available ? this.mode : 'none'));
    }
  }

  render(views,frame=null,drag=false) {
    if (!frame || this.controlView !== views[0] || this.controlMode !== this.mode) {
      this.updateControls(views[0],drag);
      this.controlView = views[0];
      this.controlMode = this.mode;
    }
    if (!this.active(views[0]) || drag) {
      this.cache = null;
      this.surfaces = [];
      $('map-value').hidden = true;
      return;
    }
    const key = [this.mode,frame,...views.flatMap(v => [v,v.traffic])];
    if (!this.cache || key.length!==this.cache.key.length || key.some((v,i) => v!==this.cache.key[i])) {
      const fields = views.map(view => computeField(view,this.mode,frame));
      const peak = sharedPeak(fields);
      const [name,scale] = legend(fields[0],peak,!!frame);
      if (this.cache?.name !== name) $('map-name').textContent = name;
      if (this.cache?.scale !== scale) $('map-max').textContent = scale;
      this.cache = {key,fields,peak,name,scale};
      $('color-scale').style.background = `linear-gradient(90deg,${modes[this.mode].palette})`;
      $('map-value').hidden = true;
    }
    const {fields,peak} = this.cache;
    const groups = document.querySelectorAll('#drawing .field-layer');
    this.surfaces.length = groups.length;
    groups.forEach((group,i) => {
      if (this.surfaces[i]?.group !== group) this.surfaces[i] = surfaceFor(group,fields[i].grid);
      const surface = this.surfaces[i];
      if (surface.field !== fields[i] || surface.peak !== peak) paint(surface,fields[i],peak);
    });
    this.styleLayers();
  }

  inspect(e) {
    const tip = $('map-value');
    tip.hidden = true;
    const sheet = e.target.closest('.sheet');
    if (!this.cache || !sheet || e.buttons || e.pointerType==='touch') return;
    const field = this.cache.fields[sheet.previousElementSibling ? 1 : 0];
    const {grid,values,mode} = field;
    const matrix = sheet.querySelector('.world').getScreenCTM();
    const p = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    const col = Math.floor((p.x-grid.x)/grid.dx), row = Math.floor((p.y-grid.y)/grid.dy);
    if (col<0 || col>=grid.cols || row<0 || row>=grid.rows) return;
    const value = values[row*grid.cols+col];
    if (!Number.isFinite(value)) return;
    const rect = $('workspace').getBoundingClientRect();
    tip.textContent = mode==='heat' ? `${Math.round(100*value/(this.cache.peak||1))}% of peak density` : `≈ ${value.toFixed(2)} m ${mode==='gradient' ? 'to entry' : 'extra'}`;
    tip.hidden = false;
    tip.style.left = `${clamp(e.clientX-rect.left+14,4,rect.width-tip.offsetWidth-5)}px`;
    tip.style.top = `${Math.max(4,e.clientY-rect.top-40)}px`;
  }

  exportOptions() {
    if (!this.cache) return {};
    const {name,scale} = this.cache;
    const {canvas,field} = this.surfaces.at(-1);
    const {x,y,w,h} = field.grid;
    const raster = `<image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none" opacity="${canvas.style.opacity}" href="${canvas.toDataURL()}"/>`;
    const layer = raster + ($('arrows').checked ? arrows(field) : '');
    const colors = modes[this.mode].palette;
    const stops = colors.map((c,i) => `<stop offset="${i/(colors.length-1)}" stop-color="${c}"/>`).join('');
    const mapKey = `<g transform="translate(750 1064)">
      <linearGradient id="legend">${stops}</linearGradient>
      <text y="-7" font-size="16" fill="#303349">${name} · ${scale}</text>
      <rect x="-145" width="290" height="8" rx="4" fill="url(#legend)"/></g>`;
    return {mapped:true,layer,mapKey};
  }
}
