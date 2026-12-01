import test from 'node:test';
import assert from 'node:assert/strict';
import { RoadNetwork, CELL } from '../public/js/roads.js';
import { buildChunkData, CHUNK, LOD_SP } from '../public/js/terrain.js';

const SEED = 12345;
const net = new RoadNetwork(SEED);
const edges = net.edgesNear(0, 0, 2600, []);
const mountainNet = new RoadNetwork(SEED);
const peak = mountainNet.findStart('mountain');
const mountainEdges = mountainNet.edgesNear(peak.x, peak.z, 2000, []);

test('world generation is deterministic for a seed', () => {
  const other = new RoadNetwork(SEED);
  for (const e of edges.slice(0, 6)) {
    const id = e.id, dir = id % 2, k = (id - dir) / 2;
    const i = Math.floor(k / 65536) - 32768, j = (k % 65536) - 32768;
    const f = other.edge(i, j, dir);
    assert.ok(f, 'edge exists in both networks');
    assert.equal(f.n, e.n);
    assert.equal(f.type, e.type);
    assert.equal(f.x[f.n >> 1], e.x[e.n >> 1]);
    assert.equal(f.y[f.n >> 1], e.y[e.n >> 1]);
  }
  assert.equal(other.height(123.4, -567.8), net.height(123.4, -567.8));
});

test('roads start and end exactly at their junctions and are continuous', () => {
  assert.ok(edges.length > 10, `only ${edges.length} edges near the origin`);
  for (const e of [...edges, ...mountainEdges]) {
    assert.ok(Math.hypot(e.x[0] - e.a.x, e.z[0] - e.a.z) < 1e-6);
    assert.ok(Math.hypot(e.x[e.n - 1] - e.b.x, e.z[e.n - 1] - e.b.z) < 1e-6);
    assert.ok(Math.abs(e.y[0] - e.a.y) < 1e-6 && Math.abs(e.y[e.n - 1] - e.b.y) < 1e-6, 'level with both junction pads');
    for (let i = 1; i < e.n; i++) {
      const d = Math.hypot(e.x[i] - e.x[i - 1], e.z[i] - e.z[i - 1]);
      assert.ok(d <= e.step + 1e-6 && d > e.step * 0.5, `sample spacing ${d}`);
    }
  }
});

test('curvature and grade stay within each road type\'s limits', () => {
  for (const e of [...edges, ...mountainEdges]) {
    assert.ok(e.maxK <= (1 / e.T.minR) * 1.02, `${e.type} radius ${(1 / e.maxK).toFixed(0)} m < ${e.T.minR}`);
    for (let i = 1; i < e.n; i++) {
      const g = Math.abs(e.y[i] - e.y[i - 1]) / e.step;
      assert.ok(g <= e.T.maxGrade + 1e-9, `${e.type} grade ${g.toFixed(3)}`);
    }
  }
  assert.ok(mountainEdges.some((e) => e.type === 'mountain'), 'mountain start has mountain passes');
});

test('the ground under a road is the road surface', () => {
  for (const e of [...edges.slice(0, 8), ...mountainEdges.slice(0, 8)]) {
    for (let i = 0; i < e.n; i += 7) {
      const h = net === e.a ? 0 : (edges.includes(e) ? net : mountainNet).height(e.x[i], e.z[i]);
      assert.ok(Math.abs(h - e.y[i]) < 0.05, `${e.type} road ${e.y[i].toFixed(2)} vs ground ${h.toFixed(2)}`);
    }
  }
});

test('every junction has at least two roads, and stop signs only where roads meet', () => {
  const nodes = new Set();
  for (const e of edges) { nodes.add(e.a); nodes.add(e.b); }
  for (const n of nodes) {
    const L = net.links(n);
    assert.ok(L.length >= 2, `node ${n.i},${n.j} has ${L.length} roads`);
    if (L.length === 2 && L.every((l) => l.edge.type === l.edge.type)) {
      const hw = L.filter((l) => l.edge.type === 'highway').length;
      if (hw === 0 || hw === 2) assert.ok(L.every((l) => !l.stop), 'no stop sign on a plain bend');
    }
    assert.ok(n.padR >= Math.max(...L.map((l) => l.edge.T.half)), 'pad covers the widest road');
  }
});

test('nearestRoad finds the road the point is on', () => {
  const e = edges.find((x) => x.type === 'highway') || edges[0];
  const i = e.n >> 1;
  const q = net.nearestRoad(e.x[i] + Math.cos(e.th[i]) * 3, e.z[i] + Math.sin(e.th[i]) * 3, 60, {});
  assert.equal(q.edge, e);
  assert.ok(Math.abs(q.lat - 3) < 0.05 && Math.abs(q.d - 3) < 0.05);
});

test('start and destination helpers pick sensible junctions', () => {
  const flat = new RoadNetwork(SEED).findStart('flat');
  assert.ok(flat.hw && flat.m < 0.2, 'flatland start is on a low highway');
  assert.ok(peak.m > 0.5, `mountain start mask ${peak.m}`);
  let r = 1;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const d = net.pickDestination(flat.x, flat.z, rnd, 'flat');
  const km = Math.hypot(d.x - flat.x, d.z - flat.z);
  assert.ok(km > 2500 && km < 5500 + CELL, `destination ${km.toFixed(0)} m away`);
});

test('terrain chunks have the right size and no holes', () => {
  for (const lod of [0, 3]) {
    const d = buildChunkData(net, 0, 0, lod);
    const V = CHUNK / LOD_SP[lod] + 1, N = V - 1;
    assert.equal(d.pos.length, (V * V + 4 * V) * 3);
    assert.equal(d.idx.length, 6 * N * N + 24 * N);
    for (const v of d.pos) assert.ok(Number.isFinite(v));
    for (const i of d.idx) assert.ok(i < d.pos.length / 3);
  }
});

import { stationOf, onStation, stationWorld, GAS, nearestGas } from '../public/js/roads.js';

test('gas stations sit on flat ground, clear of the roads, and every destination has one', () => {
  const stations = [];
  for (const nw of [net, mountainNet]) {
    const c = nw === net ? { x: 0, z: 0 } : peak;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      const n = nw.node(Math.round(c.x / CELL) + i, Math.round(c.z / CELL) + j);
      if (n.gas) stations.push([nw, n]);
    }
  }
  assert.ok(stations.length >= 8, `${stations.length} stations`);
  assert.ok(stations.some(([, n]) => n.m > 0.45), 'stations in the mountains too');
  for (const [nw, n] of stations) {
    const st = stationOf(nw, n);
    for (const [lx, lz] of [[-GAS.hx, -GAS.hz], [GAS.hx, -GAS.hz], [-GAS.hx, GAS.hz], [GAS.hx, GAS.hz], [0, 0], [3, GAS.spotZ]]) {
      const w = stationWorld(st, lx, lz);
      assert.ok(Math.abs(nw.height(w.x, w.z) - n.y) < 0.06, `forecourt at ${n.name} is level`);
      assert.ok(onStation(st, w.x, w.z, 0.01));
      const q = nw.nearestRoad(w.x, w.z, 60, {});
      assert.ok(!q || q.d > q.edge.T.half + 0.5, `forecourt at ${n.name} overlaps a road (${q && q.d.toFixed(1)} m)`);
    }
    // the driveway reaches the junction pad
    const end = stationWorld(st, 0, st.driveEnd);
    assert.ok(Math.hypot(end.x - n.x, end.z - n.z) < n.padR, 'driveway joins the junction');
  }
  let r = 7;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 6; k++) assert.ok(net.pickDestination(k * 900, -k * 700, rnd, 'flat').gas, 'destination has a gas station');
  const g = nearestGas(net, 0, 0);
  assert.ok(g && g.gas);
});
