import {createStudy,doorSearch,measure,optionsFor,optimizeSites,placement,spreadSites} from './lab-analysis.js';
import {exitGradient} from './lab-overlay.js';

const $ = id => document.getElementById(id);
const field = name => $(`study-${name}`);
const metres = n => `${n.toFixed(1)} m`;
const pct = n => `${(100*n).toFixed(1)}%`;
const metric = (title,value) => `<span>${title}<strong>${value}</strong></span>`;

// Keep placement, selection and undo independent for each experiment. The
// shared maze is read-only here, even while testing its additional dividers.
export function setupStudies({getMaze,redraw,say,failure}) {
  const tabs=document.querySelectorAll('[data-experiment]');
  const sessions=new Map();
  const board=$('maze-board'), save=$('maze-save');
  const playLabel=board.getAttribute('aria-label');
  let current=null, search=null;

  function show(state) {
    current=state;
    const kind=state?.model.kind ?? 'maze';
    $('maze-lab').classList.toggle('studying',!!state);
    for (const b of tabs) b.setAttribute('aria-pressed',b.dataset.experiment===kind);
    const label=state ? 'Save study' : 'Save maze';
    save.querySelector('span').textContent=label;
    save.setAttribute('aria-label',label);
    save.title=`${label} as JSON`;
    board.setAttribute('aria-label',state ? `${kind==='exits'?'Exit placement':'Visibility'} map` : playLabel);
    $('maze-alert').hidden=true;
    if (state) {
      sessions.set(kind,state);
      const visible=kind==='visibility';
      field('range-row').hidden=!visible;
      field('objective-row').hidden=visible;
      field('title').textContent=visible ? 'Visibility coverage' : 'Exit placement';
      field('target').options[0].textContent=visible ? 'Observers' : 'Exits';
      field('count-label').textContent=visible ? 'Observers' : 'Exits';
      field('detail-label').textContent=visible ? 'Sightlines' : 'Route to exit';
      const limit=Math.min(6,state.model.sites.length);
      field('count').replaceChildren(...Array.from({length:limit},(_,i)=>new Option(i+1,i+1)));
      sync();
    }
  }

  function sync() {
    const s=current;
    const {model,sites,active,history}=s;
    const visible=model.kind==='visibility';
    const m=s.metrics=measure(model,sites,optionsFor(s));
    const doors=s.target==='doors';
    field('target').value=s.target;
    field('door-actions').hidden=!model.offsets.some((x,i)=>x!==model.reference.mesh.mounts[i].along);
    field('optimize').querySelector('span').textContent=doors ? 'Optimize doors' : visible ? 'Optimize coverage' : 'Optimize exits';
    field('explanation').textContent=doors ? (visible ?
      'Slide interior doors to increase visible area. The observers and sight range stay fixed.' :
      `Slide interior doors to reduce the ${s.objective==='mean'?'average':'longest'} walk. The exits stay fixed.`) : visible ?
      'Maximize the floor area visible from the observation points. Each triangle is sampled at its center.' :
      'Place exits on the perimeter to shorten walks through the navmesh. Distance estimate only, not a safety assessment.';
    field('count').value=sites.length;
    field('dividers').checked=model.dividers;
    field('range').value=s.range;
    field('objective').value=s.objective;
    field('detail').checked=s.detail;
    const unit=visible ? 'observer' : 'exit';
    field('sites').innerHTML=`<span>Move ${unit}</span>`+sites.map((_,i)=>
      `<button data-slot="${i}" aria-label="Move ${unit} ${i+1}" aria-pressed="${active===i}">${i+1}</button>`).join('');
    const m2 = n => `${n.toFixed(1)} m²`;
    const metrics=visible ? metric('Coverage',pct(m.coverage))+metric('Unseen',m2(model.total-m.covered))+metric('Overlap',pct(m.overlap/model.total)) :
      metric('Longest',metres(m.maximum))+metric('Average',metres(m.mean))+metric(s.probe===null?'Exits':'Selected',s.probe===null ? sites.length : metres(m.values[s.probe]));
    field('score').innerHTML=`<div class="row"><strong>${visible?'Line of sight':'Nearest exit'}</strong><button>${s.probe===null?'Reset points':'Show farthest'}</button></div><div class="maze-numbers">${metrics}</div>`;
    field('legend').innerHTML=visible ? '<span><b></b>Unseen</span><span><b></b>Visible</span><span><b></b>Overlap</span>' :
      `0 m<i style="background:linear-gradient(90deg,${exitGradient})"></i>${metres(m.maximum)}`;
    const gain=history.at(-1)?.gain;
    field('result').hidden=!gain;
    field('gain').textContent=gain ?? '';
  }
  function refresh() {sync();redraw();}
  function replaceSites(sites,gain=null) {
    const s=current;
    s.history.push({sites:s.sites,active:s.active,offsets:s.model.offsets,gain});
    if (s.history.length>100) s.history.shift();
    s.sites=sites;
    s.active=Math.min(s.active,sites.length-1);
    s.probe=null;
    refresh();
  }
  function undo() {
    const old=current.history.pop();
    if (!old) return;
    const {kind,dividers,offsets}=current.model;
    if (offsets!==old.offsets) current.model=createStudy(getMaze(),kind,dividers,old.offsets);
    current.sites=old.sites;current.active=old.active;current.probe=null;
    refresh();
  }
  function change(cell,site) {
    const s=current;
    const visible=s.model.kind==='visibility';
    if (!Number.isInteger(site)) {
      if (!Number.isInteger(cell)) return;
      if (!visible) {
        s.probe=cell;s.detail=true;refresh();return;
      }
      site=cell;
    }
    const slot=s.sites.indexOf(site);
    if (slot>=0) {s.active=slot;refresh();return;}
    const sites=s.sites.slice();sites[s.active]=site;
    replaceSites(sites);
  }
  function updateModel() {
    try {
      current.model=createStudy(getMaze(),current.model.kind,field('dividers').checked,current.model.offsets);
      current.history=[];current.probe=null;refresh();
    } catch (error) {
      field('dividers').checked=current.model.dividers;
      say(error.message);
    }
  }
  function disable(value) {
    for (const b of tabs) b.disabled=value;
    for (const input of document.querySelectorAll('#maze-lab .study-only :is(button,select,input),#study-count,#study-detail')) input.disabled=value;
  }
  function searching(value) {
    disable(value);
    for (const id of ['maze-source','maze-density','maze-current','maze-save','maze-svg','maze-back']) $(id).disabled=value;
    board.setAttribute('aria-busy',String(value));
    field('controls').classList.toggle('searching',value);
    field('optimize').disabled=false;
  }
  function cancel() {
    if (!search) return;
    cancelAnimationFrame(search.frame);
    search=null;searching(false);refresh();
  }
  function optimizeDoors(s,opts) {
    if (!s.model.offsets.length) return say('Add an interior door to the plan first.');
    const trials=doorSearch(s.model,s.sites,opts);
    const before=s.metrics.loss;
    let best;
    // Yield between batches so the user can cancel even a large study. Do
    // not replace the displayed model or its undo record until the end.
    function advance() {
      try {
        const until=performance.now()+12;
        do {
          const {value,done}=trials.next();
          if (done) {
            search=null;searching(false);
            if (!best || best.loss>=before) {
              refresh();say('No better door positions found for these fixed points.');return;
            }
            const model=createStudy(getMaze(),s.model.kind,s.model.dividers,best.offsets);
            const after=measure(model,s.sites,opts).loss;
            if (after>=before) {refresh();say('No improvement found.');return;}
            const format=model.kind==='visibility' ? n=>pct(1-n) : metres;
            s.history.push({sites:s.sites,active:s.active,offsets:s.model.offsets,gain:`${format(before)} → ${format(after)}`});
            if (s.history.length>100) s.history.shift();
            s.model=model;s.probe=null;refresh();return;
          }
          best=value;
        } while (performance.now()<until);
        field('optimize').querySelector('span').textContent=`Cancel · ${best.step} trials`;
        search.frame=requestAnimationFrame(advance);
      } catch (error) {search=null;searching(false);refresh();failure(error);}
    }
    searching(true);
    field('optimize').querySelector('span').textContent='Cancel search';
    search={frame:requestAnimationFrame(advance)};
  }
  function optimize() {
    if (search) return cancel();
    const s=current, opts=optionsFor(s);
    if (s.target==='doors') return optimizeDoors(s,opts);
    const next=optimizeSites(s.model,s.sites,opts);
    const before=s.metrics.loss, after=measure(s.model,next,opts).loss;
    if (after>=before) return say('No better single-point move found. Try changing the count or settings.');
    const format=s.model.kind==='visibility' ? loss=>pct(1-loss) : metres;
    replaceSites(next,`${format(before)} → ${format(after)}`);
  }
  function select(kind,target) {
    const maze=getMaze();
    if (!maze || search) return;
    const state=kind==='maze' ? null : sessions.get(kind) ?? placement(maze,kind);
    // A wall may have been edited in Maze since this study was last visible.
    if (state?.model.dividers) {
      const {open}=state.model.reference;
      if (open.size!==maze.open.size || [...open].some(id=>!maze.open.has(id))) {
        try { state.model=createStudy(maze,kind,true,state.model.offsets); }
        catch (error) { say(`${error.message} Undo the maze edit first.`);return; }
        state.history=[];state.probe=null;
      }
    }
    if (state && target) state.target=target;
    show(state);redraw();
  }
  for (const b of tabs) b.onclick=() => select(b.dataset.experiment);
  field('target').onchange=()=>{current.target=field('target').value;refresh();};
  field('sites').onclick=e=>{
    const slot=Number(e.target.dataset.slot);
    if (!Number.isInteger(slot)) return;
    current.active=slot;refresh();
    field('sites').children[slot+1].focus({preventScroll:true});
  };
  field('score').onclick=e=>{
    if (!e.target.closest('button')) return;
    if (current.probe!==null) {current.probe=null;current.detail=true;refresh();}
    else replaceSites(spreadSites(current.model,current.sites.length));
  };
  field('count').onchange=()=>replaceSites(spreadSites(current.model,Number(field('count').value),current.sites));
  field('range').onchange=field('objective').onchange=()=>{
    current.range=Number(field('range').value);
    current.objective=field('objective').value;
    current.history=[];refresh();
  };
  field('dividers').onchange=updateModel;
  field('detail').onchange=()=>{current.detail=field('detail').checked;redraw();};
  field('optimize').onclick=optimize;
  field('revert').onclick=undo;
  return {
    get current() {return current;},
    change,undo,cancel,select,disable,
    reset(maze,record,goal) {
      const saved=record?.experiment;
      const kind=goal ?? (record ? saved?.kind : current?.model.kind);
      if (saved && !kind) throw new Error('Invalid experiment type.');
      const next=kind ? placement(maze,kind,saved) : null;
      if (next && !record) next.target=goal ? 'doors' : current?.target ?? 'sites';
      sessions.clear();show(next);
    },
  };
}
