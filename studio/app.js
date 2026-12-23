import {icon, renderIcons} from './icons.js';
import {blank, maple} from './house.js';
import {clamp, clearEntry, dragOpening, drawing, escape, highlight, nearest, obj, openingAt, openingKind, partition, projection, roomAt} from './plan.js';
import {request, results, csv, tripHistogram} from './search.js';
import {Playback} from './playback.js';
import {optimizerName, setupTuning} from './tuning.js';
import {MapLayers} from './maps.js';
import {showExamples} from './examples.js';
import {setupMaze} from './maze.js';

renderIcons();

const $ = id => document.getElementById(id);
const all = selector => document.querySelectorAll(selector);
const host = $('drawing'), modal = $('modal'), form = $('options');
const undo = [], redo = [];
const camera = {zoom:1, pan:[0,0]};
const maps = new MapLayers(draw);
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('run-key').textContent = '⌘ ↵';

function focusCanvas(enabled) {
  document.body.classList.toggle('focused',enabled);
  $('focus').setAttribute('aria-pressed',enabled);
  $('focus').title = enabled ? 'Show inspector' : 'Hide inspector';
  $('focus').setAttribute('aria-label',$('focus').title);
  $('map-menu').hidden = true;
  $('maps').setAttribute('aria-expanded',false);
}
$('focus').onclick = () => focusCanvas(!document.body.classList.contains('focused'));
matchMedia('(max-width: 900px)').addEventListener('change',() => focusCanvas(false));
let current, comparison, player, comparing = false, busy = false;
let tool = 'select', selection, gesture, vertical = true, toastTimer;

function notify(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => $('toast').hidden = true, 4200);
}

function dialog(title, body) {
  modal.innerHTML = `<div class="row"><h2 id="modal-heading">${title}</h2><button class="square" aria-label="Close" data-action="close">${icon('x')}</button></div>${body}`;
  modal.showModal();
  modal.querySelector('input')?.select();
}

function failure(error) {
  if (error.name === 'AbortError') return;
  if (modal.open) modal.close();
  const message = error instanceof TypeError ? 'Could not reach FlowPortals. Check your connection and try again.' : error.message;
  dialog('Cannot complete that action', `<p>${escape(message)}</p><button class="wide outline" data-action="close">Close</button>`);
}

const settings = setupTuning(form, resample => {
  comparison = null;
  if (resample) refreshSamples();
});

function displayOptions() {
  return Object.fromEntries([...all('#display input')].map(el => [el.id,el.checked]));
}

function draw() {
  if (!current || $('studio-main').hidden) return;
  const items = comparing ? [comparison.before, comparison.after] : [current];
  const options = {...displayOptions(), ...camera, compare:comparing, selection, drag:gesture?.drag, mapped:maps.active(current)};
  const sheets = host.querySelectorAll('.sheet');
  if (sheets.length !== items.length) host.innerHTML = '<div class="sheet"></div>'.repeat(items.length);
  items.forEach((item,i) => {
    const sheet = host.children[i];
    const title = comparing ? `<div class="sheet-title">${i ? 'Optimized' : 'Original'}<strong>${item.metrics.score.toFixed(3)}</strong></div>` : '';
    sheet.innerHTML = title + drawing(item, sheet.clientWidth, sheet.clientHeight, options);
  });
  if (player) player.paint(true);
  else maps.render(items,null,!!options.drag);
  $('route-key').hidden = !options.routes || !current.routes.length;
  updateZoom();
}

function updateZoom() {
  $('percent').textContent = `${Math.round(camera.zoom*100)}%`;
  $('minus').disabled = camera.zoom <= .5;
  $('plus').disabled = camera.zoom >= 4;
}

new ResizeObserver(draw).observe(host);
$('display').onchange = draw;

// A camera change doesn't affect walls, maps or labels. Update the world
// transform once per paint, even when several pointer events arrive together.
let cameraFrame;
function moveCamera() {
  if (cameraFrame || !current) return;
  cameraFrame = requestAnimationFrame(() => {
    cameraFrame = null;
    const options = {...camera, compare:comparing, dimensions:$('dimensions').checked, mapped:maps.active(current)};
    for (const sheet of host.children) {
      const {transform} = projection(current,sheet.clientWidth,sheet.clientHeight,options);
      sheet.querySelector('.world').setAttribute('transform',transform);
    }
    updateZoom();
  });
}
function resetCamera() { camera.zoom = 1; camera.pan = [0,0]; }
function fit() { resetCamera(); moveCamera(); }
function zoom(factor, anchor=[0,0]) {
  const next = clamp(camera.zoom*factor,.5,4);
  camera.pan = camera.pan.map((x,i) => anchor[i] + (x-anchor[i])*next/camera.zoom);
  camera.zoom = next;
  moveCamera();
}
$('plus').onclick = () => zoom(1.2);
$('minus').onclick = () => zoom(1/1.2);
$('percent').onclick = $('fit').onclick = fit;
host.addEventListener('wheel', e => {
  if (!current || (innerWidth <= 900 && !e.ctrlKey)) return;
  e.preventDefault();
  const rect = e.target.closest('.sheet').getBoundingClientRect();
  zoom(Math.exp(-e.deltaY*.0015), [e.clientX-rect.left-rect.width/2,e.clientY-rect.top-rect.height/2]);
}, {passive:false});

function save() {
  try { localStorage.setItem('flowportals.plan', JSON.stringify(current.plan)); }
  catch { notify('Browser storage unavailable. Export JSON to save your edits.'); }
}

function updateBaseline() {
  const {metrics,traffic} = current;
  $('baseline').hidden = !metrics;
  if (!metrics) return;
  $('base-score').textContent = metrics.score.toFixed(3);
  $('base-walk').textContent = `${metrics.walk.toFixed(2)} m`;
  $('base-access').textContent = `${metrics.access.toFixed(2)} m`;
  $('distribution').innerHTML = tripHistogram(traffic);
}

function render() {
  const {rooms,plan,message} = current;
  updateBaseline();
  $('room-unit').textContent = rooms.length===1 ? 'room' : 'rooms';
  $('door-unit').textContent = plan.doors.length===1 ? 'door' : 'doors';
  $('name').textContent = plan.name;
  $('rooms').textContent = rooms.length;
  $('doors').textContent = plan.doors.length;
  $('area').innerHTML = `${Number(rooms.reduce((a,r) => a+r.area,0).toFixed(1))}<small> m²</small>`;
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  $('run').disabled = !!message;
  $('door-goal').disabled = !plan.doors.length;
  $('issue').hidden = !message;
  $('issue').querySelector('p').textContent = message;
  $('connect').hidden = rooms.length < 2;
  $('furniture').parentElement.hidden = !plan.furnished;
  $('routes').parentElement.hidden = !!message;
  $('points').parentElement.hidden = !!message;
  document.body.classList.toggle('comparing',comparing);
  document.body.classList.toggle('playing',!!player);
  $('playback').hidden = $('transport').hidden = !player;
  for (const id of ['project','import','export','help','new-plan','examples']) $(id).disabled = !!player;
  $('compare').disabled = !!player && !player.result;
  $('maze-tab').disabled = !!player;
  $('results').hidden = !comparing;
  $('editor').setAttribute('aria-pressed', !comparing);
  $('compare').setAttribute('aria-pressed', comparing);
  $('export-label').textContent = comparing ? 'Optimized plan' : 'Current plan';
  document.querySelector('[data-export="csv"]').hidden = !comparing;
  if (comparing) $('results').innerHTML = results(comparison);
  inspector();
  draw();
}

function setLayers(layers) {
  if (!layers) return;
  const {map,...checks} = layers;
  maps.mode = map;
  for (const [id,checked] of Object.entries(checks)) $(id).checked = checked;
}

// Only the gallery changes visualization layers as part of a plan change.
// Ordinary edits should never revert the user's display preferences on undo.
function historyEntry(withLayers) {
  return {view:current, layers:withLayers && {map:maps.mode,...displayOptions()}};
}

function remember(view, reset=false, layers) {
  if (current) {
    undo.push(historyEntry(layers));
    if (undo.length > 50) undo.shift();
  }
  redo.length = 0;
  comparison = null;
  comparing = false;
  current = view;
  setLayers(layers);
  selection = null;
  if (reset) { focusCanvas(false); setTool('select',false); resetCamera(); }
  save();
  render();
}

function restore(from,to) {
  if (busy || comparing || !from.length) return;
  const {view,layers} = from.pop();
  to.push(historyEntry(layers));
  current = view;
  setLayers(layers);
  comparison = null;
  setTool('select',false);
  resetCamera(); save(); render(); refreshSamples();
}
$('undo').onclick = () => restore(undo, redo);
$('redo').onclick = () => restore(redo, undo);

async function load(path, data, reset=false, layers) {
  if (busy) return false;
  busy = true;
  try {
    const view = await request(path,{...data, settings:form.checkValidity() ? settings() : {}});
    remember(view,reset,layers);
    return true;
  } catch (e) { failure(e); return false; }
  finally { busy = false; }
}

// An edit is committed only once the engine accepts it; failed edits leave undo intact.
function edit(change,connect=false) {
  const plan = structuredClone(current.plan);
  change(plan);
  return load('prepare', {plan,connect});
}
$('connect').onclick = () => load('prepare',{plan:current.plan,connect:true});

async function refreshSamples() {
  if (!current || !form.checkValidity()) return;
  const source = current, opts = settings();
  comparison = null;
  try {
    const view = await request('prepare',{plan:source.plan,settings:opts});
    const latest = settings();
    if (source === current && opts.samples === latest.samples && opts.seed === latest.seed) {
      current.routes = view.routes;
      current.traffic = view.traffic;
      current.metrics = view.metrics;
      updateBaseline();
      draw();
    }
  } catch (e) { if (current === source) failure(e); }
}

function showComparison(value) {
  if (busy || !current || comparing === value) return;
  if (value && !comparison) {
    if (current.message) return notify(current.message);
    dialog('Compare door placements', `<p>Run <strong>${optimizerName(settings().method)}</strong> to compare the two plans on the same walking trips. Your plan stays unchanged until you apply the result.</p>
      <button class="primary" data-action="run">${icon('stars')} Optimize &amp; compare</button>
      <button class="wide outline" data-action="optimizer">Choose optimizer</button>`);
    return;
  }
  comparing = value;
  focusCanvas(false);
  setTool('select',false);
  resetCamera(); render();
  document.querySelector('aside').scrollTop = 0;
  $('workspace').scrollIntoView({block:'nearest'});
}
const lab = setupMaze({current:() => current,dialog,failure,applyPlan:async plan => {
  // Revalidate the fitted plan in the active editor engine, using its normal
  // undo history. Lab metrics are never passed off as walking-flow scores.
  if (!await load('prepare',{plan},true)) return;
  exitMaze();
  notify('Fitted doors applied. Undo restores your previous plan.');
}});
function openLab(goal) {
  if (busy || player || lab.active) return;
  closeMenus();
  focusCanvas(false);
  lab.enter(goal);
  if (!location.hash || location.hash==='#maze') history.replaceState(null,'','#navmesh');
}
$('maze-tab').onclick = () => openLab();
$('door-goal').onchange = e => {
  const goal=e.target.value;
  e.target.value='flow';
  if (goal!=='flow') openLab(goal);
};
function exitMaze() {
  if (!lab.active) return;
  lab.leave();
  if (location.hash==='#navmesh') history.replaceState(null,'',location.pathname+location.search);
  if (current) render();
}
$('compare').onclick = () => { exitMaze(); player ? player.close(true) : showComparison(true); };
$('editor').onclick = () => { exitMaze(); player ? player.close(false) : showComparison(false); };

function startPlayback(replay) {
  if (busy || !current?.metrics) return;
  closeMenus();
  focusCanvas(false);
  comparing = false;
  setTool('select',false);
  busy = true;
  player = new Playback(current, replay?.settings ?? settings(), replay, maps, (result,compare,error) => {
    player = null;
    busy = false;
    gesture = null;
    host.style.cursor = '';
    if (result) comparison = result;
    if (compare) showComparison(true);
    else render();
    if (error) failure(error);
  });
  resetCamera(); render();
  document.querySelector('aside').scrollTop = 0;
  $('workspace').scrollIntoView({block:'nearest'});
  player.start();
}
form.onsubmit = e => { e.preventDefault(); startPlayback(); };

function toolCursor() { return tool==='pan' ? 'grab' : tool==='select' ? '' : 'crosshair'; }

function setTool(next,redraw=true) {
  tool = next;
  $('workspace').dataset.mode = tool;
  selection = null;
  gesture = null;
  for (const button of all('[data-tool]')) button.setAttribute('aria-pressed',button.dataset.tool === next);
  const instructions = {
    wall: 'Click a room to split it. A door is added automatically.',
    door: 'Click a shared wall to add a door.',
    entrance: 'Click an exterior wall to move the entrance.',
    erase: 'Click a door or an interior wall to remove it.',
  };
  $('instruction').hidden = tool === 'select' || tool === 'pan';
  $('hint').textContent = instructions[next] || '';
  $('rotate').hidden = tool !== 'wall';
  host.style.cursor = toolCursor();
  if (redraw) { inspector(); draw(); }
}

function inspector() {
  const panel = $('selection');
  panel.hidden = !selection;
  if (!selection) return;
  if (document.body.classList.contains('focused')) focusCanvas(false);
  document.querySelector('aside').scrollTop = 0;
  const close = `<button class="square" data-action="deselect" aria-label="Deselect">${icon('x')}</button>`;
  if (selection.room !== undefined) {
    const room = current.rooms.find(r => r.id === selection.room);
    panel.innerHTML = `<div class="row"><h2>Room · ${room.area.toFixed(1)} m²</h2>${close}</div>
      <form><input aria-label="Room name" name="label" maxlength="40" required value="${escape(room.name)}"><button class="outline">Rename</button></form>`;
    panel.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const name = e.target.elements.label.value;
      edit(plan => plan.labels[current.rooms.indexOf(room)].name = name);
    };
  } else if (selection.door === 'entry') {
    panel.innerHTML = `<div class="row"><h2>Entrance</h2>${close}</div><p>Drag along an outside wall. The entrance stays fixed during optimization.</p>`;
  } else {
    const i = selection.door, door = current.plan.doors[i];
    const kind = openingKind(door.width);
    const label = {swing:'Swing door',sliding:'Sliding door',passage:'Open passage'}[kind];
    const controls = kind === 'swing'
      ? '<button class="outline" data-action="swing">Flip swing</button><button class="outline" data-action="hinge">Flip hinge</button>'
      : '<p>Symbol based on width</p>';
    panel.innerHTML = `<div class="row"><h2>${label} ${i+1}</h2>${close}</div>
      <label class="row">Width (m)<input id="door-width" type="number" min="0.05" max="100" step="any" required value="${Number(door.width.toFixed(8))}"></label>
      <div class="row">${controls}
        <button class="square danger" data-action="delete" aria-label="Delete ${label.toLowerCase()}">${icon('trash')}</button></div><p>Drag along a shared wall to reposition.</p>`;
    $('door-width').onchange = e => { if (e.target.reportValidity()) changeDoor('width',e.target.valueAsNumber); };
  }
}
async function changeDoor(key,value) {
  const index = selection.door;
  if (await edit(plan => plan.doors[index][key] = value ?? -plan.doors[index][key])) {
    selection = {door:index}; inspector(); draw();
  } else inspector();
}
function removeDoor(i) { return edit(plan => plan.doors.splice(i,1)); }

function coordinates(e) {
  const matrix = host.querySelector('.world').getScreenCTM();
  const {x,y} = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
  return [x,y];
}
function doorIndex(e) {
  const index = e.target.closest('[data-door]')?.dataset.door;
  if (index !== undefined) return index === 'entry' ? index : Number(index);
}
function nearestPartition(p) {
  const match = nearest(current.walls,p,w => !w.inward);
  return match && match.gap*host.querySelector('.world').getScreenCTM().a < 18 ? match.wall : null;
}
function preview(p) {
  const layer = host.querySelector('.preview');
  let shape = '';
  if (tool === 'wall') {
    const line = partition(current,p,vertical);
    if (line) {
      shape = highlight(...line);
      const cross = partition(current,p,!vertical);
      if (cross) {
        const k = vertical ? 0 : 1;
        const spans = cross.map(end => Math.abs(end[k]-line[0][k]).toFixed(1)+' m');
        $('hint').textContent = `${vertical ? 'Left / right' : 'Top / bottom'}: ${spans.join(' / ')} · Click to split`;
      }
    } else $('hint').textContent = 'Click inside a room to split it.';
  } else if (tool === 'erase') {
    const wall = nearestPartition(p);
    if (wall) shape = highlight(wall.a,wall.b,'#d33a55');
  } else if (tool !== 'select') {
    const entry = tool === 'entrance', match = openingAt(current,p,entry);
    if (match) shape = `<circle cx="${match.at[0]}" cy="${match.at[1]}" r=".18" fill="${entry ? '#00896e' : '#ec6928'}" stroke="white" stroke-width=".04"/>`;
  }
  layer.innerHTML = shape;
}
$('rotate').onclick = () => { vertical = !vertical; $('hint').textContent = `Click to add a ${vertical ? 'vertical' : 'horizontal'} wall.`; };

async function place(p,index) {
  if (tool === 'wall') {
    const line = partition(current,p,vertical);
    if (!line) return notify('Choose a point inside a room, away from the wall.');
    await edit(plan => {
      clearEntry(plan,line);
      plan.walls.push(line);
      plan.furnished = false;
      // Re-center labels when a partition would cut through their text.
      const wall = {a:line[0], b:line[1]};
      plan.labels = plan.labels.filter(l => !/^Room \d+$/.test(l.name) && nearest([wall],l.at).gap > .7);
    }, true);
  } else if (tool === 'erase') {
    if (Number.isInteger(index)) return removeDoor(index);
    const wall = nearestPartition(p);
    if (!wall) return notify('Choose an interior wall or a movable door.');
    await edit(plan => {
      plan.walls.splice(current.walls.indexOf(wall),1);
      plan.labels = plan.labels.filter(l => !/^Room \d+$/.test(l.name));
      plan.doors = plan.doors.filter(d => nearest([wall],d.at).gap > .001);
      plan.furnished = false;
    },true);
  } else {
    const entry = tool === 'entrance', match = openingAt(current,p,entry);
    if (!match || match.gap * host.querySelector('.world').getScreenCTM().a > 40) return notify(entry ? 'Choose an exterior wall.' : 'Choose a shared wall longer than 0.9 m.');
    if (await edit(plan => {
      if (entry) plan.entrance = match.at;
      else plan.doors.push({at:match.at,width:.9});
    })) setTool('select');
  }
}

host.onpointerdown = e => {
  if (!current || (busy && !player) || gesture || !e.isPrimary || e.button > 1) return;
  const index = doorIndex(e);
  const pan = comparing || !!player || tool==='pan' || e.button === 1;
  gesture = {x:e.clientX,y:e.clientY, pan:[...camera.pan], index, start:coordinates(e), onlyPan:pan};
  host.setPointerCapture(e.pointerId);
};
host.onpointermove = e => {
  if (!current || !e.isPrimary || (busy && !player)) return;
  if (!gesture) {
    if (!comparing && tool !== 'select' && tool !== 'pan') preview(coordinates(e));
    return;
  }
  const g = gesture, dx = e.clientX-g.x, dy = e.clientY-g.y;
  if (Math.hypot(dx,dy) < 4 && !g.moved) return;
  g.moved = true;
  if (!g.onlyPan && tool === 'select' && g.index !== undefined) {
    const entry = g.index === 'entry', door = current.plan.doors[g.index];
    const match = openingAt(current,coordinates(e),entry,door?.width,door?.at);
    if (!match) return;
    const first = !g.drag;
    g.drag = {door:g.index,at:match.at};
    if (first) draw(); // hide route/map overlays until the edit is evaluated
    else dragOpening(host,current,g.drag);
  } else if (g.onlyPan || tool === 'select') {
    camera.pan = [g.pan[0]+dx,g.pan[1]+dy];
    host.style.cursor = 'grabbing';
    moveCamera();
  } else preview(coordinates(e));
};
host.onpointerup = async e => {
  if (!gesture || !e.isPrimary) return;
  const g = gesture;
  gesture = null;
  host.style.cursor = toolCursor();
  if (g.onlyPan) return;
  if (g.drag) {
    const applied = await edit(plan => {
      if (g.index === 'entry') plan.entrance = g.drag.at;
      else plan.doors[g.index].at = g.drag.at;
    });
    if (!applied) draw();
    return;
  }
  if (tool !== 'select') {
    host.querySelector('.preview').innerHTML = '';
    return place(coordinates(e),g.index);
  }
  if (g.moved) return;
  const room = roomAt(current,g.start);
  selection = g.index !== undefined ? {door:g.index} : room && {room:room.id};
  inspector(); draw();
};
host.onpointercancel = () => { gesture = null; host.style.cursor = toolCursor(); draw(); };
host.onpointerleave = () => {
  if (gesture || !current) return;
  host.querySelector('.preview').innerHTML = '';
  if (tool === 'wall') $('hint').textContent = `Click to add a ${vertical ? 'vertical' : 'horizontal'} wall and door.`;
};

function newPlan(rename=false) {
  dialog(rename ? 'Rename plan' : 'New floor plan', `<form id="create"><label>Plan name<input name="title" maxlength="60" required value="${rename ? escape(current.plan.name) : 'Untitled plan'}"></label>
    ${rename ? '' : `<div class="row">${['Width','Depth'].map((label,i) => `<label>${label} (m)<input type="number" name="${label}" required min="2" max="1000" step="any" value="${i ? 9 : 12}"></label>`).join('')}</div><p>Start with an outer rectangle, then click inside to divide it into rooms.</p>`}
    <button class="primary">${rename ? 'Save name' : 'Create floor plan'}</button></form>`);
  $('create').onsubmit = async e => {
    e.preventDefault();
    const values = new FormData(e.target), name = values.get('title');
    modal.close();
    if (rename) return edit(plan => plan.name = name);
    const plan = blank(name,Number(values.get('Width')),Number(values.get('Depth')));
    if (await load('prepare',{plan},true)) { vertical = true; setTool('wall'); }
  };
}

$('import').onclick = () => dialog('Import floor plan', `<p>Open an editable FlowPortals JSON plan or a flat Wavefront OBJ file (up to 256 KB).</p>
  <p>For OBJ, use vertices and lines in XZ or XY, in meters. Close the outside walls. We’ll add doors and an entrance for you.</p>
  <button class="primary" data-action="browse">${icon('upload')} Choose file</button><p>You can also drop a file onto the canvas.</p>`);
async function importFile(file) {
  if (!file) return;
  try {
    if (file.size > 262144) throw new Error('Choose a file no larger than 256 KB.');
    const text = await file.text();
    if (/\.obj$/i.test(file.name)) await load('import',{text,name:file.name.slice(0,-4)},true);
    else if (/\.json$/i.test(file.name)) await load('prepare',{plan:JSON.parse(text)},true);
    else throw new Error('Choose a FlowPortals JSON plan or OBJ file.');
  } catch (e) { failure(e); }
}
$('file').onchange = e => { importFile(e.target.files[0]); e.target.value = ''; };
window.ondragover = e => { e.preventDefault(); $('drop').hidden = busy || lab.active; };
window.ondragleave = e => { if (!e.relatedTarget) $('drop').hidden = true; };
window.ondrop = e => {
  e.preventDefault(); $('drop').hidden = true;
  if (busy) return;
  modal.close();
  if (lab.active) lab.importFile(e.dataTransfer.files[0]);
  else importFile(e.dataTransfer.files[0]);
};

function download(type) {
  const view = comparing ? comparison.after : current;
  const data = {
    json: () => JSON.stringify(view.plan,null,2), obj: () => obj(view.plan), csv: () => csv(comparison),
    svg: () => drawing(view,1500,1100,{...displayOptions(),...maps.exportOptions(),zoom:1,pan:[0,0]}),
  }[type]();
  const link = document.createElement('a');
  link.download = view.plan.name + (comparing ? '-optimized' : '') + '.' + type;
  link.href = URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),10000);
}

async function openExample(plan,layers,play) {
  modal.close();
  if (play && !form.reportValidity()) return;
  if (!await load('prepare',{plan},true,layers)) return;
  document.querySelector('aside').scrollTop = 0;
  $('workspace').scrollIntoView({block:'nearest'});
  if (play) form.requestSubmit();
}

$('help').onclick = () => dialog('Using FlowPortals', `<h3>Start a plan</h3><p>Open Examples in the top bar for editable layouts and demos. Use New plan to start drawing, or Import to load an OBJ or JSON file. The last plan is saved in this browser. Export JSON to keep a copy.</p>
  <h3>Edit the layout</h3><p>Use Wall to divide a room. Press R to rotate the divider. Changing walls removes the example furniture. Use Door to connect rooms, or Entrance to choose a starting point on the perimeter.</p>
  <p>With Select, click a room to rename it. Drag a door to move it or click it to change its width. Symbols follow the width: swing up to 1.2 m, sliding up to 1.8 m, then an open passage. Drag empty space or choose Pan (H) to move around. Scroll to zoom.</p>
  <h3>Maps</h3><p>Use the strip above the drawing. Heatmap shows relative traffic, Gradient estimates walking distance to the entrance, and Detour shows the extra distance due to walls. Open Layers for route lines, room labels and map opacity. Hover to inspect a location. Both sides of Compare use the same scale.</p>
  <h3>Watch &amp; compare</h3><p>Optimize doors animates the tested placements. Pause with Space, step with the arrow keys or drag the timeline. Use Compare best plan to skip playback once the search finishes. Replay the run, apply the result or return to the original. Ctrl/⌘ Z undoes edits, F fits the view and Esc exits a tool.</p>`);
$('info').onclick = () => dialog('About optimization', `<p>FlowPortals minimizes a score combining average walk length and access from the entrance to each connected room pair. Lower is better. One measure can increase while the overall score improves.</p>
  <h3>Reading the score panel</h3><p>The bars group sampled walks by distance, from shortest to longest. Hover over a bar for its trip count. Entry access averages the walking distance from the entrance to the nearest door for each connected room pair.</p>
  <h3>Optimizer</h3><p>MCMC explores random moves and can turn corners. Gradient descent and Adam measure how the score changes when each door slides a short distance along its wall. Gradient descent rejects uphill steps. Adam uses momentum and adapts the step for each door. All three restore the best placement.</p>
  <h3>Iterations &amp; sample points</h3><p>Each iteration shows one update. Gradient methods also test nearby positions to estimate the slope. Sample points are joined in sequence, so 100 points make 99 trips. Increasing either setting takes longer. Walking routes show up to ten sample trips.</p>
  <h3>MCMC temperature &amp; cooling</h3><p>Higher temperatures make the search more likely to accept a worse score while exploring. The cooling factor multiplies temperature after each trial: 0.99 reduces it by 1%, and 1 keeps it constant.</p>
  <h3>Movement &amp; seed</h3><p>Initial step size controls the spread of MCMC movements. Learning rate scales gradient updates. Step decay shrinks either value over time. Set it to 1 to keep it fixed. Keep the seed and sample count unchanged to compare settings on the same trips.</p>
  <p>Furniture and door swings are illustrations. They don’t constrain the search or certify clearance.</p>`);

const menus = {project:'plans',export:'exports'};
function closeMenus(except) {
  for (const [button,id] of Object.entries(menus)) {
    if (button === except) continue;
    $(id).hidden = true;
    $(button).setAttribute('aria-expanded',false);
  }
}
const actions = {
  close:() => modal.close(), new:() => newPlan(), rename:() => newPlan(true),
  gallery:() => showExamples(dialog,openExample), help:() => $('help').click(),
  browse:() => { modal.close(); $('file').click(); },
  run:() => { modal.close(); form.requestSubmit(); },
  replay:() => startPlayback(comparison),
  optimizer:() => {
    if (modal.open) modal.close();
    showComparison(false);
    focusCanvas(false);
    $('optimizer').querySelector('input:checked').focus({preventScroll:true});
    $('optimizer').scrollIntoView({block:'center'});
  },
  deselect:() => setTool('select'), swing:() => changeDoor('swing'), hinge:() => changeDoor('hinge'),
  delete:() => removeDoor(selection.door), editor:() => showComparison(false),
  apply:() => { remember(comparison.after,true); notify('Optimized placement applied. Undo to restore the original.'); },
};
document.addEventListener('click', e => {
  const button = e.target.closest('button');
  closeMenus(button?.id);
  if (!button || (busy && !modal.contains(button))) return;
  if (menus[button.id]) {
    const menu = $(menus[button.id]);
    menu.hidden = !menu.hidden;
    button.setAttribute('aria-expanded', !menu.hidden);
    return;
  }
  const data = button.dataset;
  if (data.action) actions[data.action]();
  if (data.tool) setTool(data.tool);
  if (data.export && current) download(data.export);
  if (data.example === 'house') load('prepare',{plan:maple()},true);
  else if (data.example) load('example',{index:Number(data.example),name:button.textContent.trim()},true);
});
window.addEventListener('keydown', e => {
  if (lab.active) return;
  if (e.key === 'Escape') closeMenus();
  if (player && !e.target.matches('select')) {
    if (e.key === 'Escape') player.close(false);
    else if (e.key === ' ' && !e.target.matches('button')) { e.preventDefault(); player.toggle(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      player.seek(player.clock.index + (e.key === 'ArrowLeft' ? -1 : 1));
    }
    return;
  }
  if (busy || modal.open || !current) return;
  if (!comparing && e.key==='Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    focusCanvas(false);
    form.requestSubmit();
    return;
  }
  if (e.target.matches('input,select')) return;
  if (e.key==='Escape' && document.body.classList.contains('focused')) focusCanvas(false);
  const key = e.key.toLowerCase();
  if (e.metaKey || e.ctrlKey) {
    if (key === 'z') { e.preventDefault(); $(e.shiftKey ? 'redo' : 'undo').click(); }
    return;
  }
  if (key === 'f') fit();
  if (comparing) return;
  const tools = {v:'select',h:'pan',w:'wall',d:'door',e:'entrance',x:'erase',escape:'select'};
  if (tools[key]) setTool(tools[key]);
  if (key === 'r' && tool === 'wall') $('rotate').click();
  if (key === 'delete' && Number.isInteger(selection?.door)) removeDoor(selection.door);
});

async function initialize() {
  let plan;
  try { plan = JSON.parse(localStorage.getItem('flowportals.plan')); } catch { /* No saved plan. */ }
  if (plan && await load('prepare',{plan},true)) return;
  await load('prepare',{plan:maple()},true);
}
initialize().then(() => {
  if (location.hash==='#navmesh' || location.hash==='#maze') $('maze-tab').click();
});
