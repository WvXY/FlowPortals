import {icon} from './icons.js';

export async function request(path, data, signal) {
  const response = await fetch(`/api/${path}`, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data), signal,
  });
  if (response.ok && path === 'optimize') return response;
  const value = await response.json();
  if (value.error) throw new Error(value.error);
  return value;
}

// Read one NDJSON record at a time. Network chunks need not end on a newline.
export async function runSearch(plan, settings, signal, update) {
  const response = await request('optimize',{plan,settings},signal);
  const stream = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '', before, after;
  const scores = [];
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
        scores.push(before.metrics.score);
      } else if (record.result) after = record.result;
      else { scores.push(record.score); update(record); }
    }
  }
  if (!after || !before || scores.length !== settings.iterations+1) throw new Error('The run stopped early. Please try again.');
  return {before,after,scores,settings};
}

const fields = {score:'Flow score',walk:'Avg. walk',access:'Avg. entry access'};
function format(key,n) { return key === 'score' ? n.toFixed(3) : `${n.toFixed(2)} m`; }

export function results({before,after,scores,settings}) {
  const start = before.metrics.score, end = after.metrics.score;
  const improvement = 100*(start-end)/start;
  const points = scores.map((x,i) => `${i/(scores.length-1)*280},${6+94*(start-x)/(start-end || 1)}`);
  return `<h2>Comparison</h2>
    <div class="metric"><strong>${improvement > .001 ? `${improvement.toFixed(2)}% lower` : 'No change'}</strong>Flow score</div>
    <table>
      <thead><tr><th>Metric</th><th>Original</th><th>Optimized</th></tr></thead>
      <tbody>${Object.entries(fields).map(([key,title]) => `<tr><td>${title}</td><td>${format(key,before.metrics[key])}</td><td>${format(key,after.metrics[key])}</td></tr>`).join('')}</tbody>
    </table>
    <p>Lower is better. Both plans use the same ${settings.samples-1} trips and fixed entrance.</p>
    <h3>Best score by iteration</h3>
    <svg class="chart" viewBox="0 0 280 110" preserveAspectRatio="none" role="img" aria-label="Best score from ${start.toFixed(3)} to ${end.toFixed(3)}">
      <path d="M0 6H280M0 53H280M0 100H280" stroke="#e1deee" stroke-dasharray="4 3"/>
      <polygon points="0,108 ${points.join(' ')} 280,108" fill="#f2eeff"/>
      <polyline points="${points.join(' ')}" stroke="#6845ed" stroke-width="2.5" stroke-linejoin="round" fill="none"/>
    </svg>
    <div class="row"><span>Start · ${start.toFixed(3)}</span><span>${settings.iterations} steps · ${end.toFixed(3)}</span></div>
    <button class="primary" data-action="apply">${icon('check')}Apply optimized plan</button>
    <button class="outline" data-action="editor">${icon('back')} Back to editor</button>`;
}

export function csv({before,after,scores,settings}) {
  const lines = ['Metric,Original,Optimized'];
  for (const [key,title] of Object.entries(fields)) lines.push(`${title}${key === 'score' ? '' : ' (m)'},${before.metrics[key]},${after.metrics[key]}`);
  lines.push('', 'Setting,Value', ...Object.entries(settings).map(([key,n]) => `${key},${n}`));
  lines.push('', 'Iteration,Best score', ...scores.map((n,i) => `${i},${n}`));
  return lines.join('\r\n');
}
