// Tests for the browser-independent drawing and geometry helpers. Run with node --test.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank} from '../studio/house.js';
import {clearEntry, drawing, obj, openingAt, partition, roomAt} from '../studio/plan.js';

const plan = blank('West & East', 10, 6);
const view = {
  plan,
  rooms:[{id:0, name:'A < B', area:60, at:[5,3], triangles:[
    [[0,0],[0,6],[10,6]], [[0,0],[10,0],[10,6]],
  ]}],
  walls:plan.walls.map(([a,b],i) => ({a,b,rooms:[0],inward:[[0,1],[-1,0],[0,-1],[1,0]][i]})),
};

test('wall tool clips dividers to the room and snaps in tenths of a meter', () => {
  assert.deepEqual(partition(view,[4.12,2],true), [[4.1,0],[4.1,6]]);
  assert.deepEqual(partition(view,[5,2.22],false), [[0,2.2],[10,2.2]]);
  assert.equal(partition(view,[4,-1],true), undefined);
  assert.equal(roomAt(view,[2,4]).name, 'A < B');
  const split = {...view, walls:[...view.walls,{a:[3,0],b:[3,6],rooms:[0,1]}]};
  assert.deepEqual(partition(split,[5,3],false), [[3,3],[10,3]]);
  assert.deepEqual(openingAt(split,[3,.1],false,1).at, [3,.5]);
  assert.deepEqual(openingAt(split,[3,.1],true).at, [3,0]);
  split.walls.push({a:[8,0],b:[8,6],rooms:[1,2]});
  // Dragging a door near a different room pair must not change connectivity.
  assert.deepEqual(openingAt(split,[8,4],false,1,[3,1]).at, [3,4]);
});

test('a partition through the entrance moves it clear of the new corner', () => {
  const copy = structuredClone(plan);
  clearEntry(copy, [[5,0],[5,6]]);
  assert.equal(copy.entrance[1],6);
  assert.ok(Math.abs(copy.entrance[0]-5) >= .5);
});

test('export escapes user labels and preserves dimensions and wall connectivity', () => {
  const svg = drawing(view,1200,800,{labels:true,zoom:1,pan:[0,0],dimensions:true});
  assert.match(svg,/West &#38; East/);
  assert.match(svg,/A &#60; B/);
  assert.match(svg,/10.00 m/);
  assert.doesNotMatch(svg,/NaN|undefined/);
  assert.equal(obj(plan), 'v 0 0 0\nv 10 0 0\nv 10 0 6\nv 0 0 6\nl 1 2\nl 2 3\nl 3 4\nl 4 1\n');
});
