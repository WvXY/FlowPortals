import {request} from './backend.js';
import {clamp} from './plan.js';
import {buildMesh,carve,directions,neighbors,optimizeMaze,restoreMaze,saveMaze,shortest,toggleWall} from './maze-graph.js';
import {mapGroups,mapURL} from './maze-maps.js';
import {drawMaze,projection} from './maze-view.js';

const $ = id => document.getElementById(id);
const el = id => $(`maze-${id}`);
const tools = {
  play:'Use arrow keys / WASD or tap a lit triangle to reach the flag.',
  walls:'Tap a solid divider to open it, or a dotted edge to close it. White walls and doors stay fixed.',
  start:'Choose a triangle for your starting point.',
  goal:'Choose a triangle for the exit flag.',
};
const keys = {arrowup:'up',arrowleft:'left',arrowdown:'down',arrowright:'right',w:'up',a:'left',s:'down',d:'right'};

function download(name,data,type) {
  const a = document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type}));
  a.download=name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href),10000);
}

export function setupMaze({current,dialog,failure}) {
  const board = el('board'), source=el('source'), seed=el('seed'), density=el('density'), loops=el('loops');
  let view, maze, requestId=0, mode='play', active=false, gesture, timer, sourceId;
  let path=[], par=0, edits=[];
  const camera = {zoom:1,pan:[0,0]};
  for (const [label,group] of Object.entries(mapGroups)) {
    const section = document.createElement('optgroup');
    section.label=label;
    for (const [id,name] of Object.entries(group)) section.append(new Option(name,id));
    source.append(section);
  }
  source.value='fp_closed_rooms_6';
  const custom = new Option('Custom plan','custom');
  custom.disabled=true;
  function say(text) {
    clearTimeout(timer);
    el('alert').textContent=text;
    el('alert').hidden=false;
    timer=setTimeout(() => el('alert').hidden=true,3000);
  }
  function setMode(next) {
    mode=next;
    board.dataset.mode=next;
    for (const b of el('modes').children) b.setAttribute('aria-pressed',b.dataset.mazeMode===next);
    el('instruction').textContent=tools[next];
  }
  function render() {
    if (!maze || !active || !board.clientWidth) return;
    const steps = path.length-1, won=path.at(-1)===maze.goal;
    const count = maze.mesh.cells.length;
    el('steps').textContent=steps;
    el('par').textContent=par;
    el('visited').textContent=`${Math.round(100*new Set(path).size/count)}%`;
    el('status').textContent=won ? 'Solved' : mode==='play' ? 'Find the exit' : 'Editing maze';
    el('count').textContent=`${count} cells`;
    el('back').disabled=mode==='play' ? !steps : !edits.length;
    el('back').lastChild.textContent=mode==='play' ? 'Back' : 'Undo';
    el('back').setAttribute('aria-label',mode==='play' ? 'Step back' : 'Undo maze edit');
    el('win').hidden=!won || mode!=='play';
    if (won) el('finish').textContent=`${steps} moves · ${steps===par ? 'Shortest route!' : `best possible: ${par}`}`;
    el('in').disabled=camera.zoom>=6;
    el('out').disabled=camera.zoom<=1;
    board.innerHTML=drawMaze(maze,view,board.clientWidth,board.clientHeight,{
      ...camera,mode,path,showMesh:el('mesh').checked,trail:el('trail').checked,solution:el('solve').checked,
    });
  }
  function resetCamera() { camera.zoom=1;camera.pan=[0,0]; }
  function restart(next='play') {
    if (!maze) return;
    path=[maze.start];
    par=shortest(maze).length-1;
    setMode(next);
    el('alert').hidden=true;
    if (next==='play') resetCamera();
    render();
  }
  function move(to) {
    if (mode!=='play' || path.at(-1)===maze.goal || !neighbors(maze,path.at(-1)).some(n => n.to===to)) return;
    path.push(to);
    followPlayer();
  }
  function followPlayer() {
    if (camera.zoom>1) {
      const screen = [board.clientWidth,board.clientHeight];
      const p = projection(view,...screen,camera)(maze.mesh.cells[path.at(-1)].center);
      camera.pan = camera.pan.map((x,i) => p[i]<42 || p[i]>screen[i]-42 ? x+screen[i]/2-p[i] : x);
    }
    render();
  }
  function back() {
    if (!maze) return;
    if (mode==='play') {
      if (path.length>1) { path.pop();followPlayer(); }
    } else if (edits.length) {
      undoEdit();
    }
  }
  function undoEdit() {
    if (!edits.length) return;
    Object.assign(maze,edits.pop());
    el('result').hidden=true;
    restart(mode);
  }
  function rememberEdit(previous) {
    edits.push(previous);
    if (edits.length>100) edits.shift();
    el('result').hidden=true;
  }
  function change(cell,edgeId) {
    if (mode==='play') return move(cell);
    const old = {open:new Set(maze.open),start:maze.start,goal:maze.goal};
    if (mode==='walls') {
      const edge=maze.mesh.edges[edgeId];
      if (!edge) return;
      if (!toggleWall(maze,edge)) return say('That would isolate cells. Open another divider first.');
    } else {
      if (!Number.isInteger(cell)) return;
      if (maze[mode==='start'?'goal':'start']===cell) return say('Start and exit must be different cells.');
      maze[mode]=cell;
    }
    rememberEdit(old);
    restart(mode);
  }
  function loopLabel() {
    loops.style.setProperty('--percent',`${loops.value}%`);
    el('loop-label').textContent=`${loops.value}%`;
  }
  function sync() {
    if (!maze) return;
    source.value=sourceId;
    seed.value=maze.seed;loops.value=maze.loops;density.value=maze.mesh.density;
    loopLabel();
  }
  function setMaze(next) {
    maze=next;edits=[];gesture=null;
    el('result').hidden=true;
    el('solve').checked=false;
    sync();restart();
  }
  function generate(shuffle=false) {
    if (!view || !seed.reportValidity()) return;
    try {
      const mesh = density.value===maze.mesh.density ? maze.mesh : buildMesh(view,density.value);
      const number = shuffle ? (seed.valueAsNumber+1)%1000000 : seed.valueAsNumber;
      const percent=loops.valueAsNumber;
      setMaze(carve(mesh,number,shuffle && percent===100 ? 0 : percent));
    } catch (error) {sync();failure(error);}
  }
  function optimize() {
    if (!maze) return;
    if (!maze.mesh.edges.some(e => e.kind==='free' && !maze.open.has(e.id))) {
      return say('No closed dividers to swap. Reduce extra passages or try a finer mesh.');
    }
    const improved=optimizeMaze(maze);
    if (improved===maze) return say('No longer route found. Try a finer mesh or different endpoints.');
    const before=par;
    rememberEdit({open:maze.open,start:maze.start,goal:maze.goal});
    maze=improved;
    restart();
    el('result').hidden=false;
    el('gain').textContent=`${before} → ${par} moves (+${par-before})`;
  }
  function loading(value) {
    board.setAttribute('aria-busy',String(value));
    for (const name of ['save','svg','restart','generate','open','optimize','revert','seed','loops','density','back']) el(name).disabled=value || !maze;
    if (!value) render();
  }
  async function load(id,get) {
    const token=++requestId;
    if (!seed.checkValidity()) seed.value=maze?.seed ?? 42;
    loading(true);
    try {
      const {next,record} = await get();
      if (token!==requestId) return;
      const mesh=buildMesh(next,record ? record.density : density.value);
      const game = record ? restoreMaze(mesh,record) : carve(mesh,seed.valueAsNumber,loops.valueAsNumber);
      view=next;sourceId=id;
      custom.remove();
      if (id==='custom') {
        custom.textContent=next.plan.name;
        source.prepend(custom);
      }
      setMaze(game);
    } catch (error) {
      if (token===requestId) {sync();failure(error);}
    } finally {
      if (token===requestId) loading(false);
    }
  }
  const prepare = plan => request('maze',{plan,settings:{samples:12}});
  function loadPreset(id) {
    return load(id,async () => {
      const res=await fetch(mapURL(id));
      if (!res.ok) throw new Error('Unable to load this maze map.');
      return {next:await prepare(await res.json())};
    });
  }
  function importFile(file) {
    if (!file) return;
    return load('custom',async () => {
      if (file.size>262144) throw new Error('Choose a map of 256 KB or less.');
      const text=await file.text();
      if (/\.obj$/i.test(file.name)) return {next:await request('import',{name:file.name.slice(0,-4),text,settings:{samples:12}})};
      if (!/\.json$/i.test(file.name)) throw new Error('Choose a flat OBJ, Studio JSON plan or saved maze.');
      const data=JSON.parse(text);
      return data?.format ? {next:await prepare(data.plan),record:data} : {next:await prepare(data)};
    });
  }
  source.onchange=() => loadPreset(source.value);
  el('current').onclick=() => {
    if (!current()) return say('Load a floor plan in Editor first.');
    load('custom',async () => ({next:await prepare(current().plan)}));
  };
  el('import').onclick=() => el('file').click();
  el('file').onchange=e => {importFile(e.target.files[0]);e.target.value='';};
  el('save').onclick=() => download(`${view.plan.name}-${maze.seed}.maze.json`,JSON.stringify(saveMaze(maze,view.plan)),'application/json');
  el('svg').onclick=() => download(`${view.plan.name}-${maze.seed}.svg`,drawMaze(maze,view,1500,1100,{
    print:true,solution:el('solve').checked,showMesh:el('mesh').checked,
  }),'image/svg+xml');
  el('generate').onclick=el('again').onclick=() => generate(true);
  el('open').onclick=() => {loops.value='100';generate();};
  el('optimize').onclick=optimize;
  el('revert').onclick=undoEdit;
  el('restart').onclick=() => restart();
  el('back').onclick=back;
  seed.onchange=density.onchange=loops.onchange=() => generate();
  seed.onkeydown=e => {if (e.key==='Enter') seed.blur();};
  loops.oninput=loopLabel;
  for (const id of ['mesh','solve','trail']) el(id).onchange=render;
  for (const b of el('modes').children) b.onclick=() => {
    if (!maze) return;
    setMode(b.dataset.mazeMode);
    if (mode==='play') followPlayer(); else render();
  };
  el('help').onclick=() => dialog('Navmesh Lab · Experimental',`<p>Maze design is the first navmesh experiment. Follow the green arrows to the amber flag. Tap a lit triangle, or move with the arrow keys or WASD. Backspace undoes a step and R restarts.</p>
    <h3>Optimize the maze</h3><p>Optimize maze swaps internal dividers to lengthen the shortest solution. The map, doors, start, exit and number of passages stay fixed. All cells remain reachable. A longer solution takes more moves, but is not necessarily harder to solve.</p>
    <p>A successful search restarts play. Compare the move counts, use Show solution to see the new route, or Revert to restore the previous layout. The original mesh may have too few alternate paths to improve.</p>
    <h3>Build your own maze</h3><p>Select a map, copy your editor plan, or import an OBJ, a plan or a saved maze. Drag to pan and scroll to zoom. The editor stays unchanged.</p>
    <p>Use Original for the floor plan’s triangles and door cuts. Finer settings subdivide them. A seed repeats the same maze. Extra passages add shortcuts; Open all removes the generated walls. Changing these settings regenerates the board.</p>
    <h3>Edit and save</h3><p>In Walls, open a divider before blocking another path. All cells must stay connected. White floor-plan walls and turquoise doorways stay fixed. Start and Exit set the endpoints. Editing restarts the walk.</p>
    <p>Shortest counts triangle crossings, not metres. Save maze stores the puzzle, not your progress. SVG includes the solution only when Show solution is enabled.</p>`);

  function zoom(factor,anchor=[0,0]) {
    const z=clamp(camera.zoom*factor,1,6);
    camera.pan=camera.pan.map((v,i) => z===1 ? 0 : anchor[i]+(v-anchor[i])*z/camera.zoom);
    camera.zoom=z;render();
  }
  el('fit').onclick=() => {resetCamera();render();};
  el('in').onclick=() => zoom(1.4);
  el('out').onclick=() => zoom(1/1.4);
  board.addEventListener('wheel',event => {
    if (!maze || (innerWidth<=900 && !event.ctrlKey)) return;
    event.preventDefault();
    const {left,top,width,height}=board.getBoundingClientRect();
    zoom(Math.exp(-event.deltaY*.002),[event.clientX-left-width/2,event.clientY-top-height/2]);
  },{passive:false});
  board.onpointerdown=e => {
    if (!maze || !e.isPrimary || e.button!==0) return;
    board.focus({preventScroll:true});
    const {cell,edge}=e.target.dataset;
    gesture = {cell:Number(cell),edge:Number(edge),x:e.clientX,y:e.clientY,pan:camera.pan};
    board.setPointerCapture(e.pointerId);
  };
  board.onpointermove=e => {
    if (!gesture || !e.isPrimary) return;
    const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
    if (!gesture.drag && Math.hypot(dx,dy)<6) return;
    gesture.drag=true;
    camera.pan=[gesture.pan[0]+dx,gesture.pan[1]+dy];render();
  };
  board.onpointercancel=() => gesture=null;
  board.onpointerup=e => {
    if (!gesture || !e.isPrimary) return;
    const g=gesture;gesture=null;
    if (!g.drag) change(g.cell,g.edge);
  };
  window.addEventListener('keydown',e => {
    if (!active || !maze || board.getAttribute('aria-busy')==='true' || $('modal').open || e.target.matches('input,select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const key=e.key.toLowerCase();
    if (key==='escape') {setMode('play');render();}
    else if (key==='backspace') {e.preventDefault();back();}
    else if (key==='r') restart();
    else if (key==='f') el('fit').click();
    else if (keys[key] && mode==='play') {
      e.preventDefault();move(directions(maze,path.at(-1))[keys[key]]);
    }
  });
  new ResizeObserver(render).observe(board);
  function show(value) {
    active=value;
    document.body.classList.toggle('in-maze',value);
    $('studio-main').hidden=$('studio-actions').hidden=value;
    el('lab').hidden=el('actions').hidden=!value;
    el('tab').setAttribute('aria-pressed',value);
    if (value) {
      $('editor').setAttribute('aria-pressed','false');
      $('compare').setAttribute('aria-pressed','false');
      if (maze) render(); else loadPreset(source.value);
    } else {
      requestId++;gesture=null;loading(false);sync();
    }
  }
  return {get active(){return active;},enter:() => show(true),leave:() => show(false),importFile};
}
