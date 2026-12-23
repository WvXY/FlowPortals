import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank} from '../studio/house.js';
import {drawing} from '../studio/plan.js';
import {computeField, distanceField, gridFor, openDoors, trafficField} from '../studio/fields.js';
import {colorize, sharedPeak} from '../studio/maps.js';

function partitioned() {
  const plan = blank('Two rooms',10,6);
  plan.entrance = [0,3];
  plan.doors.push({at:[5,.6],width:.9,hinge:1,swing:1});
  const walls = plan.walls.map(([a,b],i) => ({a,b,rooms:[0],inward:[[0,1],[-1,0],[0,-1],[1,0]][i]}));
  plan.walls.push([[5,0],[5,6]]);
  walls.push({a:[5,0],b:[5,6],rooms:[0,1]});
  const rooms = [0,1].map(id => {
    const x = id*5;
    return {id,triangles:[[[x,0],[x+5,0],[x+5,6]],[[x,0],[x+5,6],[x,6]]]};
  });
  return {plan,rooms,walls,traffic:[[[1,1],[4.9,1]],[[4.9,1],[4.9,5]]]};
}

function index(grid,x,y) {
  return Math.floor((y-grid.y)/grid.dy)*grid.cols+Math.floor((x-grid.x)/grid.dx);
}

test('gradient respects partitions and points through the active door', () => {
  const view = partitioned();
  const grid = gridFor(view,100), point = index(grid,6,3);
  const blocked = distanceField(grid,grid.links,view.plan.entrance);
  assert.equal(blocked.values[point], Infinity);
  const links = openDoors(view,grid);
  const {values,toward} = distanceField(grid,links,view.plan.entrance);
  assert.ok(values[point]>7);
  let i = point, crossings = 0;
  while (toward[i]!==-1) {
    const j = toward[i];
    assert.ok(values[j]<values[i]);
    if (grid.rooms[i]!==grid.rooms[j]) {
      crossings++;
      assert.ok(Math.abs(grid.cellY(j)-.6)<.5);
    }
    i = j;
  }
  assert.equal(crossings,1);
  const aligned = distanceField(grid,openDoors(view,grid,[[5,3]]),view.plan.entrance);
  assert.ok(aligned.values[point]<6.3);
  assert.equal(blocked.values[point],Infinity);
});

test('detours exclude open grid travel and respond to playback frames', () => {
  const view = partitioned();
  const before = computeField(view,'detour');
  const after = computeField(view,'detour',{positions:[[5,3]],routes:[]});
  const i = index(before.grid,6,3);
  assert.ok(before.values[i]>1);
  assert.ok(after.values[i]<.01);
  assert.ok(before.values[index(before.grid,2,4)]<.001);
  assert.equal(sharedPeak([before,after]),Math.ceil(Math.max(before.peak,after.peak)*10)/10);
});

test('heat accumulates along segments, not only at sample points, and stops at closed walls', () => {
  const view = partitioned();
  const grid = gridFor(view,100);
  const heat = trafficField(grid,grid.links,view.traffic);
  assert.ok(heat.values[index(grid,2,1)]>0);
  assert.ok(heat.values[index(grid,4.9,3)]>0);
  assert.equal(heat.values[index(grid,5.1,3)],0);
  const full = computeField(view,'heat');
  const preview = computeField(view,'heat',{positions:[[5,.6]],routes:view.traffic.slice(0,1)});
  assert.equal(full.trips,2);
  assert.equal(preview.trips,1);
  assert.equal(sharedPeak([full,preview]),Math.max(full.peak,preview.peak));
});

test('unreachable or outside pixels are transparent, and the same values have the same colors', () => {
  const view = partitioned();
  view.rooms[1].triangles.pop();
  const field = computeField(view,'gradient');
  const rgba = colorize(field,field.peak);
  assert.equal(rgba[index(field.grid,5.5,5)*4+3],0);
  assert.equal(rgba[index(field.grid,1,2)*4+3],255);
  const pair = [[1,3,Infinity],[1,4,NaN]].map(values => colorize({mode:'heat',values},4));
  assert.deepEqual(pair[0].slice(0,4),pair[1].slice(0,4));
  assert.equal(pair[0].at(-1),0);
  assert.equal(pair[1].at(-1),0);
});

test('SVG can carry a map, legend, mesh and sample points below walls and doors', () => {
  const view = partitioned();
  const svg = drawing(view,1100,800,{zoom:1,pan:[0,0],mesh:true,points:true,mapped:true,layer:'<image href="data:image/png;base64,abc"/>',mapKey:'<text>Traffic</text>'});
  assert.match(svg,/data:image\/png/);
  assert.match(svg,/<text>Traffic/);
  assert.ok(svg.indexOf('field-layer') < svg.indexOf('data-door'));
  assert.equal(svg.match(/fill="#27366a"/g).length,3);
  assert.doesNotMatch(svg,/undefined|NaN/);
});


test('reused pixels clear unreachable regions and changing the entry invalidates its start', () => {
  const grid = gridFor(partitioned(),60);
  const a = distanceField(grid,grid.links,[0,3]);
  const b = distanceField(grid,grid.links,[10,3]);
  assert.notEqual(a.start,b.start);
  const pixels = colorize({...a,mode:'gradient'},12);
  assert.equal(pixels[a.start*4+3],255);
  const reused = colorize({...b,mode:'gradient'},12,pixels);
  assert.equal(reused,pixels);
  assert.equal(pixels[a.start*4+3],0);
  assert.equal(pixels[b.start*4+3],255);
  assert.deepEqual(reused,colorize({...b,mode:'gradient'},12));
});
