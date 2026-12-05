import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid, findPath, isWalkable, nearestWalkable } from '../public/engine/pathfind.js';
import { loadSample } from './helpers.js';

function segmentWalkable(g, a, b) {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (!isWalkable(g, x, y)) return false;
  }
  return true;
}

test('paths stay inside the walk area and route around blockers', () => {
  const scene = loadSample().scenes.bullpen;
  const g = buildGrid(scene.walkArea);
  // from in front of your desk to behind it: must go around the desk blocker
  const from = { x: 82, y: 186 };
  const to = { x: 82, y: 140 };
  assert.ok(isWalkable(g, from.x, from.y) && isWalkable(g, to.x, to.y));
  const path = findPath(g, from, to);
  assert.ok(path.length >= 2, 'needs at least one turn around the desk');
  let prev = from;
  for (const p of path) {
    assert.ok(segmentWalkable(g, prev, p), `segment (${prev.x},${prev.y})->(${p.x},${p.y}) leaves the walk area`);
    prev = p;
  }
  assert.deepEqual(path.at(-1), to);
});

test('straight line when there is clear line of sight', () => {
  const g = buildGrid(loadSample().scenes.corridor.walkArea);
  assert.equal(findPath(g, { x: 20, y: 180 }, { x: 300, y: 180 }).length, 1);
});

test('targets outside the walk area snap to the nearest walkable point', () => {
  const g = buildGrid(loadSample().scenes.corridor.walkArea);
  const p = nearestWalkable(g, 100, 40);
  assert.ok(isWalkable(g, p.x, p.y));
  assert.ok(p.y >= 128 && p.y < 134, `snapped to top edge of floor, got y=${p.y}`);
});
