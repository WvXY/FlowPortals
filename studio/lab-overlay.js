import {exitRoute} from './lab-analysis.js';

// Use a continuous cool-to-hot ramp for walking distance, and distinct
// categories for areas visible from zero, one or several positions.
const ramp=[[34,137,127],[109,188,165],[236,211,127],[230,128,76],[157,53,69]];
export const exitGradient=ramp.map(rgb=>`rgb(${rgb})`).join(',');
const visibilityColors=['#293a41','#237e72','#94cb73'];
function colorAt(t) {
  const x=t*(ramp.length-1), i=Math.min(Math.floor(x),ramp.length-2);
  return `rgb(${ramp[i].map((n,k)=>Math.round(n+(x-i)*(ramp[i+1][k]-n)))})`;
}

export function studyLayers(state,point,size,print) {
  const {model,sites,metrics,active,range,detail,probe}=state;
  const visible=model.kind==='visibility';
  const selected=model.sites[sites[active]];
  const colors=Array.from(metrics.values,v=>visible ? visibilityColors[Math.min(v,2)] : colorAt(v/metrics.maximum));
  const detailLines=[], pins=[], targets=[];
  if (visible && detail) {
    const origin=point(selected.point);
    for (const [i,d] of selected.cost.entries()) {
      if (!Number.isFinite(d) || range && d>range) continue;
      const p=point(model.sites[i].point);
      detailLines.push(`<path d="M${origin}L${p}" stroke="#e2ffd2" stroke-width="1.2" opacity=".55"/><circle cx="${p[0]}" cy="${p[1]}" r="2" fill="#e2ffd2"/>`);
    }
  }
  if (!visible) {
    if (detail) {
      const route=exitRoute(model,metrics,probe ?? metrics.worst).map(point);
      const [x,y]=route[0];
      detailLines.push(`<polyline points="${route.join(' ')}" fill="none" stroke="#182b2a" stroke-width="5"/>
        <polyline points="${route.join(' ')}" fill="none" stroke="#fff" stroke-width="2.5"/>
        <circle cx="${x}" cy="${y}" r="5" stroke="white" stroke-width="2" fill="#172a23"/>`);
    }
    if (!print) for (const [i,{edge,point:p}] of model.sites.entries()) {
      const [x,y]=point(p);
      targets.push(`<circle cx="${x}" cy="${y}" r="3.5" fill="#f9ffec" stroke="#19342c" stroke-width="1.5" pointer-events="none"/>
        <path data-site="${i}" d="M${point(edge.a)}L${point(edge.b)}" stroke="transparent" stroke-width="17" pointer-events="stroke"/>`);
    }
  }
  if (state.target==='doors' || !state.model.offsets.every((x,i)=>x===model.reference.mesh.mounts[i].along)) {
    // Highlight exactly the portal intervals used by this study's routes.
    for (const edge of model.world.mesh.edges) if (edge.kind==='door') {
      detailLines.push(`<path d="M${point(edge.a)}L${point(edge.b)}" stroke="#ffb75a" stroke-width="${size*.55}" stroke-linecap="butt"/>`);
    }
  }
  for (const [i,id] of sites.entries()) {
    const [x,y]=point(model.sites[id].point);
    const selected=i===active && !print;
    pins.push(`<g transform="translate(${x} ${y})" font-family="Arial, sans-serif">
      ${selected?`<circle r="${size+5}" fill="none" stroke="#ecffd0" stroke-width="2"/>`:''}
      <circle r="${size+1}" stroke="#172b23" stroke-width="2.5" fill="${selected?'#c1f675':'#fff'}"/>
      <text y="${size*.4}" text-anchor="middle" font-size="${size*1.15}" font-weight="700" fill="#19261f">${i+1}</text>
      ${print?'':`<circle data-site="${id}" r="${size+4}" fill="transparent"/>`}
    </g>`);
  }
  return {colors,lines:detailLines.join(''),controls:targets.join('')+pins.join('')};
}
