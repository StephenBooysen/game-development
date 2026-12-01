// Procedural open world for the OPEN ROAD mode: a natural terrain height field (flatlands and
// mountains), a road network of highways, country roads and mountain passes laid on a jittered
// grid, junctions with stop signs, and the spatial queries the game needs (ground height at a
// point, nearest road). Pure JS (no DOM or Three.js) so it runs in a worker and in Node tests.
// Everything is a deterministic function of the seed, so the world can be generated lazily.
import { mulberry32 } from './track.js';

export const CELL = 1100;            // road grid spacing (m)
export const STEP = 4;               // edge sample spacing (m)
const HW_ROW = 4, HW_COL = 5;        // every 4th grid row / 5th column carries a highway
const BUCKET = 128;                  // spatial hash cell for road segments (m)
const W_MIN = 20, W_MAX = 240;       // cut / fill blend width beside a road (m)
const REACH = 11.5 + W_MAX + STEP;   // furthest a road can reshape the ground
const NODE_G = 0.042;                // steepest straight-line slope between junction heights
const LEVEL_MIN = -6;                // lowest value terrain() can return for out.level
const KO = 32768;
export const key2 = (i, j) => (i + KO) * 65536 + (j + KO);

// Speeds are mph (the physics unit); limits are km/h (what the player sees).
export const ROAD_TYPES = {
  highway: { id: 'highway', lanes: 2, edgeLine: 7.3, half: 10, limit: 110, minR: 500, maxGrade: 0.06, amp: 0.03, ks: [1, 3], speed: [62, 74] },
  country: { id: 'country', lanes: 1, edgeLine: 3.5, half: 5.2, limit: 90, minR: 130, maxGrade: 0.08, amp: 0.1, ks: [1, 5], speed: [44, 55] },
  mountain: { id: 'mountain', lanes: 1, edgeLine: 3.5, half: 5.2, limit: 70, minR: 36, maxGrade: 0.1, amp: 0.15, ks: [3, 7], speed: [30, 41] },
};
export const laneX = (lane) => 1.8 + 3.6 * lane; // lane centre from the middle of the road

// ---------------------------------------------------------------- noise
export function hash3(a, b, c) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x2545f491);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function vnoise(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z);
  let u = x - xi, v = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash3(xi, zi, s), b = hash3(xi + 1, zi, s), c = hash3(xi, zi + 1, s), d = hash3(xi + 1, zi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, z, s, oct) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * vnoise(x, z, s + o * 101);
    norm += amp; amp *= 0.5;
    x = x * 2.03 + 17.1; z = z * 2.03 - 9.7;
  }
  return sum / norm;
}

// Sharp-crested noise for mountain ranges.
function ridged(x, z, s, oct) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) {
    const n = 1 - Math.abs(vnoise(x, z, s + o * 131) * 2 - 1);
    sum += n * n * amp;
    norm += amp; amp *= 0.5;
    x = x * 2.1 + 5.3; z = z * 2.1 + 1.9;
  }
  return sum / norm;
}

export const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
export const wrapAngle = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

const PRE = ['PINE', 'OAK', 'ELM', 'CEDAR', 'MAPLE', 'STONE', 'RED', 'SILVER', 'IRON', 'GOLD', 'ASH', 'BIRCH',
  'WILLOW', 'MILL', 'FAIR', 'GREEN', 'CLEAR', 'EAGLE', 'FOX', 'BEAR', 'DEER', 'HAWK', 'ROCK', 'SANDY',
  'COPPER', 'WOLF', 'HIGH', 'LONG', 'ELK', 'RAVEN', 'AMBER', 'FROST'];
const SUF = ['VALE', 'FIELD', 'RIDGE', 'BROOK', 'FORD', 'VILLE', 'TON', 'WOOD', 'CREEK', 'SPRINGS', 'FALLS',
  'HAVEN', 'HOLLOW', 'PORT', 'BURG', 'DALE', 'GROVE', 'BEND', 'MEADOW', 'LAKE'];
const PLACE = ['PASS', 'SUMMIT', 'GAP', 'LOOKOUT', 'JUNCTION', 'CROSSING', 'CORNERS', 'FORKS'];

// Each node always keeps two of its four roads (0 east, 1 south, 2 west, 3 north) so there are no dead ends.
const KEEP = [[0, 2], [0, 2], [1, 3], [1, 3], [0, 1], [1, 2], [2, 3], [3, 0]];

const bboxDist = (e, x, z) => Math.hypot(Math.max(e.minX - x, 0, x - e.maxX), Math.max(e.minZ - z, 0, z - e.maxZ));

// ---------------------------------------------------------------- road network
export class RoadNetwork {
  constructor(seed) {
    this.seed = seed | 0;
    this.nodes = new Map();
    this.sites = new Map();    // junction positions and their unconstrained heights
    this.edges = new Map();    // id -> Edge, or null where the grid has no road
    this.buckets = new Map();  // spatial hash -> [{ e, runs: [i0, i1, ...], bbox, y range }]
    this._t = {}; this._hi = {}; this._P = {};
    this._ce = []; this._cd = []; this._cy = [];
  }

  // ---------- natural terrain
  mask(x, z) { return smooth(0.45, 0.6, fbm(x / 9000, z / 9000, this.seed + 7, 3)); } // 0 flatlands .. 1 mountains

  // Fills out.m (mountain mask), out.plains, out.level (smooth height roads aim for); returns the raw ground height.
  terrain(x, z, out) {
    const m = this.mask(x, z);
    const plains = (fbm(x / 1700, z / 1700, this.seed + 3, 3) - 0.5) * 14;
    let level = plains * 0.8, h = plains;
    if (m > 0.001) {
      const base = fbm(x / 6000, z / 6000, this.seed + 41, 2);
      const r = ridged(x / 2300, z / 2300, this.seed + 11, 4);
      level += m * (30 + base * 340);
      h += m * (20 + base * 250 + Math.pow(r, 1.5) * 650);
    }
    out.m = m; out.plains = plains; out.level = level;
    return h;
  }

  // ---------- grid nodes (junctions)
  // Where junction (i,j) sits and the height the terrain suggests for it.
  site(i, j) {
    const k = key2(i, j);
    let st = this.sites.get(k);
    if (st) return st;
    const s = this.seed;
    let jx = (hash3(i, j, s + 1) - 0.5) * 0.4 * CELL, jz = (hash3(i, j, s + 2) - 0.5) * 0.4 * CELL;
    if (j % HW_ROW === 0) jz *= 0.1;  // keep highways straight-ish
    if (i % HW_COL === 0) jx *= 0.1;
    const x = i * CELL + jx, z = j * CELL + jz, t = this._ts || (this._ts = {});
    this.terrain(x, z, t);
    st = { x, z, level: t.level, m: t.m };
    this.sites.set(k, st);
    return st;
  }

  // Junction heights climb at most NODE_G per metre between any two junctions, so every road can join
  // its ends within its grade limit. This is the highest such surface under the terrain's own level:
  // min over junctions q of (level(q) + NODE_G * distance). Junctions further than the search radius
  // cannot win (the level is never below LEVEL_MIN), so the result is exact.
  nodeHeight(i, j, st) {
    let y = st.level;
    for (let r = 1; NODE_G * (r - 0.4) * CELL < y - LEVEL_MIN; r++) {
      for (let di = -r; di <= r; di++) {
        const edge = di === -r || di === r;
        for (let dj = -r; dj <= r; dj += edge ? 1 : 2 * r) {
          const q = this.site(i + di, j + dj);
          const v = q.level + NODE_G * Math.hypot(q.x - st.x, q.z - st.z);
          if (v < y) y = v;
        }
      }
    }
    return y;
  }

  node(i, j) {
    const k = key2(i, j);
    let n = this.nodes.get(k);
    if (n) return n;
    const s = this.seed;
    const hwRow = j % HW_ROW === 0, hwCol = i % HW_COL === 0;
    const t = this.site(i, j), x = t.x, z = t.z;
    const town = t.m < 0.2 && !(hwRow && hwCol) && hash3(i, j, s + 3) < 0.22;
    // gas stations: most towns have one, and some lonely junctions (more of them in the mountains)
    const hg = hash3(i, j, s + 41);
    const gas = town ? hg < 0.75 : hg < (t.m > 0.45 ? 0.4 : 0.17);
    const h1 = hash3(i, j, s + 4), h2 = hash3(i, j, s + 5);
    const name = town ? PRE[Math.floor(h1 * PRE.length)] + SUF[Math.floor(h2 * SUF.length)]
      : `${PRE[Math.floor(h1 * PRE.length)]} ${PLACE[(t.m > 0.5 ? 0 : 4) + Math.floor(h2 * 4)]}`;
    n = {
      key: k, i, j, x, z, y: this.nodeHeight(i, j, t), m: t.m, hw: hwRow || hwCol, town, name, gas, st: null,
      links: null, padR: 8, flatR: town ? 110 : gas ? 72 : 34, stops: false, watch: null, busyUntil: 0,
    };
    this.nodes.set(k, n);
    return n;
  }

  keeps(i, j, side) {
    const p = KEEP[Math.floor(hash3(i, j, this.seed + 17) * KEEP.length)];
    return p[0] === side || p[1] === side;
  }

  // Is there a road from node (i,j) east (dir 0) or south (dir 1)? Cheap: no geometry is built.
  hasEdge(i, j, dir) {
    if (dir === 0 ? j % HW_ROW === 0 : i % HW_COL === 0) return true;
    const i2 = dir === 0 ? i + 1 : i, j2 = dir === 0 ? j : j + 1;
    if (this.keeps(i, j, dir === 0 ? 0 : 1) || this.keeps(i2, j2, dir === 0 ? 2 : 3)) return true;
    const mm = (this.node(i, j).m + this.node(i2, j2).m) / 2;
    return hash3(i, j, this.seed + 13 + dir * 7) > 0.12 + 0.45 * mm; // sparser in the mountains
  }

  edge(i, j, dir) {
    const id = key2(i, j) * 2 + dir;
    let e = this.edges.get(id);
    if (e !== undefined) return e;
    e = this.hasEdge(i, j, dir) ? new Edge(this, id, i, j, dir) : null;
    this.edges.set(id, e);
    return e;
  }

  // Roads meeting at a node, with right of way. Builds the neighbouring edges if needed.
  links(n) {
    if (n.links) return n.links;
    const { i, j } = n;
    const L = [];
    const add = (e, atA) => {
      if (!e) return;
      L.push({ edge: e, atA, node: n, other: atA ? e.b : e.a, angle: atA ? e.th[0] : e.th[e.n - 1] + Math.PI, stop: false });
    };
    add(this.edge(i, j, 0), true);
    add(this.edge(i - 1, j, 0), false);
    add(this.edge(i, j, 1), true);
    add(this.edge(i, j - 1, 1), false);
    const hw = L.filter((l) => l.edge.type === 'highway').length;
    if (hw && hw < L.length) L.forEach((l) => { l.stop = l.edge.type !== 'highway'; }); // side roads give way
    else if (L.length >= 3) {
      if (hw || hash3(i, j, this.seed + 23) < 0.6) L.forEach((l) => { l.stop = true; }); // all-way stop
      else {
        // two-way stop: the straightest pair keeps priority
        let best = -1, p = null, q = null;
        for (const a of L) for (const b of L) {
          if (a === b) continue;
          const d = Math.abs(wrapAngle(a.angle - b.angle));
          if (d > best) { best = d; p = a; q = b; }
        }
        L.forEach((l) => { l.stop = l !== p && l !== q; });
      }
    }
    n.padR = L.reduce((r, l) => Math.max(r, l.edge.T.half + 3), 8);
    n.stops = L.some((l) => l.stop);
    n.watch = null;
    if (n.stops && hash3(i, j, this.seed + 31) < 0.35) {
      const free = L.filter((l) => !l.stop);
      const pool = free.length ? free : L;
      n.watch = pool[Math.floor(hash3(i, j, this.seed + 37) * pool.length)]; // a police car parked on this approach
    }
    n.links = L;
    return L;
  }

  linkAt(n, e) { return this.links(n).find((l) => l.edge === e && (l.atA ? e.a : e.b) === n) || null; }

  // Edges whose bounds come within r of (x,z). Generates them on demand.
  edgesNear(x, z, r, out = []) {
    out.length = 0;
    const i0 = Math.floor((x - r) / CELL) - 1, i1 = Math.floor((x + r) / CELL) + 1;
    const j0 = Math.floor((z - r) / CELL) - 1, j1 = Math.floor((z + r) / CELL) + 1;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let d = 0; d < 2; d++) {
      if (!this.mayReach(i, j, d, x, z, r)) continue;
      const e = this.edge(i, j, d);
      if (e && bboxDist(e, x, z) <= r) out.push(e);
    }
    return out;
  }

  // Grid roads within r that haven't been generated yet, as [i, j, dir] (for edge()).
  missingEdges(x, z, r) {
    const out = [];
    const i0 = Math.floor((x - r) / CELL) - 1, i1 = Math.floor((x + r) / CELL) + 1;
    const j0 = Math.floor((z - r) / CELL) - 1, j1 = Math.floor((z + r) / CELL) + 1;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let d = 0; d < 2; d++) {
      if (!this.edges.has(key2(i, j) * 2 + d) && this.mayReach(i, j, d, x, z, r)) out.push([i, j, d]);
    }
    return out;
  }

  // Generate at most `max` missing edges within r (spreads the cost of the big map over frames).
  prefetch(x, z, r, max) {
    const todo = this.missingEdges(x, z, r).slice(0, max);
    for (const [i, j, d] of todo) this.edge(i, j, d);
    return todo.length;
  }

  // Conservative test from the node positions alone (roads never stray more than ~0.25 D from the chord).
  mayReach(i, j, d, x, z, r) {
    const a = this.node(i, j), b = d === 0 ? this.node(i + 1, j) : this.node(i, j + 1);
    const dx = b.x - a.x, dz = b.z - a.z, D2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / D2));
    return Math.hypot(a.x + dx * t - x, a.z + dz * t - z) <= r + Math.sqrt(D2) * 0.27 + 30;
  }

  allEdges() { const out = []; for (const e of this.edges.values()) if (e) out.push(e); return out; }

  // Drop far-away geometry so memory stays bounded on long drives.
  evict(x, z, keep = 4500) {
    if (this.edges.size > 700) {
      for (const [id, e] of this.edges) {
        if (e === null) { this.edges.delete(id); continue; }
        if (bboxDist(e, x, z) <= keep) continue;
        for (const bk of e.bkeys) {
          const list = this.buckets.get(bk);
          if (!list) continue;
          const k = list.findIndex((en) => en.e === e);
          if (k >= 0) list.splice(k, 1);
          if (!list.length) this.buckets.delete(bk);
        }
        this.edges.delete(id);
        e.a.links = null; e.b.links = null;
      }
    }
    if (this.nodes.size > 5000) {
      for (const [k, n] of this.nodes) if (Math.hypot(n.x - x, n.z - z) > keep + 3500) this.nodes.delete(k);
    }
    if (this.sites.size > 20000) {
      for (const [k, st] of this.sites) if (Math.hypot(st.x - x, st.z - z) > keep + 15000) this.sites.delete(k);
    }
  }

  // ---------- spatial queries
  // Nearest road centreline within maxD: { edge, s, d, lat (+ = right of the edge direction), theta, y }.
  nearestRoad(x, z, maxD = 60, out = {}) {
    let best = maxD * maxD, be = null, bi = 0, bt = 0;
    const r = maxD + STEP;
    const bx0 = Math.floor((x - r) / BUCKET), bx1 = Math.floor((x + r) / BUCKET);
    const bz0 = Math.floor((z - r) / BUCKET), bz1 = Math.floor((z + r) / BUCKET);
    for (let bx = bx0; bx <= bx1; bx++) for (let bz = bz0; bz <= bz1; bz++) {
      const list = this.buckets.get(key2(bx, bz));
      if (!list) continue;
      for (const en of list) {
        const ex = Math.max(en.minX - x, 0, x - en.maxX), ez = Math.max(en.minZ - z, 0, z - en.maxZ);
        if (ex * ex + ez * ez >= best) continue;
        const e = en.e, X = e.x, Z = e.z, runs = en.runs;
        for (let r = 0; r < runs.length; r += 2) {
          for (let i = runs[r]; i <= runs[r + 1]; i++) {
            const ax = X[i], az = Z[i], dx = X[i + 1] - ax, dz = Z[i + 1] - az;
            let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const px = ax + dx * t - x, pz = az + dz * t - z, d2 = px * px + pz * pz;
            if (d2 < best) { best = d2; be = e; bi = i; bt = t; }
          }
        }
      }
    }
    if (!be) return null;
    const P = be.sample((bi + bt) * be.step, this._P);
    out.edge = be;
    out.s = (bi + bt) * be.step;
    out.d = Math.sqrt(best);
    out.theta = P.theta;
    out.y = P.y;
    out.lat = (x - P.x) * Math.cos(P.theta) + (z - P.z) * Math.sin(P.theta);
    return out;
  }

  // Ground height with the roads and junction pads blended in. Also reports the nearest road.
  heightInfo(x, z, out = {}) {
    const t = this._t;
    const raw = this.terrain(x, z, t);
    const ce = this._ce, cd = this._cd, cy = this._cy;
    let nc = 0;
    const bx0 = Math.floor((x - REACH) / BUCKET), bx1 = Math.floor((x + REACH) / BUCKET);
    const bz0 = Math.floor((z - REACH) / BUCKET), bz1 = Math.floor((z + REACH) / BUCKET);
    const lim2 = REACH * REACH;
    for (let bx = bx0; bx <= bx1; bx++) {
      const qx = Math.max(bx * BUCKET - x, 0, x - (bx + 1) * BUCKET);
      for (let bz = bz0; bz <= bz1; bz++) {
        const qz = Math.max(bz * BUCKET - z, 0, z - (bz + 1) * BUCKET);
        if (qx * qx + qz * qz > lim2) continue;
        const list = this.buckets.get(key2(bx, bz));
        if (!list) continue;
        for (const en of list) {
          // skip pieces of road too far away to reshape the ground here (or to be the nearest road)
          const ex = Math.max(en.minX - x, 0, x - en.maxX), ez = Math.max(en.minZ - z, 0, z - en.maxZ);
          const bd2 = ex * ex + ez * ez;
          const dy = Math.max(Math.abs(raw - en.ymin), Math.abs(raw - en.ymax)) * 1.25;
          const reach = en.e.T.half + 1.5 + STEP + Math.max(50, Math.min(W_MAX, dy));
          if (bd2 > reach * reach) continue;
          const e = en.e, X = e.x, Z = e.z, runs = en.runs;
          let c = 0;
          while (c < nc && ce[c] !== e) c++;
          let best = c < nc ? cd[c] : reach * reach, bi = -1, bt = 0;
          if (bd2 >= best) continue;
          for (let r = 0; r < runs.length; r += 2) {
            for (let i = runs[r]; i <= runs[r + 1]; i++) {
              const ax = X[i], az = Z[i], dx = X[i + 1] - ax, dz = Z[i + 1] - az;
              let tt = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
              tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
              const px = ax + dx * tt - x, pz = az + dz * tt - z, d2 = px * px + pz * pz;
              if (d2 < best) { best = d2; bi = i; bt = tt; }
            }
          }
          if (bi < 0) continue;
          ce[c] = e; cd[c] = best; cy[c] = e.y[bi] + (e.y[bi + 1] - e.y[bi]) * bt;
          if (c === nc) nc++;
        }
      }
    }
    let num = raw, den = 1;
    out.d = Infinity; out.ry = raw; out.half = 0; out.flat = 0; out.edge = null;
    for (let c = 0; c < nc; c++) {
      const d = Math.sqrt(cd[c]), y = cy[c], e = ce[c];
      const flat = e.T.half + 1.5;
      if (d < out.d) { out.d = d; out.ry = y; out.half = e.T.half; out.flat = flat; out.edge = e; }
      const W = Math.min(W_MAX, Math.max(W_MIN, Math.abs(raw - y) * 1.25));
      if (d >= flat + W) continue;
      const w = 1 - smooth(flat, flat + W, d);
      const a = w > 0.999999 ? 1e6 : w / (1 - w);
      num += a * y; den += a;
    }
    // flat pads at junctions (and whole towns)
    const i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL);
    for (let di = 0; di < 2; di++) for (let dj = 0; dj < 2; dj++) {
      const n = this.node(i0 + di, j0 + dj);
      const d = Math.hypot(x - n.x, z - n.z);
      const W = Math.min(W_MAX, Math.max(W_MIN, Math.abs(raw - n.y) * 1.25));
      if (d >= n.flatR + W) continue;
      const w = 1 - smooth(n.flatR, n.flatR + W, d);
      const a = w > 0.999999 ? 1e6 : w / (1 - w);
      num += a * n.y; den += a;
    }
    out.h = num / den;
    out.m = t.m;
    out.raw = raw;
    return out;
  }

  height(x, z) { return this.heightInfo(x, z, this._hi).h; }

  // ---------- game helpers
  // A junction to start from: on a flatland highway, or deep in the mountains.
  findStart(region) {
    const flat = region !== 'mountain';
    let best = null, bestScore = -Infinity;
    for (let r = 0; r <= 40; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const n = this.node(i, j);
        let around = 0;
        for (let q = 0; q < 8; q++) around += this.mask(n.x + Math.cos(q * 0.785) * 3200, n.z + Math.sin(q * 0.785) * 3200) / 8;
        const score = flat ? (n.hw ? 1 : 0) + (n.town ? 0 : 0.3) - n.m * 6 - around * 4
          : n.m * 2 + around * 3 - (n.hw ? 0.6 : 0);
        if (score > bestScore) { bestScore = score; best = n; }
      }
      if (best && (flat ? bestScore >= 1.2 : bestScore >= 4.7)) break;
    }
    return best;
  }

  // A junction with a gas station 2.5-5.5 km away to drive to, preferring towns and the chosen region.
  pickDestination(x, z, rnd, region, avoid = null) {
    let best = null, bs = -Infinity;
    for (let k = 0; k < 200 && !(k >= 48 && best?.gas); k++) {
      const a = rnd() * Math.PI * 2, r = 2800 + rnd() * 2700;
      const i = Math.round((x + Math.sin(a) * r) / CELL), j = Math.round((z - Math.cos(a) * r) / CELL);
      const n = this.node(i, j);
      if (n === avoid || Math.hypot(n.x - x, n.z - z) < 2500) continue;
      let sc = (n.town ? 2 : 0) + (n.gas ? 10 : 0) + rnd();
      sc += region === 'mountain' ? n.m * 3 : -n.m * 3;
      if (sc > bs) { bs = sc; best = n; }
    }
    return best;
  }
}

// ---------------------------------------------------------------- gas stations
// Layout in the station's own frame: local -Z faces the junction, +X is to the right of that.
// A 30 x 26 m forecourt, a driveway to the junction, two pump islands under a canopy and a shop.
export const GAS = { hx: 15, hz: 13, island: 5, spots: [-7, -3, 3, 7], spotZ: -3 };

// Where the station at junction n sits: in the widest gap between its roads, facing the junction.
export function stationOf(net, n) {
  if (n.st) return n.st;
  const angles = net.links(n).map((l) => ((l.angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b);
  let phi = 0, best = -1;
  for (let k = 0; k < angles.length; k++) {
    const gap = angles.length === 1 ? 2 * Math.PI : (angles[(k + 1) % angles.length] - angles[k] + 2 * Math.PI) % (2 * Math.PI);
    if (gap > best) { best = gap; phi = angles[k] + gap / 2; }
  }
  // far enough out that the forecourt corners clear the roads either side of the gap
  const dist = Math.max(n.padR + 21, 34 / Math.sin(Math.min(best, Math.PI) / 2));
  const th = phi + Math.PI;
  const h = hash3(n.i, n.j, net.seed + 43);
  n.st = {
    node: n, x: n.x + Math.sin(phi) * dist, z: n.z - Math.cos(phi) * dist, y: n.y, th, c: Math.cos(th), s: Math.sin(th), dist,
    driveEnd: -(dist - n.padR * 0.6),           // the driveway runs from the forecourt to under the junction pad
    price: Math.round((h * 0.24 - 0.08 + n.m * 0.2) * 100) / 100, // added to the grade's price per litre
  };
  return n.st;
}

export function stationLocal(st, x, z, out = {}) {
  const dx = x - st.x, dz = z - st.z;
  out.lx = dx * st.c + dz * st.s;
  out.lz = -dx * st.s + dz * st.c;
  return out;
}

export function stationWorld(st, lx, lz, out = {}) {
  out.x = st.x + lx * st.c - lz * st.s;
  out.z = st.z + lx * st.s + lz * st.c;
  return out;
}

// Is (x,z) on the station's paved forecourt or driveway (grown by `pad` metres)?
const _sl = {};
export function onStation(st, x, z, pad = 0) {
  const { lx, lz } = stationLocal(st, x, z, _sl);
  if (Math.abs(lx) <= GAS.hx + pad && Math.abs(lz) <= GAS.hz + pad) return true;
  return Math.abs(lx) <= 6 + pad && lz <= -GAS.hz + pad && lz >= st.driveEnd - pad;
}

// The nearest junction with a gas station (straight-line), searching `cells` grid cells around.
export function nearestGas(net, x, z, cells = 4) {
  const i0 = Math.round(x / CELL), j0 = Math.round(z / CELL);
  let best = null, bd = Infinity;
  for (let i = i0 - cells; i <= i0 + cells; i++) for (let j = j0 - cells; j <= j0 + cells; j++) {
    const n = net.node(i, j);
    if (!n.gas) continue;
    const p = n.st || n, d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

// ---------------------------------------------------------------- one road between two junctions
export class Edge {
  constructor(net, id, i, j, dir) {
    this.id = id;
    const a = (this.a = net.node(i, j));
    const b = (this.b = dir === 0 ? net.node(i + 1, j) : net.node(i, j + 1));
    const highway = dir === 0 ? j % HW_ROW === 0 : i % HW_COL === 0;
    const mm = (this.m = (a.m + b.m) / 2);
    this.type = highway ? 'highway' : mm > 0.4 ? 'mountain' : 'country';
    const T = (this.T = ROAD_TYPES[this.type]);
    const rnd = mulberry32(Math.floor(hash3(i, j, net.seed + 29 + dir) * 4294967296));

    // --- plan view: the chord a->b plus sideways wiggles that fade out at both junctions
    const dx = b.x - a.x, dz = b.z - a.z, D = Math.hypot(dx, dz);
    const ux = dx / D, uz = dz / D, rx = -uz, rz = ux;
    const harm = [];
    for (let h = 0; h < 3; h++) {
      harm.push({ k: T.ks[0] + Math.floor(rnd() * (T.ks[1] - T.ks[0] + 1)), a: (rnd() * 2 - 1) * T.amp * D * 0.6, p: rnd() * Math.PI * 2 });
    }
    const off = (t) => {
      let o = 0;
      for (const h of harm) o += h.a * Math.sin(h.k * Math.PI * t + h.p);
      const env = Math.sin(Math.PI * t);
      return o * env * env;
    };
    let peak = 0;
    for (let t = 0; t <= 1; t += 0.01) peak = Math.max(peak, Math.abs(off(t)));
    let scale = Math.min(1, (D * (this.type === 'mountain' ? 0.22 : 0.13)) / Math.max(1, peak));
    if (this.type === 'mountain') scale *= 1.4;
    for (let attempt = 0; ; attempt++) {
      this.plan(a, D, ux, uz, rx, rz, off, scale);
      if (this.maxK <= 1 / T.minR || attempt >= 10) break;
      scale *= 0.75;
    }

    // --- elevation: level at both junctions, a steady climb between, small rolls, a summit on passes
    const n = this.n, L = this.L, step = this.step;
    const y = (this.y = new Float64Array(n));
    const ya = a.y, dy = b.y - a.y, E = 0.12;
    const ease = (t) => (t < E ? (t * t) / (2 * E * (1 - E)) : t > 1 - E ? 1 - ((1 - t) * (1 - t)) / (2 * E * (1 - E)) : (t - E / 2) / (1 - E));
    const roll = this.type === 'highway' ? 1.2 : this.type === 'country' ? 1.5 + 4 * mm : 5;
    const bumps = [];
    for (let h = 0; h < 2; h++) bumps.push({ k: 2 + h + Math.floor(rnd() * 2), a: (rnd() * 2 - 1) * roll });
    if (this.type === 'mountain') bumps.push({ k: 1, a: mm * Math.min(110, 0.05 * L) * (0.6 + rnd() * 0.8) }); // over the pass
    // stay exactly level across the flat pad at each junction (whole towns are flat)
    let fa = a.flatR + 6, fb = b.flatR + 6;
    if (fa + fb > L * 0.6) { const k = (L * 0.6) / (fa + fb); fa *= k; fb *= k; }
    let bs = 1;
    for (let attempt = 0; attempt < 8; attempt++) {
      let maxG = 0;
      for (let i = 0; i < n; i++) {
        const t = Math.min(1, Math.max(0, (i * step - fa) / (L - fa - fb)));
        let v = ya + dy * ease(t);
        for (const bu of bumps) v += (bs * bu.a * (1 - Math.cos(2 * Math.PI * bu.k * t))) / 2;
        y[i] = v;
        if (i) maxG = Math.max(maxG, Math.abs(y[i] - y[i - 1]) / step);
      }
      if (maxG <= T.maxGrade) break;
      bs *= 0.6;
    }

    // --- roadside details decided here so every view of the world agrees
    this.trap = L > 700 && rnd() < 0.3 ? { s: L * (0.3 + rnd() * 0.4), dir: rnd() < 0.5 ? 1 : -1 } : null;
    this.farm = this.type === 'country' && mm < 0.3 && L > 600 && rnd() < 0.5
      ? { s: L * (0.25 + rnd() * 0.5), side: rnd() < 0.5 ? 1 : -1, seed: Math.floor(rnd() * 1e9) } : null;
    this.poles = this.type === 'country' && mm < 0.35 ? (rnd() < 0.5 ? 1 : -1) : 0;
    this.rail = null; // guard rail flags per sample, filled in by the renderer

    // --- bounds and spatial hash
    const X = this.x, Z = this.z;
    this.minX = Infinity; this.maxX = -Infinity; this.minZ = Infinity; this.maxZ = -Infinity;
    for (let k = 0; k < n; k++) {
      if (X[k] < this.minX) this.minX = X[k];
      if (X[k] > this.maxX) this.maxX = X[k];
      if (Z[k] < this.minZ) this.minZ = Z[k];
      if (Z[k] > this.maxZ) this.maxZ = Z[k];
    }
    this.bkeys = [];
    let lastKey = NaN, ent = null;
    for (let k = 0; k < n - 1; k++) {
      const bk = key2(Math.floor(X[k] / BUCKET), Math.floor(Z[k] / BUCKET));
      if (bk !== lastKey) {
        let list = net.buckets.get(bk);
        if (!list) net.buckets.set(bk, (list = []));
        ent = list.find((en) => en.e === this);
        if (!ent) {
          ent = { e: this, runs: [], minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, ymin: Infinity, ymax: -Infinity };
          list.push(ent);
          this.bkeys.push(bk);
        }
        lastKey = bk;
      }
      const runs = ent.runs;
      if (runs.length && runs[runs.length - 1] === k - 1) runs[runs.length - 1] = k;
      else runs.push(k, k);
      for (const q of [k, k + 1]) {
        ent.minX = Math.min(ent.minX, X[q]); ent.maxX = Math.max(ent.maxX, X[q]);
        ent.minZ = Math.min(ent.minZ, Z[q]); ent.maxZ = Math.max(ent.maxZ, Z[q]);
        ent.ymin = Math.min(ent.ymin, y[q]); ent.ymax = Math.max(ent.ymax, y[q]);
      }
    }
  }

  // Dense polyline from the wiggle function, resampled at even arc length, with heading and curvature.
  plan(a, D, ux, uz, rx, rz, off, scale) {
    const M = Math.max(64, Math.ceil(D / 1.5));
    const px = new Float64Array(M + 1), pz = new Float64Array(M + 1), cum = new Float64Array(M + 1);
    for (let m = 0; m <= M; m++) {
      const t = m / M, o = off(t) * scale;
      px[m] = a.x + ux * t * D + rx * o;
      pz[m] = a.z + uz * t * D + rz * o;
      if (m) cum[m] = cum[m - 1] + Math.hypot(px[m] - px[m - 1], pz[m] - pz[m - 1]);
    }
    const L = (this.L = cum[M]);
    const n = (this.n = Math.max(3, Math.round(L / STEP) + 1));
    const step = (this.step = L / (n - 1));
    const x = (this.x = new Float64Array(n)), z = (this.z = new Float64Array(n));
    let m = 0;
    for (let i = 0; i < n; i++) {
      const s = i * step;
      while (m < M - 1 && cum[m + 1] < s) m++;
      const f = Math.min(1, (s - cum[m]) / (cum[m + 1] - cum[m] || 1));
      x[i] = px[m] + (px[m + 1] - px[m]) * f;
      z[i] = pz[m] + (pz[m + 1] - pz[m]) * f;
    }
    x[n - 1] = px[M]; z[n - 1] = pz[M];
    const th = (this.th = new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      th[i] = Math.atan2(x[i1] - x[i0], -(z[i1] - z[i0]));
      if (i) th[i] = th[i - 1] + wrapAngle(th[i] - th[i - 1]);
    }
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      raw[i] = (th[i1] - th[i0]) / ((i1 - i0) * step);
    }
    const k = (this.k = new Float64Array(n));
    let maxK = 0;
    for (let i = 0; i < n; i++) {
      let sum = 0, c = 0;
      for (let q = i - 2; q <= i + 2; q++) if (q >= 0 && q < n) { sum += raw[q]; c++; }
      k[i] = sum / c;
      maxK = Math.max(maxK, Math.abs(k[i]));
    }
    this.maxK = maxK;
  }

  // Same interface as Track.sample: position, heading, curvature and grade at distance s.
  sample(s, out = {}) {
    const f0 = Math.min(Math.max(s / this.step, 0), this.n - 1.000001);
    const i = Math.floor(f0), f = f0 - i, g = 1 - f;
    out.x = this.x[i] * g + this.x[i + 1] * f;
    out.y = this.y[i] * g + this.y[i + 1] * f;
    out.z = this.z[i] * g + this.z[i + 1] * f;
    out.theta = this.th[i] * g + this.th[i + 1] * f;
    out.curv = this.k[i] * g + this.k[i + 1] * f;
    out.grade = (this.y[i + 1] - this.y[i]) / this.step;
    return out;
  }
}
