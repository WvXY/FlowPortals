// Model coordinates and all the illustrative furniture below are in metres.
export function blank(name, width, height) {
  const outline = [[0,0], [width,0], [width,height], [0,height]];
  return {
    name, walls: outline.map((a, i) => [a, outline[(i + 1) % 4]]),
    entrance: [width / 2, height], labels: [], doors: [], furnished: false,
  };
}

export function maple() {
  const plan = blank('Maple Residence', 14, 9.6);
  plan.furnished = true;
  plan.walls.push(
    [[0,4],[14,4]], [[4.6,0],[4.6,4]], [[7.6,0],[7.6,4]], [[10.1,0],[10.1,4]],
    [[2.85,4],[2.85,5.75]], [[2.85,5.75],[5.8,5.75]], [[5.8,5.75],[5.8,9.6]],
    [[11.65,4],[11.65,5.75]], [[8.2,5.75],[11.65,5.75]], [[8.2,5.75],[8.2,9.6]],
  );
  plan.doors = [
    [3.6,4,1,-1], [5.38,4,-1,-1], [8.4,4,-1,-1], [10.95,4,-1,-1],
    [5.8,7.65,1,1], [8.2,7.95,1,-1],
  ].map(([x,y,hinge,swing]) => ({at:[x,y], width:.9, hinge, swing}));
  plan.labels = [
    ['Bedroom 1',3.36,1.93], ['Office',6.1,2.28], ['Bathroom',8.85,2.25],
    ['Bedroom 2',11.04,2.05], ['Hallway',7.15,4.87],
    ['Living room',4.08,6.64], ['Kitchen',9.95,6.52],
  ].map(([name,x,y]) => ({name, at:[x,y]}));
  return plan;
}

const box = (x,y,w,h,r=.04,fill='#f5f4ef') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const circle = (x,y,r,fill='white') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const line = d => `<path d="${d}" fill="none"/>`;
const place = (x,y,shape,rotate=0) => `<g transform="translate(${x} ${y}) rotate(${rotate})">${shape}</g>`;
const repeat = (n, make) => Array.from({length:n}, (_,i) => make(i)).join('');

function plant(x,y,size=1) {
  const leaves = repeat(10, i => `<path transform="rotate(${137*i}) scale(${1-i*.037})" d="M0 0 Q-.21 -.2 0 -.36 Q.18 -.19 0 0Z" fill="${['#a9c79f','#bed7b4','#81ae8b'][i%3]}" stroke="#769f7a" stroke-width=".013"/>`);
  return place(x,y,`<g transform="scale(${size})">${circle(0,0,.22)}${leaves}${circle(0,0,.033,'#88a795')}</g>`);
}

function bed(x,y,angle) {
  const nightstand = box(0,0,.46,.47) + circle(.23,.23,.134) + circle(.23,.23,.085);
  return place(x,y,
    box(-.03,-.035,2.23,1.89,.05,'#e6e8de') + box(.09,.02,2.05,1.78,.065,'white') +
    box(.15,.1,.46,.74,.085) + box(.15,.97,.46,.74,.085) +
    box(.71,.015,1.45,1.79,.065,'#eaf0ea') + box(.62,.01,.24,1.8,.04,'#d2dfd4') +
    line('M.86 .03l.22 .25m-.22 1.5 .13-.15M2.03 .04l.11 .11m-.1 1.62 .1-.12') +
    place(0,-.63,nightstand) + place(0,1.98,nightstand), angle);
}

function cupboard(x,y,count,angle=0) {
  return place(x,y,repeat(count,i => place(i*.56,0,box(0,0,.56,.55,.01) + line('M0 0l.56 .55M.56 0 0 .55'))),angle);
}

const chair = box(-.24,-.24,.48,.48,.1,'#eaf0ea') + box(-.245,.12,.49,.13,.06,'#e4e5dd');
const desk = place(6.1,.16, box(-1,0,2,.72) + box(-.47,.12,.94,.083) + box(-.3,.37,.6,.17) +
  box(.4,.41,.09,.14) + place(0,.98,chair) + plant(-.74,.38,.5));
const bath = place(7.73,.14,
  box(0,0,2.23,.87,.03) + box(.08,.08,2.07,.71,.23,'white') + circle(1.92,.43,.05) +
  line('M2.2 .43h-.21') + box(1.67,1.06,.55,.87) + box(1.75,1.18,.35,.63,.1,'white') +
  line('M2.2 1.5h-.2') + circle(1.91,1.5,.035) + box(1.63,3.17,.51,.5,.23,'white') +
  box(1.87,3.05,.36,.73,.05) + box(1.38,3.15,.61,.53,.25) + box(1.45,3.23,.44,.37,.18,'white'));
const sofa = place(.37,5.94,
  box(0,0,1.06,2.83,.12,'#d9e1d9') + repeat(3,i => box(.13,.15+i*.85,.92,.84,.09)) +
  box(0,.09,.22,2.58,.08,'#dbe4db') + box(.06,0,1,.2,.07) + box(.06,2.63,1,.2,.07) +
  place(.46,.49,box(-.19,-.19,.38,.38,.06,'white'),-18) + place(.46,2.32,box(-.19,-.19,.38,.38,.06,'white'),12));
const living = box(.23,5.73,2.67,3.24,.06,'#f2ede2') + sofa + box(1.92,6.72,.68,1.37,.2,'white') +
  box(2,6.92,.36,.29) + plant(2.27,7.67,.52) + plant(.62,5.04,1.28) +
  place(2.04,4.92,box(-.53,-.5,1.06,1.08,.19) + box(-.35,-.23,.7,.8,.11,'white') + box(-.51,-.48,1.02,.21,.08),30) +
  box(3.25,9.07,2.22,.39) + box(3.52,9.18,1.68,.1,.02,'#aeb7ae') + plant(5.23,9.25,.41);
const kitchen = place(13.22,4.14,
  box(0,0,.63,4.72,.01) + box(-1.43,0,1.43,.63,.01) + box(-1.31,.08,.97,.46,.05,'white') +
  line('M-.85 .08v.46M-.6 0v.21m.6.56h.63M0 1.48h.63M0 2.48h.63M0 3.1h.63M0 3.94h.63') +
  box(.05,1.63,.53,.72,.015,'white') + repeat(4,i => circle(.20+.23*(i%2),1.81+.34*Math.floor(i/2),.096)) +
  box(-2.52,4.72,3.15,.6,.01) + line('M-1.89 4.72v.6m.63-.6v.6m.63-.6v.6m.63-.6v.6'));
const table = place(11.57,7.32,
  repeat(2,i => place(0,0,place(.39,.69,chair) + place(-.39,.69,chair) + place(1.06,0,chair,-90),i*180)) +
  box(-.9,-.49,1.8,.98,.085,'#f2eadb') + plant(0,0,.63));

// Subtle flooring on the furnished example only. Lines instead of document-
// scoped SVG pattern IDs keep the two comparison panes independent.
export const finishes = `<g pointer-events="none">
  <path d="M0 0H14V9.6H0Z" fill="#e6cfa4" opacity=".13"/>
  <g stroke="#ddd6c7" stroke-width=".012" opacity=".55">
    ${repeat(30,i => line(`M0 ${i*.32}h14` + repeat(5,j => `M${.4+(i%3)*.97+j*2.91} ${i*.32}v.32`)))}
  </g>
  <rect x="7.6" y="0" width="2.5" height="4" fill="#e2eeeb" opacity=".68"/>
  <g stroke="#cadad3" stroke-width=".016" opacity=".72">
    ${repeat(8,i => line(`M7.6 ${i*.5}h2.5`))}${repeat(5,i => line(`M${7.6+i*.5} 0v4`))}
  </g>
</g>`;

export const furniture = `<g stroke="#afb8af" stroke-width=".022" stroke-linejoin="round" fill="none" pointer-events="none">
  ${bed(.18,1.02,0)}${cupboard(2.7,.13,3)}${plant(.56,3.45,1.06)}
  <g transform="translate(13.83 2.9) scale(.86 .92)">${bed(0,0,180)}</g>${cupboard(10.24,.14,3)}${plant(12.83,.51,.92)}
  ${desk}${plant(7.15,3.48)}${bath}${living}${kitchen}${table}${plant(8.78,8.96,1.14)}
  ${cupboard(5.93,9.45,1,-90)}${plant(6.22,9.17,.69)}
</g>`;

const pane = length => box(0,-.085,length,.17,0,'#f6fbff') + line(`M0 0h${length}M${length/2} -.085v.17`);
export const windows = `<g stroke="#646d7e" stroke-width=".021">
  ${place(1,0,pane(1.38))}${place(5.25,0,pane(1.7))}${place(8.33,0,pane(1.05))}${place(12.22,0,pane(1.16))}
  ${place(0,6.15,pane(2.2),90)}${place(14,5.12,pane(1.36),90)}
  ${place(.66,9.6,pane(2.02))}${place(9.12,9.6,pane(1.19))}
</g>`;
