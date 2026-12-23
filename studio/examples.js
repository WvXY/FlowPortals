import {maple} from './house.js';
import {icon} from './icons.js';
import {drawing, escape} from './plan.js';
import {previewLayer} from './maps.js';
import {request} from './search.js';

// Index-based entries are the project's original OBJ benchmark cases.
export const examples = [
  {id:'twin-studios', name:'Twin Studios', mode:'routes', hint:'Watch one door slide toward a shorter route.'},
  {id:'switchback-gallery', name:'Switchback Gallery', mode:'detour', hint:'Straighten a zigzag walk across five galleries.'},
  {id:'harbor-clinic', name:'Harbor Clinic', mode:'heat', hint:'See where traffic concentrates in a shared corridor.'},
  {id:'courtyard-office', name:'Courtyard Office', mode:'gradient', hint:'Compare access to two wings around a courtyard.'},
  {id:'prism-library', name:'Prism Library', mode:'mesh', hint:'Explore sloped walls and two paths around the archive.'},
  {id:'house', name:'Maple Residence', mode:'none', hint:'Try a furnished home with a central hallway.'},
  {id:0, name:'Nested rooms', mode:'gradient', hint:'Follow a door around the corners of an inner room.'},
  {id:1, name:'Five-room plan', mode:'heat', hint:'Trace walking patterns along a curved perimeter.'},
  {id:2, name:'Six-room plan', mode:'routes', hint:'Explore five doors in an irregular floor plan.'},
];

const previews = new Map();
const mapModes = new Set(['gradient','detour','heat']);

export function suggestedView(mode) {
  return {
    map:mapModes.has(mode) ? mode : 'none',
    routes:mode==='routes', mesh:mode==='mesh', points:false,
    labels:true, furniture:true,
  };
}

async function preview(example) {
  const {id,name,mode} = example;
  const settings = {samples:40};
  const view = id==='house'
    ? await request('prepare',{plan:maple(),settings})
    : await request('example',{index:id,name,settings});
  const options = suggestedView(mode);
  const mapped = options.map!=='none';
  const svg = drawing(view,480,248,{
    ...options, thumbnail:true, labels:false, zoom:1, pan:[0,0], mapped,
    layer:mapped ? previewLayer(view,mode) : '',
  });
  const doors = view.plan.doors.length;
  return {plan:view.plan, svg, counts:`${view.rooms.length} rooms · ${doors} ${doors===1 ? 'door' : 'doors'}`};
}

export function showExamples(dialog,open) {
  dialog('Example plans',`<p>Open a plan to edit it or play a demo with your current settings. Undo restores your previous plan.</p>
    <div id="example-grid">${examples.map(() => '<article aria-busy="true">Loading preview…</article>').join('')}</div>`);
  const grid = document.getElementById('example-grid');
  grid.parentElement.scrollTop = 0;
  // Generate the thumbnails only on first use. Never use preview scores or
  // sample points for a real run; opening a plan evaluates the active settings.
  examples.forEach(async (example,i) => {
    const {id,name,hint,mode} = example, card = grid.children[i];
    try {
      if (!previews.has(id)) previews.set(id,preview(example));
      const {plan,svg,counts} = await previews.get(id);
      if (!grid.isConnected) return;
      card.innerHTML = `<button class="open-example" aria-label="Open ${escape(name)}">
          <span class="example-image" aria-hidden="true">${svg}<span>${icon('edit')}Open plan</span></span>
          <strong>${escape(name)}</strong><span class="example-hint">${escape(hint)}</span>
        </button>
        <div class="row"><span>${counts}</span><button class="link demo" aria-label="Play ${escape(name)} demo">${icon('play')}Play demo</button></div>`;
      card.querySelector('.open-example').onclick = () => open(plan,suggestedView(mode),false);
      card.querySelector('.demo').onclick = () => open(plan,suggestedView(mode),true);
    } catch (error) {
      previews.delete(id);
      card.textContent = `${name}: ${error.message}`;
    } finally {
      card.removeAttribute('aria-busy');
    }
  });
}
