import {icon} from './icons.js';
import {optimizerName} from './tuning.js';
import {request} from './backend.js';
export {request};

export async function runSearch(plan, settings, signal, update) {
  const response = await request('optimize',{plan,settings},signal);
  return readSearch(response.body, settings, update);
}

export function snapshotFrame(view, step=0) {
  return {
    step, positions:view.plan.doors.map(door => door.at), routes:view.routes,
    score:view.metrics.score, trial:view.metrics.score, restored:step > 0,
  };
}

// Read one NDJSON record at a time. Network chunks need not end on a newline.
export async function readSearch(body, settings, update) {
  const stream = body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '', before, after;
  const frames = [];
  while (true) {
    const {done,value} = await stream.read();
    if (done) break;
    const records = (pending+value).split('\n');
    pending = records.pop();
    for (const line of records) {
      const record = JSON.parse(line);
      if (record.error) throw new Error(record.error);
      if (record.before) {
        before = record.before;
        frames.push(snapshotFrame(before));
      } else if (record.result) {
        after = record.result;
        continue;
      } else {
        if (record.step !== frames.length || !record.positions) throw new Error('Invalid playback data. Reload FlowPortals and try again.');
        frames.push(record);
      }
      update(frames.at(-1));
    }
  }
  if (!after || !before || frames.length !== settings.iterations+1) throw new Error('The run stopped early. Please try again.');
  const scores = frames.map(f => f.score);
  // The restored best is a separate frame, not an extra optimization step.
  frames.push(snapshotFrame(after,settings.iterations));
  return {before,after,scores,settings,frames};
}

const fields = {score:'Flow score',walk:'Avg. walk',access:'Avg. entry access'};
const parameters = {
  method:'Optimizer', learning_rate:'Learning rate', difference_step:'Probe distance',
  iterations:'Iterations', samples:'Sample points', temperature:'Temperature', cooling:'Cooling factor',
  sigma:'Initial step size', decay:'Step decay', seed:'Random seed',
};
function format(key,n) { return key === 'score' ? n.toFixed(3) : `${n.toFixed(2)} m`; }

// The editor shows the distribution of actual sampled walks, not a made-up
// historical trend. Bucket totals are also exposed to assistive technology.
export function tripHistogram(paths) {
  if (!paths.length) return '';
  const lengths = paths.map(path => {
    let length = 0;
    for (let i=1;i<path.length;i++) length += Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1]);
    return length;
  });
  const max = Math.max(1,Math.ceil(Math.max(...lengths)));
  const bins = Array(17).fill(0);
  for (const length of lengths) bins[Math.min(bins.length-1,Math.floor(length/max*bins.length))]++;
  const peak = Math.max(...bins);
  const bars = bins.map((n,i) => {
    const height = Math.max(1.5,n*46/peak);
    const range = `${(max*i/bins.length).toFixed(1)}–${(max*(i+1)/bins.length).toFixed(1)} m`;
    return `<rect x="${i*8}" y="${48-height}" width="5.5" height="${height}" rx="1.7" fill="currentColor" opacity="${n ? .52+n*.48/peak : .23}"><title>${range}: ${n} ${n===1 ? 'trip' : 'trips'}</title></rect>`;
  }).join('');
  return `<svg viewBox="0 0 134 48" preserveAspectRatio="none" role="img" aria-label="Distribution of ${paths.length} walking trips up to ${max} meters">${bars}</svg><div class="row"><span>0 m</span><span>${max} m</span></div>`;
}

export function results({before,after,scores,settings}) {
  const start = before.metrics.score, end = after.metrics.score;
  const improvement = 100*(start-end)/start;
  const points = scores.map((x,i) => `${i/(scores.length-1)*280},${6+94*(start-x)/(start-end || 1)}`);
  return `<div class="row panel-heading"><h1>Comparison</h1><span class="done">${icon('check')}Complete</span></div>
    <div class="metric score-card"><span>Flow score · ${optimizerName(settings.method)}</span>
      <strong>${improvement > .001 ? `${improvement.toFixed(2)}% lower` : 'No change'}</strong>
      <div>${start.toFixed(3)} <span>→</span> ${end.toFixed(3)}</div>${icon('lower')}
    </div>
    <table>
      <thead><tr><th>Metric</th><th>Original</th><th>Optimized</th></tr></thead>
      <tbody>${Object.entries(fields).map(([key,title]) => {
        const from = format(key,before.metrics[key]), to = format(key,after.metrics[key]);
        const change = from===to ? '' : before.metrics[key]>after.metrics[key] ? 'decreased' : 'increased';
        const arrow = change==='decreased' ? '↓ ' : change==='increased' ? '↑ ' : '';
        return `<tr><td>${title}</td><td>${from}</td><td class="${change}">${arrow}${to}</td></tr>`;
      }).join('')}</tbody>
    </table>
    <p>Lower is better. Both plans use the same ${settings.samples-1} ${settings.samples === 2 ? 'trip' : 'trips'} and fixed entrance.</p>
    <button class="link try-method" data-action="optimizer">Try another optimizer</button>
    <h2>Best score by iteration</h2>
    <svg class="chart" viewBox="0 0 280 110" preserveAspectRatio="none" role="img" aria-label="Best score from ${start.toFixed(3)} to ${end.toFixed(3)}">
      <path d="M0 6H280M0 53H280M0 100H280" stroke="#d6ded6" stroke-dasharray="4 3"/>
      <defs><linearGradient id="chart-fill" x2="0" y2="1"><stop stop-color="#92d080" stop-opacity=".45"/><stop offset="1" stop-color="#95df93" stop-opacity=".06"/></linearGradient></defs>
      <polygon points="0,108 ${points.join(' ')} 280,108" fill="url(#chart-fill)"/>
      <polyline points="${points.join(' ')}" stroke="#29744e" stroke-width="2.5" stroke-linejoin="round" fill="none"/>
    </svg>
    <div class="row"><span>Start · ${start.toFixed(3)}</span><span>${settings.iterations} steps · ${end.toFixed(3)}</span></div>
    <details id="run-details">
      <summary>${icon('sliders')}Run settings${icon('down')}</summary>
      ${Object.entries(parameters).filter(([key]) => key in settings).map(([key,title]) => `<div class="row"><span>${title}</span><strong>${key === 'method' ? optimizerName(settings.method) : settings[key]}</strong></div>`).join('')}
    </details>
    <div class="run-bar">
      <button class="primary" data-action="apply">${icon('check')}Apply optimized plan</button>
      <div class="row">
        <button class="outline" data-action="editor">${icon('back')}Editor</button>
        <button class="outline" data-action="replay" aria-label="Replay optimization">${icon('rotate')}Replay</button>
      </div>
    </div>`;
}

export function csv({before,after,scores,settings}) {
  const lines = ['Metric,Original,Optimized'];
  for (const [key,title] of Object.entries(fields)) lines.push(`${title}${key === 'score' ? '' : ' (m)'},${before.metrics[key]},${after.metrics[key]}`);
  lines.push('', 'Setting,Value', ...Object.entries(settings).map(([key,n]) => `${key},${n}`));
  lines.push('', 'Iteration,Best score', ...scores.map((n,i) => `${i},${n}`));
  return lines.join('\r\n');
}
