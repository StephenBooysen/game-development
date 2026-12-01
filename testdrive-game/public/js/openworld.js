// Three.js view of the OPEN ROAD world: streamed terrain chunks (built in a worker), road meshes
// with paint, signs, guard rails and telephone poles, junction pads, towns, farms, trees and the
// destination gas station. Everything is generated from the RoadNetwork as the player moves.
import * as THREE from 'three';
import { key2, hash3, vnoise, fbm, smooth, stationOf, onStation, stationWorld, GAS } from './roads.js';
import { CHUNK, buildChunkData } from './terrain.js';
import { mulberry32 } from './track.js';
import { GeoBuilder, lam, canvasTex, signTex } from './world.js';

const DS = THREE.DoubleSide;
const RINGS = 7;                                   // terrain out to 7 chunks (~1.8 km)
const lodForRing = (r) => (r <= 1 ? 0 : r === 2 ? 1 : r <= 4 ? 2 : 3);
const SCEN_RING = 3;                               // trees and rocks out to ~900 m
const EDGE_R = 1500, EDGE_DROP = 1800, TOWN_R = 1300;
const MAX_INFLIGHT = 3;

const bboxDist = (e, x, z) => Math.hypot(Math.max(e.minX - x, 0, x - e.maxX), Math.max(e.minZ - z, 0, z - e.maxZ));
const shade = (hex, f) => new THREE.Color(hex).multiplyScalar(f);

// road cross sections: lateral offsets and wheel-track shading
const RD_COLS = [-5.2, -3.6, -2.7, -1.8, -0.9, 0, 0.9, 1.8, 2.7, 3.6, 5.2];
const RD_SHADE = [1, 1, 0.9, 1, 0.9, 1, 0.9, 1, 0.9, 1, 1];
const HW_COLS = [-10, -7.6, -7.4, -6.3, -5.4, -4.5, -3.6, -2.7, -1.8, -0.9, 0, 0.9, 1.8, 2.7, 3.6, 4.5, 5.4, 6.3, 7.4, 7.6, 10];
const HW_SHADE = HW_COLS.map((o) => ([0.9, 2.7, 4.5, 6.3].includes(Math.abs(o)) ? 0.9 : 1));

const POST = '#8a8a8a', WOOD = '#6b4a2e', RAIL = '#b9bec4', WHITE = '#efefef';

// ---------------------------------------------------------------- batching helpers
let TPL = null;
function templates() {
  if (TPL) return TPL;
  // unit gable roof: base 1 x 1 at y = 0, ridge along z at y = 1
  const gable = new THREE.BufferGeometry();
  gable.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0.5, -0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,
    0.5, 0, 0.5, 0.5, 0, -0.5, 0, 1, -0.5, 0.5, 0, 0.5, 0, 1, -0.5, 0, 1, 0.5,
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, -0.5,
  ], 3));
  gable.computeVertexNormals();
  TPL = {
    box: new THREE.BoxGeometry(1, 1, 1).toNonIndexed(),
    gable,
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12).toNonIndexed(),
    cone: new THREE.ConeGeometry(0.5, 1, 12).toNonIndexed(),
  };
  return TPL;
}

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _n3 = new THREE.Matrix3(), _c = new THREE.Color(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

// Many transformed copies of small template shapes merged into one vertex-coloured mesh.
export class Batch {
  constructor() { this.pos = []; this.nor = []; this.col = []; }
  add(geo, m4, color) {
    const p = geo.attributes.position.array, nr = geo.attributes.normal.array, e = m4.elements;
    const ne = _n3.getNormalMatrix(m4).elements;
    _c.set(color);
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      const a = nr[i], b = nr[i + 1], c = nr[i + 2];
      const nx = ne[0] * a + ne[3] * b + ne[6] * c, ny = ne[1] * a + ne[4] * b + ne[7] * c, nz = ne[2] * a + ne[5] * b + ne[8] * c;
      const l = Math.hypot(nx, ny, nz) || 1;
      this.nor.push(nx / l, ny / l, nz / l);
      this.col.push(_c.r, _c.g, _c.b);
    }
  }
  shape(geo, x, y, z, w, h, d, ry, color, rx = 0) {
    _m4.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, 0)), _s.set(w, h, d));
    this.add(geo, _m4, color);
  }
  box(x, y, z, w, h, d, ry, color, rx = 0) { this.shape(TPL.box, x, y, z, w, h, d, ry, color, rx); }
  get empty() { return this.pos.length === 0; }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

// Sign faces: quads cut from a 4 x 2 texture atlas of 128 px slots.
class Plates {
  constructor() { this.pos = []; this.uv = []; this.nor = []; }
  // A quad facing local +Z turned by ry, centred at (x, y, z) and pushed `off` metres along its normal.
  add(x, y, z, ry, w, h, slot, flip, off) {
    const c = Math.cos(ry), s = Math.sin(ry), nx = s, nz = c, rx = c, rz = -s;
    const cx = x + nx * off, cz = z + nz * off, hw = w / 2, hh = h / 2;
    const col = slot % 4, row = Math.floor(slot / 4);
    let u0 = col / 4 + 0.002, u1 = (col + 1) / 4 - 0.002;
    const v1 = 1 - row / 2 - 0.004, v0 = 1 - (row + 1) / 2 + 0.004;
    if (flip) [u0, u1] = [u1, u0];
    const BL = [cx - rx * hw, y - hh, cz - rz * hw], BR = [cx + rx * hw, y - hh, cz + rz * hw];
    const TR = [cx + rx * hw, y + hh, cz + rz * hw], TL = [cx - rx * hw, y + hh, cz - rz * hw];
    this.pos.push(...BL, ...BR, ...TR, ...BL, ...TR, ...TL);
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    for (let k = 0; k < 6; k++) this.nor.push(nx, 0, nz);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

// One lit + one unlit mesh per vehicle instead of ~25: traffic is drawn in two calls per car.
const VEH_LIT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DS });
const VEH_GLOW = new THREE.MeshBasicMaterial({ vertexColors: true, side: DS });
export function flattenVehicle(src) {
  templates();
  src.updateMatrixWorld(true);
  const lit = new Batch(), glow = new Batch();
  src.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    (o.material.isMeshBasicMaterial ? glow : lit).add(geo, o.matrixWorld, o.material.color);
    if (geo !== o.geometry) geo.dispose();
  });
  const g = new THREE.Group();
  const body = lit.mesh(VEH_LIT);
  body.castShadow = true;
  g.add(body);
  if (!glow.empty) g.add(glow.mesh(VEH_GLOW));
  return g;
}

// ---------------------------------------------------------------- textures
function signAtlas(back) {
  return canvasTex(512, 256, (c) => {
    const grey = '#878c91';
    const slot = (k, draw) => { c.save(); c.translate((k % 4) * 128, Math.floor(k / 4) * 128); draw(); c.restore(); };
    const octagon = (r, cx = 64, cy = 64) => {
      c.beginPath();
      for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      c.closePath();
    };
    const diamond = (r) => { c.beginPath(); c.moveTo(64, 64 - r); c.lineTo(64 + r, 64); c.lineTo(64, 64 + r); c.lineTo(64 - r, 64); c.closePath(); };
    const text = (t, px, x, y) => { c.font = `bold ${px}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, y); };
    slot(0, () => { // STOP
      octagon(62); c.fillStyle = back ? grey : '#c8102e'; c.fill();
      if (back) return;
      octagon(56); c.strokeStyle = '#fff'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#fff'; text('STOP', 34, 64, 66);
    });
    [110, 90, 70].forEach((lim, i) => slot(1 + i, () => { // speed limits
      c.fillStyle = back ? grey : '#fafafa'; c.fillRect(18, 2, 92, 124);
      if (back) return;
      c.strokeStyle = '#111'; c.lineWidth = 4; c.strokeRect(23, 7, 82, 114);
      c.fillStyle = '#111'; text('SPEED', 15, 64, 26); text('LIMIT', 15, 64, 43); text(String(lim), lim > 99 ? 38 : 46, 64, 80); text('km/h', 12, 64, 109);
    }));
    slot(4, () => { // STOP AHEAD
      diamond(62); c.fillStyle = back ? grey : '#f5c400'; c.fill();
      if (back) return;
      diamond(56); c.strokeStyle = '#111'; c.lineWidth = 3; c.stroke();
      octagon(19, 64, 52); c.fillStyle = '#c8102e'; c.fill();
      c.fillStyle = '#111'; text('AHEAD', 14, 64, 86);
    });
    slot(5, () => { // chevron
      c.fillStyle = back ? grey : '#f5c400'; c.fillRect(16, 4, 96, 120);
      if (back) return;
      c.fillStyle = '#111';
      c.beginPath(); c.moveTo(34, 18); c.lineTo(74, 64); c.lineTo(34, 110); c.lineTo(56, 110); c.lineTo(96, 64); c.lineTo(56, 18); c.closePath(); c.fill();
    });
    slot(6, () => { // junction ahead
      diamond(62); c.fillStyle = back ? grey : '#f5c400'; c.fill();
      if (back) return;
      diamond(56); c.strokeStyle = '#111'; c.lineWidth = 3; c.stroke();
      c.fillStyle = '#111'; c.fillRect(57, 26, 14, 76); c.fillRect(26, 57, 76, 14);
    });
  }, { repeat: false });
}

function detailTex() {
  return canvasTex(256, 256, (c, w, h) => {
    const rnd = mulberry32(77);
    const img = c.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = 212 + rnd() * 43; img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    c.putImageData(img, 0, 0);
    for (let k = 0; k < 70; k++) {
      const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 22;
      for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
        const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        g.addColorStop(0, `rgba(${rnd() < 0.5 ? '40,30,10' : '255,250,230'},0.12)`); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
  });
}

// ---------------------------------------------------------------- buildings
function locator(x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry);
  return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
}

// House with a gable roof; `front` (+1/-1) is the local x side that faces the road.
function house(b, x, y, z, ry, dp, fw, wallH, wall, roof, front) {
  b.box(x, y + wallH / 2 - 1, z, dp, wallH + 2, fw, ry, wall);
  b.shape(TPL.gable, x, y + wallH, z, dp + 0.7, 2.4, fw + 0.7, ry, roof);
  const loc = locator(x, z, ry), fx = front * (dp / 2 + 0.03);
  let [px, pz] = loc(fx, 0);
  b.box(px, y + 1.05, pz, 0.08, 2.1, 1.1, ry, '#5a3a24');
  for (const lz of [-fw * 0.3, fw * 0.3]) { [px, pz] = loc(fx, lz); b.box(px, y + 1.6, pz, 0.08, 1.1, 1.3, ry, '#2c3a48'); }
}

function shopFront(b, x, y, z, ry, dp, fw, wall, accent, front) {
  b.box(x, y + 1.5, z, dp, 7, fw, ry, wall);
  b.box(x, y + 5.15, z, dp + 0.25, 0.3, fw + 0.25, ry, '#6f6a64');
  const loc = locator(x, z, ry);
  let [px, pz] = loc(front * (dp / 2 + 0.03), 0);
  b.box(px, y + 1.6, pz, 0.08, 1.9, fw * 0.66, ry, '#2c3a48');
  b.box(px, y + 4.05, pz, 0.1, 0.75, fw * 0.8, ry, accent);
  [px, pz] = loc(front * (dp / 2 + 0.75), 0);
  b.box(px, y + 3.05, pz, 1.5, 0.14, fw * 0.8, ry, accent);
}

function barn(b, x, y, z, ry, dp, fw, front) {
  b.box(x, y + 2.75 - 1, z, dp, 7.5, fw, ry, '#a5352b');
  b.shape(TPL.gable, x, y + 5.5, z, dp + 0.8, 3.6, fw + 0.8, ry, '#5d5d5d');
  const [px, pz] = locator(x, z, ry)(front * (dp / 2 + 0.03), 0);
  b.box(px, y + 2, pz, 0.08, 4, 4, ry, '#f0ece2');
  b.box(px, y + 2, pz, 0.1, 3.6, 3.6, ry, '#7a2620');
}

const WALLS = ['#e8dcc0', '#d9c7a4', '#c9d3d9', '#e4e0d6', '#b85c4a', '#9fb4a0', '#e9d8a6', '#d6b89a'];
const ROOFS = ['#7a3b2e', '#4a4a52', '#5e3a28', '#3c4a5a', '#6b2f24'];
const ACCENTS = ['#c0392b', '#1b6fa8', '#2e8b57', '#d68910', '#7d3c98'];

// ---------------------------------------------------------------- the world view
export class OpenWorld {
  constructor(scene, net, tex) {
    templates();
    this.scene = scene;
    this.net = net;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.mat = {
      terrain: new THREE.MeshLambertMaterial({ vertexColors: true, map: detailTex(), side: DS, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }),
      road: new THREE.MeshLambertMaterial({ map: tex.asphalt, vertexColors: true, side: DS }),
      pad: new THREE.MeshLambertMaterial({ map: tex.asphalt, color: '#8e8c8a', side: DS, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      paint: new THREE.MeshLambertMaterial({ vertexColors: true, side: DS, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
      props: lam(0xffffff, { vertexColors: true }),
      signs: new THREE.MeshLambertMaterial({ map: signAtlas(false), side: DS, alphaTest: 0.5 }),
      backs: new THREE.MeshLambertMaterial({ map: signAtlas(true), side: DS, alphaTest: 0.5 }),
      wire: new THREE.LineBasicMaterial({ color: '#2b2b2b' }),
    };
    this.ownTex = [this.mat.terrain.map, this.mat.signs.map, this.mat.backs.map];
    this.nameMats = new Map();
    this.chunks = new Map(); this.queue = []; this.inflight = new Map(); this.jobId = 0;
    this.scen = new Map(); this.scenQueue = []; this.poolsDirty = false;
    this.edgeViews = new Map(); this.edgeQueue = [];
    this.pads = new Map(); this.towns = new Map(); this.townQueue = [];
    this.stations = new Map(); this.dest = null; this.beacon = null; this.gasSign = null;
    this.pci = NaN; this.pcj = NaN; this.nextEdgeCheck = 0;
    this._near = [];
    this.makePools();
    this.initWorker();
  }

  // Trees and rocks are instanced: one set near the car that casts shadows, and a cheaper far set.
  makePools() {
    const geo = {
      cone: new THREE.ConeGeometry(1, 1, 7, 1, true),
      ball: new THREE.IcosahedronGeometry(1, 1),
      trunk: new THREE.CylinderGeometry(0.12, 0.18, 1, 5, 1, true),
      rock: new THREE.DodecahedronGeometry(1, 0),
    };
    const mat = { cone: lam(0xffffff), ball: lam(0xffffff), trunk: lam('#5a3d26'), rock: lam(0xffffff) };
    const mk = (k, n, shadow) => {
      const m = new THREE.InstancedMesh(geo[k], mat[k], n);
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadow;
      this.root.add(m);
      return m;
    };
    this.pools = [
      { ring: 1, cone: mk('cone', 3000, true), ball: mk('ball', 3000, true), trunk: mk('trunk', 6000, true), rock: mk('rock', 1500, true) },
      { cone: mk('cone', 7000, false), ball: mk('ball', 7000, false), trunk: mk('trunk', 14000, false), rock: mk('rock', 3000, false) },
    ];
  }

  initWorker() {
    this.worker = null;
    if (typeof Worker === 'undefined') return;
    try {
      const w = new Worker(new URL('./terrainworker.js', import.meta.url), { type: 'module' });
      w.onmessage = (ev) => this.onChunkData(ev.data);
      w.onerror = (err) => {
        console.warn('Terrain worker failed; building terrain on the main thread.', err.message);
        w.terminate();
        this.worker = null;
        for (const ch of this.inflight.values()) { ch.pending = -1; this.queue.unshift(ch); }
        this.inflight.clear();
      };
      w.postMessage({ type: 'init', seed: this.net.seed });
      this.worker = w;
    } catch { this.worker = null; }
  }

  // ---------- streaming
  // Everything around the start, built before the first frame as a series of small steps, so a loading
  // screen can show progress in between. Yields { label, p (0..1), wait }. The nearby terrain goes to the
  // worker straight away and is built there while this thread lays out the roads, towns and trees.
  *primeSteps(px, pz, mountains) {
    this.pci = Math.floor(px / CHUNK); this.pcj = Math.floor(pz / CHUNK);
    this.replan();
    const near = this.queue.filter((ch) => ch.ring <= 2);
    if (this.worker) for (const ch of near) this.request(ch);
    const land = mountains ? 'RAISING MOUNTAINS' : 'ROLLING OUT THE FARMLAND';
    // roads one at a time, then every junction's links (which also build the roads leading out of the area)
    const todo = this.net.missingEdges(px, pz, EDGE_R);
    for (let k = 0; k < todo.length; k++) { this.net.edge(...todo[k]); yield { label: 'LAYING ROADS', p: 0.01 + (0.1 * (k + 1)) / todo.length }; }
    this.refreshEdges(px, pz);
    const junctions = [...new Set(this.edgeQueue.flatMap((e) => [e.a, e.b]))];
    for (let k = 0; k < junctions.length; k++) { this.net.links(junctions[k]); yield { label: 'LAYING ROADS', p: 0.11 + (0.04 * (k + 1)) / junctions.length }; }
    const W = { chunk: 4, edge: 1, town: 3, scen: 0.4 };
    const total = near.length * W.chunk + this.edgeQueue.length * W.edge + this.townQueue.length * W.town + this.scenQueue.length * W.scen;
    let done = 0;
    const p = () => 0.15 + 0.83 * Math.min(1, (done + near.filter((ch) => ch.lod >= 0).length * W.chunk) / total);
    const build = (ch) => this.applyChunk(ch, buildChunkData(this.net, ch.ci, ch.cj, ch.want));
    if (!this.worker) for (const ch of near) { build(ch); yield { label: land, p: p() }; }
    while (this.edgeQueue.length) { this.buildEdgeView(this.edgeQueue.shift()); done += W.edge; yield { label: 'PAINTING LINES AND SIGNS', p: p() }; }
    while (this.townQueue.length) { this.buildTown(this.townQueue.shift()); done += W.town; yield { label: 'BUILDING TOWNS', p: p() }; }
    while (this.scenQueue.length) { this.buildScenery(this.scenQueue.shift()); done += W.scen; yield { label: 'PLANTING TREES', p: p() }; }
    this.rebuildPools();
    // wait for the worker's terrain, or build what's missing here if the worker failed or stalled
    const t0 = performance.now();
    while (near.some((ch) => ch.lod < 0)) {
      if (!this.worker || performance.now() - t0 > 15000) {
        for (const ch of near) if (ch.lod < 0) { build(ch); yield { label: land, p: p() }; }
        break;
      }
      yield { label: land, p: p(), wait: true };
    }
    this.queue = this.queue.filter((ch) => ch.lod !== ch.want && ch.pending !== ch.want);
  }

  update(px, pz, time) {
    const deadline = performance.now() + 5;
    const ci = Math.floor(px / CHUNK), cj = Math.floor(pz / CHUNK);
    if (ci !== this.pci || cj !== this.pcj) { this.pci = ci; this.pcj = cj; this.replan(); }
    this.pumpTerrain(deadline);
    if (time >= this.nextEdgeCheck) { this.nextEdgeCheck = time + 0.5; this.refreshEdges(px, pz); }
    if (this.edgeQueue.length) this.buildEdgeView(this.edgeQueue.shift()); // at least one per frame
    while (this.edgeQueue.length && performance.now() < deadline) this.buildEdgeView(this.edgeQueue.shift());
    while (this.townQueue.length && performance.now() < deadline) this.buildTown(this.townQueue.shift());
    while (this.scenQueue.length && performance.now() < deadline) this.buildScenery(this.scenQueue.shift());
    if (this.poolsDirty && !this.scenQueue.length) this.rebuildPools();
    if (this.beacon) this.beacon.material.opacity = 0.22 + 0.1 * Math.sin(time * 3);
  }

  replan() {
    const { pci, pcj } = this;
    for (const [k, ch] of this.chunks) {
      const ring = Math.max(Math.abs(ch.ci - pci), Math.abs(ch.cj - pcj));
      if (ring > RINGS + 1) {
        if (ch.mesh) { this.root.remove(ch.mesh); ch.mesh.geometry.dispose(); }
        this.chunks.delete(k);
        continue;
      }
      ch.ring = ring;
      if (ring <= RINGS) ch.want = lodForRing(ring);
    }
    for (let ci = pci - RINGS; ci <= pci + RINGS; ci++) {
      for (let cj = pcj - RINGS; cj <= pcj + RINGS; cj++) {
        const k = key2(ci, cj);
        if (this.chunks.has(k)) continue;
        const ring = Math.max(Math.abs(ci - pci), Math.abs(cj - pcj));
        this.chunks.set(k, { key: k, ci, cj, lod: -1, want: lodForRing(ring), ring, mesh: null, pending: -1 });
      }
    }
    this.queue = [...this.chunks.values()].filter((ch) => ch.want !== ch.lod && ch.pending !== ch.want).sort((a, b) => a.ring - b.ring);
    this.poolsDirty = true; // which trees are near (and cast shadows) has changed
    for (const [k, sc] of this.scen) {
      if (Math.max(Math.abs(sc.ci - pci), Math.abs(sc.cj - pcj)) > SCEN_RING + 1) { this.scen.delete(k); this.poolsDirty = true; }
    }
    this.scenQueue = [];
    for (let ci = pci - SCEN_RING; ci <= pci + SCEN_RING; ci++) {
      for (let cj = pcj - SCEN_RING; cj <= pcj + SCEN_RING; cj++) {
        if (!this.scen.has(key2(ci, cj))) this.scenQueue.push({ ci, cj, ring: Math.max(Math.abs(ci - pci), Math.abs(cj - pcj)) });
      }
    }
    this.scenQueue.sort((a, b) => a.ring - b.ring);
  }

  pumpTerrain(deadline) {
    while (this.queue.length) {
      const ch = this.queue[0];
      if (this.chunks.get(ch.key) !== ch || ch.want === ch.lod || ch.pending === ch.want) { this.queue.shift(); continue; }
      if (this.worker) {
        if (this.inflight.size >= MAX_INFLIGHT) return;
        this.queue.shift();
        this.request(ch);
      } else {
        if (performance.now() > deadline) return;
        this.queue.shift();
        this.applyChunk(ch, buildChunkData(this.net, ch.ci, ch.cj, ch.want));
      }
    }
  }

  request(ch) {
    const id = ++this.jobId;
    ch.pending = ch.want;
    this.inflight.set(id, ch);
    this.worker.postMessage({ type: 'chunk', id, ci: ch.ci, cj: ch.cj, lod: ch.want });
  }

  onChunkData(d) {
    const ch = this.inflight.get(d.id);
    this.inflight.delete(d.id);
    if (!ch || this.chunks.get(ch.key) !== ch) return;
    if (ch.pending === d.lod) ch.pending = -1;
    if (ch.lod === -1 || d.lod === ch.want) this.applyChunk(ch, d);
    if (ch.lod !== ch.want && ch.pending !== ch.want && !this.queue.includes(ch)) {
      this.queue.push(ch);
      this.queue.sort((a, b) => a.ring - b.ring);
    }
    this.pumpTerrain(Infinity);
  }

  applyChunk(ch, d) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(d.col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
    g.setIndex(new THREE.BufferAttribute(d.idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.mat.terrain);
    mesh.position.set(ch.ci * CHUNK, 0, ch.cj * CHUNK);
    mesh.receiveShadow = true;
    if (ch.mesh) { this.root.remove(ch.mesh); ch.mesh.geometry.dispose(); }
    ch.mesh = mesh;
    ch.lod = d.lod;
    this.root.add(mesh);
  }

  refreshEdges(px, pz) {
    const near = this.net.edgesNear(px, pz, EDGE_R, this._near);
    for (const [id, v] of this.edgeViews) {
      if (bboxDist(v.edge, px, pz) > EDGE_DROP || this.net.edges.get(id) !== v.edge) { this.dropGroup(v.group); this.edgeViews.delete(id); }
    }
    const queued = new Set(this.edgeQueue.map((e) => e.id));
    for (const e of near) if (!this.edgeViews.has(e.id) && !queued.has(e.id)) this.edgeQueue.push(e);
    this.edgeQueue = this.edgeQueue.filter((e) => bboxDist(e, px, pz) <= EDGE_R + 100)
      .sort((a, b) => bboxDist(a, px, pz) - bboxDist(b, px, pz));
    const nodes = new Set();
    for (const e of near) { nodes.add(e.a); nodes.add(e.b); }
    for (const n of nodes) {
      const d = Math.hypot(n.x - px, n.z - pz);
      if (d < EDGE_R && !this.pads.has(n.key)) this.pads.set(n.key, this.buildPad(n));
      if (n.town && d < TOWN_R && !this.towns.has(n.key) && !this.townQueue.includes(n)) this.townQueue.push(n);
      if (n.gas && d < TOWN_R && !this.stations.has(n.key)) this.buildStation(n);
    }
    for (const [k, v] of this.stations) if (v.node !== this.dest && Math.hypot(v.st.x - px, v.st.z - pz) > TOWN_R + 300) { this.dropGroup(v.group); this.stations.delete(k); }
    for (const [k, v] of this.pads) if (Math.hypot(v.x - px, v.z - pz) > EDGE_DROP) { this.dropGroup(v.mesh); this.pads.delete(k); }
    for (const [k, v] of this.towns) if (Math.hypot(v.x - px, v.z - pz) > TOWN_R + 300) { this.dropGroup(v.mesh); this.towns.delete(k); }
  }

  dropGroup(obj) {
    this.root.remove(obj);
    obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }

  // ---------- junctions
  buildPad(n) {
    this.net.links(n);
    const geo = new THREE.CircleGeometry(n.padR, 28);
    geo.rotateX(-Math.PI / 2);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((uv.getX(i) - 0.5) * n.padR) / 1.8, ((uv.getY(i) - 0.5) * n.padR) / 1.8);
    const mesh = new THREE.Mesh(geo, this.mat.pad);
    mesh.position.set(n.x, n.y + 0.055, n.z);
    mesh.receiveShadow = true;
    this.root.add(mesh);
    return { mesh, x: n.x, z: n.z };
  }

  // ---------- one road: surface, paint, signs, posts, rails, poles, a farm
  buildEdgeView(e) {
    if (this.edgeViews.has(e.id)) return;
    const net = this.net, T = e.T, g = new THREE.Group(), P = {};
    const A = e.a, B = e.b;
    net.links(A); net.links(B);
    const la = net.linkAt(A, e), lb = net.linkAt(B, e);
    const ra = A.padR, rb = B.padR, L = e.L;
    const hw = e.type === 'highway';
    const at = (s, lat) => {
      e.sample(s, P);
      const c = Math.cos(P.theta), sn = Math.sin(P.theta);
      return { x: P.x + c * lat, y: P.y, z: P.z + sn * lat, th: P.theta, curv: P.curv };
    };

    // road surface with darker wheel tracks
    const cols = hw ? HW_COLS : RD_COLS, tracks = hw ? HW_SHADE : RD_SHADE;
    const asphalt = hw ? '#7c7a78' : '#8c8a88';
    const shoulder = hw ? '#9c9a96' : e.m > 0.4 ? '#c2b08e' : '#b3ab98';
    const road = new GeoBuilder();
    road.along(e, ra - 1.2, L - rb + 1.2, cols.length, (s, j) => {
      const o = cols[j], v = 0.94 + 0.08 * vnoise(s / 40, e.id % 977, 5);
      const sh = hw ? Math.abs(o) > 7.45 : j === 0 || j === cols.length - 1;
      return [o, 0.05, shade(sh ? shoulder : asphalt, v * tracks[j]), o / 3.6, s / 3.6];
    });
    const roadMesh = road.mesh(this.mat.road);
    roadMesh.receiveShadow = true;
    g.add(roadMesh);

    // paint
    const paint = new GeoBuilder(), Y = new THREE.Color('#f0c419'), W = new THREE.Color('#f4f4f0');
    const p0 = ra + 0.5, p1 = L - rb - 0.5;
    const line = (lat, w, s0, s1, c) => paint.along(e, s0, s1, 2, (_, j) => [lat + (j - 0.5) * w, 0.075, c]);
    const dashed = (lat, w, dash, gap, c) => { for (let s = p0 + 4; s + dash < p1; s += dash + gap) line(lat, w, s, s + dash, c); };
    if (hw) { line(-0.16, 0.12, p0, p1, Y); line(0.16, 0.12, p0, p1, Y); dashed(-3.6, 0.13, 3, 9, W); dashed(3.6, 0.13, 3, 9, W); }
    else if (e.type === 'mountain') { line(-0.12, 0.1, p0, p1, Y); line(0.12, 0.1, p0, p1, Y); }
    else dashed(0, 0.12, 6, 6, Y);
    line(-T.edgeLine, 0.14, p0, p1, W);
    line(T.edgeLine, 0.14, p0, p1, W);
    if (lb?.stop) paint.along(e, L - rb - 2.2, L - rb - 1.6, 2, (_, j) => [j ? T.edgeLine : 0.25, 0.08, W]);
    if (la?.stop) paint.along(e, ra + 1.6, ra + 2.2, 2, (_, j) => [j ? -0.25 : -T.edgeLine, 0.08, W]);
    const paintMesh = paint.mesh(this.mat.paint);
    paintMesh.receiveShadow = true;
    g.add(paintMesh);

    const props = new Batch(), plates = new Plates(), backs = new Plates(), boxes = [];
    const sl = T.half + 0.7;
    const sign = (slot, s, lat, facing, w, h, height = 2.1, flip = false) => {
      const q = at(s, lat), ry = -q.th + (facing < 0 ? Math.PI : 0);
      props.box(q.x, q.y + height / 2, q.z, 0.08, height, 0.08, ry, POST);
      plates.add(q.x, q.y + height, q.z, ry, w, h, slot, flip, 0.06);
      backs.add(q.x, q.y + height, q.z, ry + Math.PI, w, h, slot, !flip, -0.03);
    };
    const long = L > ra + rb + 380;
    if (lb?.stop) { sign(0, L - rb - 1.9, sl, 1, 0.9, 0.9); if (long) sign(4, L - rb - 160, sl, 1, 1.15, 1.15); }
    else if (B.links.length >= 3 && long) sign(6, L - rb - 220, sl, 1, 1.15, 1.15);
    if (la?.stop) { sign(0, ra + 1.9, -sl, -1, 0.9, 0.9); if (long) sign(4, ra + 160, -sl, -1, 1.15, 1.15); }
    else if (A.links.length >= 3 && long) sign(6, ra + 220, -sl, -1, 1.15, 1.15);
    // speed limit: just after every junction in both directions, then repeated along the road
    const limitSlot = { 110: 1, 90: 2, 70: 3 }[T.limit];
    const clear = (d) => Math.abs(d - 160) > 30 && Math.abs(d - 220) > 30; // keep clear of the junction warnings
    if (L - ra - rb > 90) {
      for (let s = ra + 30; s < L - rb - 50; s += 550) if (s === ra + 30 || clear(L - rb - s)) sign(limitSlot, s, sl, 1, 1.25, 1.25, 2.3);
      for (let s = L - rb - 30; s > ra + 50; s -= 550) if (s === L - rb - 30 || clear(s - ra)) sign(limitSlot, s, -sl, -1, 1.25, 1.25, 2.3);
    }

    // chevrons on the outside of sharp curves, facing both directions
    if (!hw) {
      for (let s = ra + 40; s < L - rb - 40; s += 24) {
        const k = at(s, 0).curv;
        if (Math.abs(k) < 1 / 115) continue;
        const right = k > 0, q = at(s, right ? -sl : sl), ry = -q.th;
        props.box(q.x, q.y + 0.65, q.z, 0.07, 1.3, 0.07, ry, POST);
        plates.add(q.x, q.y + 1.3, q.z, ry, 0.6, 0.75, 5, !right, 0.05);
        plates.add(q.x, q.y + 1.3, q.z, ry + Math.PI, 0.6, 0.75, 5, right, 0.05);
      }
    }

    // guard rails where the ground falls away beside the road
    const rail = new Uint8Array(e.n);
    if (e.m > 0.08 || hw) {
      for (let i = 0; i < e.n; i++) {
        const s = i * e.step;
        if (s < ra + 10 || s > L - rb - 10) continue;
        for (const side of [-1, 1]) {
          const q = at(s, side * (T.half + 9));
          if (e.y[i] - net.height(q.x, q.z) > 3.5) rail[i] |= side < 0 ? 1 : 2;
        }
      }
      for (const bit of [1, 2]) tidyRuns(rail, bit, Math.ceil((ra + 6) / e.step), Math.floor((L - rb - 6) / e.step));
    }
    e.rail = rail;
    for (let i = 0; i < e.n - 1; i++) {
      for (const [bit, side] of [[1, -1], [2, 1]]) {
        if (!(rail[i] & bit) || !(rail[i + 1] & bit)) continue;
        const lat = side * (T.half + 0.35);
        const q0 = at(i * e.step, lat), q1 = at((i + 1) * e.step, lat);
        const len = Math.hypot(q1.x - q0.x, q1.z - q0.z);
        const ry = -Math.atan2(q1.x - q0.x, -(q1.z - q0.z)), rx = Math.atan2(q1.y - q0.y, len);
        props.box((q0.x + q1.x) / 2, (q0.y + q1.y) / 2 + 0.62, (q0.z + q1.z) / 2, 0.06, 0.32, len + 0.06, ry, RAIL, rx);
        if (i % 2 === 0) props.box(q0.x, q0.y + 0.36, q0.z, 0.12, 0.75, 0.12, ry, '#8d939a');
      }
    }

    // reflector posts (not where there is a rail)
    for (let s = ra + 25; s < L - rb - 10; s += 50) {
      const i = Math.round(s / e.step);
      for (const side of [-1, 1]) {
        if (rail[i] & (side < 0 ? 1 : 2)) continue;
        const q = at(s, side * (T.half + 0.3)), ry = -q.th;
        props.box(q.x, q.y + 0.5, q.z, 0.1, 1.0, 0.1, ry, WHITE);
        props.box(q.x, q.y + 0.86, q.z, 0.12, 0.15, 0.12, ry, side > 0 ? '#ff7a1a' : '#ffd23a');
      }
    }

    // telephone poles and sagging wires along flatland country roads
    if (e.poles && L > ra + rb + 80) {
      const wires = [];
      let prev = null;
      for (let s = ra + 20; s < L - rb - 20; s += 45) {
        const q = at(s, e.poles * (T.half + 4.5)), y = net.height(q.x, q.z), ry = -q.th;
        props.box(q.x, y + 3.6, q.z, 0.24, 8.2, 0.24, ry, WOOD);
        props.box(q.x, y + 7.3, q.z, 1.9, 0.12, 0.14, ry, WOOD);
        const c = Math.cos(q.th), sn = Math.sin(q.th);
        const tops = [-0.8, 0, 0.8].map((o) => [q.x + c * o, y + (o ? 7.42 : 7.75), q.z + sn * o]);
        if (prev) {
          for (let k = 0; k < 3; k++) {
            const a = prev[k], b = tops[k], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.7, (a[2] + b[2]) / 2];
            wires.push(...a, ...m, ...m, ...b);
          }
        }
        prev = tops;
      }
      if (wires.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
        g.add(new THREE.LineSegments(wg, this.mat.wire));
      }
    }

    // town name boards on the way in
    const board = (n, s, lat, facing) => {
      const q = at(s, lat), ry = -q.th + (facing < 0 ? Math.PI : 0);
      const c = Math.cos(ry), sn = Math.sin(ry);
      for (const o of [-1.3, 1.3]) props.box(q.x + c * o, q.y + 1.1, q.z - sn * o, 0.08, 2.2, 0.08, ry, POST);
      props.box(q.x, q.y + 2.55, q.z, 3.4, 0.85, 0.04, ry, '#7d8287');
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 0.78), this.nameMat(n.name));
      plate.position.set(q.x + sn * 0.04, q.y + 2.55, q.z + c * 0.04);
      plate.rotation.y = ry;
      g.add(plate);
    };
    if (B.town && L > rb + 320) board(B, L - rb - 250, T.half + 1.8, 1);
    if (A.town && L > ra + 320) board(A, ra + 250, -(T.half + 1.8), -1);

    if (e.farm) this.buildFarm(e, props, boxes);

    if (!props.empty) {
      const m = props.mesh(this.mat.props);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    if (plates.pos.length) {
      const m = plates.mesh(this.mat.signs);
      m.castShadow = true;
      g.add(m, backs.mesh(this.mat.backs));
    }
    this.root.add(g);
    this.edgeViews.set(e.id, { edge: e, group: g, boxes });
  }

  nameMat(name) {
    let m = this.nameMats.get(name);
    if (m) return m;
    const tex = signTex(256, 60, (c, w, h) => {
      c.fillStyle = '#1f6b3a'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#fff'; c.lineWidth = 3; c.strokeRect(4, 4, w - 8, h - 8);
      c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `bold ${name.length > 12 ? 24 : 30}px sans-serif`;
      c.fillText(name, w / 2, h / 2 + 1);
    });
    m = new THREE.MeshLambertMaterial({ map: tex, side: DS });
    this.nameMats.set(name, m);
    return m;
  }

  buildFarm(e, b, boxes) {
    const f = e.farm, T = e.T, P = e.sample(f.s, {});
    const th = P.theta, c = Math.cos(th), sn = Math.sin(th), fx = Math.sin(th), fz = -Math.cos(th);
    const at = (along, lat) => [P.x + fx * along + c * lat, P.z + fz * along + sn * lat];
    const side = f.side, ry = -th, front = -side;
    const rnd = mulberry32(f.seed);
    let [x, z] = at(-8, side * (T.half + 22));
    house(b, x, this.net.height(x, z), z, ry, 7, 10, 3.4, WALLS[Math.floor(rnd() * WALLS.length)], ROOFS[Math.floor(rnd() * ROOFS.length)], front);
    boxes.push({ x, z, hx: 3.8, hz: 5.3, th });
    [x, z] = at(14, side * (T.half + 32));
    barn(b, x, this.net.height(x, z), z, ry, 12, 16, front);
    boxes.push({ x, z, hx: 6.4, hz: 8.4, th });
    [x, z] = at(27, side * (T.half + 30));
    const y = this.net.height(x, z);
    b.shape(TPL.cyl, x, y + 5, z, 4.4, 12, 4.4, 0, '#c9c9c4');
    b.shape(TPL.cone, x, y + 12.2, z, 4.6, 2.4, 4.6, 0, '#8a8f94');
    boxes.push({ x, z, hx: 2.4, hz: 2.4, th: 0 });
  }

  // ---------- towns: houses and shops along every road for ~230 m from the junction
  buildTown(n) {
    if (this.towns.has(n.key)) return;
    const net = this.net, b = new Batch(), boxes = [];
    const rnd = mulberry32((n.key % 2147483647) ^ net.seed);
    const P = {};
    const st = n.gas ? stationOf(net, n) : null;
    for (const l of net.links(n)) {
      const e = l.edge, T = e.T;
      for (const side of [-1, 1]) {
        let d = n.padR + 10 + rnd() * 6;
        while (d < 230) {
          const shop = d < 110 && rnd() < 0.6;
          const fw = shop ? 11 + rnd() * 6 : 7 + rnd() * 4, dp = shop ? 10 + rnd() * 4 : 7 + rnd() * 3;
          const setback = shop ? 4 + rnd() * 2 : 7 + rnd() * 6;
          const wall = WALLS[Math.floor(rnd() * WALLS.length)], roof = ROOFS[Math.floor(rnd() * ROOFS.length)], accent = ACCENTS[Math.floor(rnd() * ACCENTS.length)];
          const s = l.atA ? d + fw / 2 : e.L - d - fw / 2;
          d += fw + 3 + rnd() * 7;
          if (s < 0 || s > e.L) break;
          e.sample(s, P);
          const lat = side * (T.half + setback + dp / 2);
          const x = P.x + Math.cos(P.theta) * lat, z = P.z + Math.sin(P.theta) * lat;
          const big = Math.max(fw, dp) / 2;
          if (Math.hypot(x - n.x, z - n.z) < n.padR + 8 + big) continue;
          if (st && onStation(st, x, z, big + 3)) continue;
          const q = net.nearestRoad(x, z, 40);
          if (q && q.edge !== e && q.d < q.edge.T.half + 3 + big) continue;
          const y = net.height(x, z), ry = -P.theta;
          if (shop) shopFront(b, x, y, z, ry, dp, fw, wall, accent, -side);
          else house(b, x, y, z, ry, dp, fw, 3 + rnd() * 1.2, wall, roof, -side);
          boxes.push({ x, z, hx: dp / 2, hz: fw / 2, th: P.theta });
        }
      }
    }
    const mesh = b.mesh(this.mat.props);
    mesh.castShadow = mesh.receiveShadow = true;
    this.root.add(mesh);
    this.towns.set(n.key, { mesh, boxes, x: n.x, z: n.z });
  }

  // ---------- trees and rocks
  buildScenery({ ci, cj }) {
    const k = key2(ci, cj);
    if (this.scen.has(k)) return;
    const net = this.net, x0 = ci * CHUNK, z0 = cj * CHUNK;
    net.edgesNear(x0 + CHUNK / 2, z0 + CHUNK / 2, CHUNK * 0.71 + 260, this._near2 || (this._near2 = []));
    const rnd = mulberry32(Math.floor(hash3(ci, cj, net.seed + 61) * 4294967296));
    const trees = [], rocks = [], col = [], info = {};
    for (let n = 0; n < 150; n++) {
      const x = x0 + rnd() * CHUNK, z = z0 + rnd() * CHUNK, r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd();
      net.heightInfo(x, z, info);
      if (info.d - info.half < 7) continue;
      const i0 = Math.floor(x / 1100), j0 = Math.floor(z / 1100);
      let blocked = false;
      for (let a = 0; a < 2 && !blocked; a++) for (let b = 0; b < 2; b++) {
        const nd = net.node(i0 + a, j0 + b);
        if (Math.hypot(x - nd.x, z - nd.z) < (nd.town ? 270 : nd.gas ? 95 : 80)) { blocked = true; break; }
      }
      if (blocked) continue;
      const h = info.h, m = info.m;
      const slope = Math.hypot(net.height(x + 3, z) - h, net.height(x, z + 3) - h) / 3;
      if (m < 0.35) {
        const wood = fbm(x / 650, z / 650, net.seed + 71, 2);
        if (slope > 0.6 || r1 > (wood > 0.6 ? 0.85 : 0.05)) continue;
        trees.push(x, h, z, 6 + r2 * 7, r3 < 0.15 + m ? 0 : 1, r4);
        col.push(x, z, 0.6);
      } else if (slope > 0.9 || h > 470) {
        if (r1 < 0.12) { const size = 1 + r2 * 2.5; rocks.push(x, h, z, size, r4); col.push(x, z, size); }
      } else if (r1 < 0.12 + 0.68 * (1 - smooth(300, 440, h))) {
        trees.push(x, h, z, 6 + r2 * 9, r3 < 0.9 ? 0 : 1, r4);
        col.push(x, z, 0.6);
      } else if (r1 > 0.95) {
        const size = 0.8 + r2 * 1.8;
        rocks.push(x, h, z, size, r4);
        col.push(x, z, size);
      }
    }
    this.scen.set(k, { ci, cj, trees, rocks, col });
    this.poolsDirty = true;
  }

  rebuildPools() {
    this.poolsDirty = false;
    const [near, far] = this.pools;
    const ring = (sc) => Math.max(Math.abs(sc.ci - this.pci), Math.abs(sc.cj - this.pcj));
    this.fillPool(near, (sc) => ring(sc) <= near.ring);
    this.fillPool(far, (sc) => ring(sc) > near.ring);
  }

  fillPool(P, take) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
    const c = new THREE.Color(), eu = new THREE.Euler();
    const CON = ['#3d5e2a', '#2f5226', '#4b6b30', '#56703a', '#3a4f2a'].map((h) => new THREE.Color(h));
    const DEC = ['#5a7f2e', '#4f7a2a', '#6d8f3a', '#7a9440', '#45702c'].map((h) => new THREE.Color(h));
    const RCK = ['#8a8077', '#7b746c', '#9a9088', '#6e675f'].map((h) => new THREE.Color(h));
    let nc = 0, nb = 0, nt = 0, nr = 0;
    const capC = P.cone.instanceMatrix.count, capB = P.ball.instanceMatrix.count, capT = P.trunk.instanceMatrix.count, capR = P.rock.instanceMatrix.count;
    q.identity();
    for (const sc of this.scen.values()) {
      if (!take(sc)) continue;
      const T = sc.trees;
      for (let k = 0; k < T.length; k += 6) {
        const x = T[k], y = T[k + 1], z = T[k + 2], hgt = T[k + 3], type = T[k + 4], sh = T[k + 5];
        if (nt >= capT) break;
        if (type === 0 && nc < capC) {
          const rad = hgt * (0.26 + sh * 0.1);
          m4.compose(v.set(x, y + hgt * 0.15 + hgt / 2, z), q, s.set(rad, hgt, rad));
          P.cone.setMatrixAt(nc, m4);
          P.cone.setColorAt(nc++, c.copy(CON[k % 5]).multiplyScalar(0.85 + sh * 0.3));
          m4.compose(v.set(x, y + hgt * 0.15 - 0.3, z), q, s.set(1, hgt * 0.3 + 0.6, 1));
          P.trunk.setMatrixAt(nt++, m4);
        } else if (type === 1 && nb < capB) {
          const rad = hgt * (0.3 + sh * 0.12);
          m4.compose(v.set(x, y + hgt * 0.62, z), q, s.set(rad, rad * 0.85, rad));
          P.ball.setMatrixAt(nb, m4);
          P.ball.setColorAt(nb++, c.copy(DEC[k % 5]).multiplyScalar(0.85 + sh * 0.3));
          m4.compose(v.set(x, y + hgt * 0.25 - 0.3, z), q, s.set(1.4, hgt * 0.5 + 0.6, 1.4));
          P.trunk.setMatrixAt(nt++, m4);
        }
      }
      const R = sc.rocks;
      for (let k = 0; k < R.length && nr < capR; k += 5) {
        const size = R[k + 3], sh = R[k + 4];
        m4.compose(v.set(R[k], R[k + 1] + size * 0.15, R[k + 2]), new THREE.Quaternion().setFromEuler(eu.set(sh * 3, sh * 7, sh * 5)), s.set(size * 1.2, size * 0.7, size));
        P.rock.setMatrixAt(nr, m4);
        P.rock.setColorAt(nr++, RCK[k % 4]);
      }
    }
    P.cone.count = nc; P.ball.count = nb; P.trunk.count = nt; P.rock.count = nr;
    for (const m of [P.cone, P.ball, P.trunk, P.rock]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  // What (if anything) the car at (x,z) with radius r runs into off the road.
  hitTest(x, z, r) {
    const ci = Math.floor(x / CHUNK), cj = Math.floor(z / CHUNK);
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const sc = this.scen.get(key2(ci + a, cj + b));
        if (!sc) continue;
        const C = sc.col;
        for (let k = 0; k < C.length; k += 3) {
          const dx = C[k] - x, dz = C[k + 1] - z, rr = r + C[k + 2];
          if (dx * dx + dz * dz < rr * rr) return 'tree';
        }
      }
    }
    const inBox = (bx) => {
      const dx = x - bx.x, dz = z - bx.z, c = Math.cos(bx.th), s = Math.sin(bx.th);
      return Math.abs(dx * c + dz * s) < bx.hx + r && Math.abs(dx * s - dz * c) < bx.hz + r;
    };
    for (const t of this.towns.values()) if (Math.hypot(t.x - x, t.z - z) < 400) for (const bx of t.boxes) if (inBox(bx)) return 'building';
    for (const v of this.edgeViews.values()) for (const bx of v.boxes) if (inBox(bx)) return 'building';
    for (const v of this.stations.values()) for (const bx of v.boxes) if (inBox(bx)) return v.pump ? 'pump' : 'building';
    return null;
  }

  // The gas station whose forecourt or driveway (x,z) is on or near, if any.
  stationNear(x, z, pad = 12) {
    for (const v of this.stations.values()) if (onStation(v.st, x, z, pad)) return v;
    return null;
  }

  // ---------- gas stations (one at every gas junction) and the beacon over the one you're driving to
  buildStation(n) {
    if (this.stations.has(n.key)) return this.stations.get(n.key);
    const st = stationOf(this.net, n);
    const g = new THREE.Group();
    g.position.set(st.x, n.y, st.z);
    g.rotation.y = -st.th; // local -Z faces the junction
    const b = new Batch(), I = GAS.island;
    b.box(0, -0.95, 0, GAS.hx * 2, 2, GAS.hz * 2, 0, '#8d8a85');                        // forecourt
    const dLen = -GAS.hz - st.driveEnd;
    b.box(0, -0.965, -GAS.hz - dLen / 2, 12, 2, dLen, 0, '#86847f');                    // driveway (under road & pad)
    for (const x of [-9.6, -0.15, 9.45]) b.box(x, 0.055, -3, 0.15, 0.02, 9, 0, '#e9e4d0'); // bay lines
    b.box(0, 2.05, 9, 14, 4, 7, 0, '#efe7d6');                                           // shop
    b.box(0, 4.2, 9, 14.6, 0.3, 7.6, 0, '#c0392b');
    b.box(-1.5, 1.65, 5.47, 8, 1.6, 0.06, 0, '#2c3a48');
    b.box(4.6, 1.15, 5.47, 1.4, 2.2, 0.06, 0, '#24303c');
    b.box(0, 3.55, 5.46, 10, 0.7, 0.06, 0, '#1b3f9c');
    b.box(0, 5.35, -3, 17, 0.6, 9.5, 0, '#f4f4f4');                                      // canopy
    b.box(0, 5.1, -3, 17.05, 0.22, 9.55, 0, '#1b3f9c');
    for (const x of [-6.5, -2.5, 2.5, 6.5]) for (const z of [-5.5, -0.5]) b.box(x, 5.03, z, 1.2, 0.04, 0.5, 0, '#fffbe0');
    for (const ix of [-I, I]) {
      b.box(ix, 0.15, -3, 1.4, 0.3, 4.6, 0, '#bdbdbd');                                  // island
      for (const z of [-5.35, -0.65]) b.box(ix, 0.17, z, 1.42, 0.34, 0.3, 0, '#e0b400');
      b.box(ix, 2.8, -3, 0.35, 5.0, 0.35, 0, '#cccccc');                                // canopy column
      for (const pz of [-4.2, -1.8]) {                                                  // two pumps, faces to both lanes
        b.box(ix, 1.15, pz, 0.6, 1.7, 0.9, 0, '#c0392b');
        b.box(ix, 2.15, pz, 0.62, 0.32, 0.92, 0, '#f2f2f2');
        for (const sd of [-1, 1]) {
          b.box(ix + sd * 0.31, 1.62, pz, 0.02, 0.4, 0.62, 0, '#1a1f26');
          b.box(ix + sd * 0.322, 1.7, pz, 0.01, 0.07, 0.42, 0, '#b6ff8a');
          b.box(ix + sd * 0.33, 1.0, pz + 0.28, 0.05, 0.95, 0.05, 0, '#141414');           // hose
          b.box(ix + sd * 0.35, 1.28, pz + 0.3, 0.09, 0.2, 0.13, 0, '#262626');           // nozzle in its holster
        }
      }
    }
    b.box(-12.5, 3.2, -10.5, 0.35, 6.4, 0.35, 0, '#9a9a9a');                            // sign pole
    const mesh = b.mesh(this.mat.props);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    if (!this.gasSign) {
      this.gasSign = new THREE.MeshLambertMaterial({ side: DS, map: signTex(128, 64, (c, w, h) => {
        c.fillStyle = '#1b3f9c'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#ffd400'; c.lineWidth = 4; c.strokeRect(3, 3, w - 6, h - 6);
        c.fillStyle = '#ffd400'; c.font = 'bold 34px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('GAS ★', w / 2, h / 2 + 2);
      }) });
      this.ownTex.push(this.gasSign.map);
      this.mat.gasSign = this.gasSign;
    }
    for (const [pz, rot] of [[-10.7, Math.PI], [-10.3, 0]]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), this.gasSign);
      plate.position.set(-12.5, 7.2, pz);
      plate.rotation.y = rot;
      g.add(plate);
    }
    this.root.add(g);
    // collision boxes in world space
    const box = (lx, lz, hx, hz, pump = false) => ({ ...stationWorld(st, lx, lz), hx, hz, th: st.th, pump });
    const boxes = [box(0, 9, 7.2, 3.7), box(-I, -3, 0.7, 2.3, true), box(I, -3, 0.7, 2.3, true), box(-12.5, -10.5, 0.3, 0.3)];
    const v = { node: n, st, group: g, boxes };
    this.stations.set(n.key, v);
    return v;
  }

  setDestination(n) {
    this.dest = n;
    const v = this.buildStation(n);
    if (!this.beacon) {
      this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 700, 16, 1, true), new THREE.MeshBasicMaterial({
        color: '#59ff7a', transparent: true, opacity: 0.28, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: DS,
      }));
      this.mat.beacon = this.beacon.material;
      this.root.add(this.beacon);
    }
    this.beacon.position.set(v.st.x, n.y + 350, v.st.z);
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.scene.remove(this.root);
    const geos = new Set(), mats = new Set();
    this.root.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) mats.add(o.material);
    });
    geos.forEach((g) => g.dispose());
    for (const m of Object.values(this.mat)) mats.add(m);
    mats.forEach((m) => { if (m !== VEH_LIT && m !== VEH_GLOW) m.dispose(); });
    this.ownTex.forEach((t) => t.dispose());
    for (const m of this.nameMats.values()) m.map.dispose();
  }
}

// Guard rail flags: bridge short gaps, drop tiny pieces, keep clear of junction pads.
function tidyRuns(f, bit, lo, hi) {
  const n = f.length, d = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (f[i] & bit) for (let k = -3; k <= 3; k++) if (i + k >= 0 && i + k < n) d[i + k] = 1;
  for (let i = 0; i < n;) {
    if (!d[i]) { i++; continue; }
    let j = i;
    while (j < n && d[j]) j++;
    if (j - i < 8) for (let k = i; k < j; k++) d[k] = 0;
    i = j;
  }
  for (let i = 0; i < n; i++) f[i] = d[i] && i >= lo && i <= hi ? f[i] | bit : f[i] & ~bit;
}

