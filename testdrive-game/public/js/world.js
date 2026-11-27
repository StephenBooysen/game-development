import * as THREE from 'three';
import { STEP } from './track.js';

// Every material is double sided: the rear-view mirror uses a mirrored projection,
// which flips triangle winding.
const DS = THREE.DoubleSide;
export const lam = (color, extra = {}) =>
  new THREE.MeshLambertMaterial({ color, flatShading: true, side: DS, ...extra });
const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, side: DS, ...extra });

function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function noise(x) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u; }

const tmpColor = new THREE.Color();
function shade(hex, f) { return tmpColor.set(hex).multiplyScalar(f).clone(); }

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

class GeoBuilder {
  constructor() { this.pos = []; this.col = []; this.idx = []; }
  // Strip of quads following the road between s0..s1. colFn(s, j) -> [lateralOffset, height, THREE.Color]
  along(track, s0, s1, ncols, colFn) {
    const rows = Math.max(2, Math.ceil((s1 - s0) / STEP) + 1);
    const base = this.pos.length / 3;
    const P = {};
    for (let r = 0; r < rows; r++) {
      const s = Math.min(s1, s0 + r * STEP);
      track.sample(s, P);
      const rx = Math.cos(P.theta), rz = Math.sin(P.theta);
      for (let j = 0; j < ncols; j++) {
        const [o, h, c] = colFn(s, j);
        this.pos.push(P.x + rx * o, P.y + h, P.z + rz * o);
        this.col.push(c.r, c.g, c.b);
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let j = 0; j < ncols - 1; j++) {
        const a = base + r * ncols + j, b = a + 1, c = a + ncols, d = c + 1;
        this.idx.push(a, c, b, b, c, d);
      }
    }
  }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
  }
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.group = null;

    // Distant mountains + valley floor follow the camera so they feel infinitely far.
    this.backdrop = new THREE.Group();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), lam('#b89c68', { fog: false }));
    ground.rotation.x = -Math.PI / 2;
    this.backdrop.add(ground);
    const mtnColors = ['#8d6a58', '#7b5f6c', '#9a7a5c', '#6f5a66'];
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2 + hash(i) * 0.15;
      const r = 1900 + hash(i + 40) * 600;
      const h = 140 + hash(i + 80) * 260;
      const m = new THREE.Mesh(
        new THREE.ConeGeometry(220 + hash(i + 9) * 260, h, 5),
        lam(mtnColors[i % mtnColors.length], { fog: false }),
      );
      m.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
      m.rotation.y = hash(i + 3) * 6;
      this.backdrop.add(m);
    }
    scene.add(this.backdrop);
  }

  follow(pos) {
    this.backdrop.position.x = pos.x;
    this.backdrop.position.z = pos.z;
  }

  setTrack(track) {
    if (this.group) {
      this.scene.remove(this.group);
      this.group.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); });
      });
    }
    const g = (this.group = new THREE.Group());
    this.backdrop.position.y = track.minY - 110;
    const vmat = () => lam(0xffffff, { vertexColors: true });

    // --- road surface + shoulders ---
    const road = new GeoBuilder();
    road.along(track, 0, track.total, 4, (s, j) => {
      const v = 0.95 + 0.1 * hash(Math.floor(s / 6));
      const off = [-5.2, -3.6, 3.6, 5.2][j];
      return [off, 0, j === 0 || j === 3 ? shade('#aaa08a', v) : shade('#8e8e8e', v)];
    });
    g.add(road.mesh(vmat()));

    // --- paint: dashed yellow centre line, white edge lines, start line ---
    const paint = new GeoBuilder();
    const yellow = new THREE.Color('#e8c020'), white = new THREE.Color('#f0f0f0');
    for (let s = 20; s < track.total - 6; s += 12) {
      paint.along(track, s, s + 6, 2, (_, j) => [j ? 0.1 : -0.1, 0.02, yellow]);
    }
    for (const e of [-3.5, 3.4]) paint.along(track, 0, track.total, 2, (_, j) => [e + j * 0.12, 0.02, white]);
    for (let q = 0; q < 12; q++) {
      const c = q % 2 ? white : new THREE.Color('#202020');
      paint.along(track, 12, 13.5, 2, (_, j) => [-3.6 + q * 0.6 + j * 0.6, 0.025, c]);
    }
    g.add(paint.mesh(basic(0xffffff, { vertexColors: true })));

    // --- canyon wall on the right ---
    const cliff = new GeoBuilder();
    const rock = ['#7a3e24', '#94502f', '#a65e37', '#8a4a2b', '#9c5a36', '#b0693f'];
    cliff.along(track, 0, track.total, 6, (s, j) => {
      const n1 = noise(s / 25), n2 = noise(s / 11 + 50), n3 = noise(s / 40 + 100);
      const cols = [
        [5.2, 0], [5.9, 1.2 + n2 * 0.8], [7 + n1 * 2, 7 + n2 * 3],
        [8.5 + n1 * 3, 16 + n3 * 6], [10 + n2 * 3, 28 + n1 * 8], [12 + n3 * 2, 46 + n2 * 10],
      ];
      return [...cols[j], shade(rock[j], 0.8 + 0.35 * noise(s / 7 + j * 13))];
    });
    g.add(cliff.mesh(vmat()));

    // --- drop-off to the valley on the left ---
    const drop = new GeoBuilder();
    const slope = ['#a3957a', '#958668', '#86754f', '#7a6c46', '#6e7442', '#8a7c52'];
    drop.along(track, 0, track.total, 6, (s, j) => {
      const n1 = noise(s / 30 + 200), n2 = noise(s / 13 + 300);
      const cols = [
        [-5.2, 0], [-6.2, -0.8], [-8.5, -6 - n1 * 3],
        [-14 - n1 * 4, -25 - n2 * 10], [-24 - n2 * 6, -60], [-36, -112],
      ];
      return [...cols[j], shade(slope[j], 0.85 + 0.3 * noise(s / 9 + j * 7))];
    });
    g.add(drop.mesh(vmat()));

    // --- scrub bushes clinging to the rock ---
    const bushCount = 420;
    const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.6, 0), lam(0xffffff), bushCount);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), P = {};
    const greens = ['#4f7a2a', '#3e6a22', '#6b8a34', '#58702c'];
    for (let i = 0; i < bushCount; i++) {
      const s = hash(i * 3.1) * track.total;
      track.sample(s, P);
      const onCliff = hash(i * 7.7) < 0.65;
      const o = onCliff ? 5.8 + hash(i * 1.3) * 4 : -6.5 - hash(i * 1.9) * 9;
      const h = onCliff ? (o - 5.2) * 2.6 : -(Math.abs(o) - 5.2) * 1.9;
      const k = 0.5 + hash(i * 5.3) * 1.1;
      sc.set(k, k * 0.7, k);
      m4.compose(new THREE.Vector3(P.x + Math.cos(P.theta) * o, P.y + h, P.z + Math.sin(P.theta) * o), q, sc);
      bushes.setMatrixAt(i, m4);
      bushes.setColorAt(i, new THREE.Color(greens[i % 4]));
    }
    g.add(bushes);

    // --- speed limit signs ---
    const signTex = canvasTex(48, 64, (c, w, h) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#111'; c.lineWidth = 3; c.strokeRect(3, 3, w - 6, h - 6);
      c.fillStyle = '#111'; c.textAlign = 'center';
      c.font = 'bold 9px monospace'; c.fillText('SPEED', w / 2, 16); c.fillText('LIMIT', w / 2, 26);
      c.font = 'bold 24px monospace'; c.fillText('55', w / 2, 54);
    });
    const signMat = basic(0xffffff, { map: signTex });
    const postMat = lam('#777777');
    for (const s of track.signs) {
      const sign = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.2, 0.08), postMat);
      post.position.y = 1.1;
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.0), signMat);
      plate.position.set(0, 2.1, 0.05);
      sign.add(post, plate);
      placeOnTrack(sign, track, s, 5.0, false);
      g.add(sign);
    }

    // --- gas station checkpoint gantry ---
    const gasTex = canvasTex(256, 32, (c, w, h) => {
      c.fillStyle = '#1b3f9c'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffd400'; c.font = 'bold 20px monospace'; c.textAlign = 'center';
      c.fillText('GAS  ★  CHECKPOINT', w / 2, 23);
    });
    const gantry = new THREE.Group();
    const pole = lam('#d0d0d0');
    for (const x of [-6.2, 6.2]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 0.4), pole);
      p.position.set(x, 3.5, 0);
      gantry.add(p);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12.8, 1.4, 0.3), lam('#1b3f9c'));
    beam.position.y = 6.4;
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(12.4, 1.3), basic(0xffffff, { map: gasTex }));
    banner.position.set(0, 6.4, 0.17);
    gantry.add(beam, banner);
    placeOnTrack(gantry, track, track.length, 0, false);
    g.add(gantry);

    this.scene.add(g);
  }
}

const _P = {};
// Place an object at distance s along the track, lateral offset x. oncoming=true faces backwards.
export function placeOnTrack(obj, track, s, x, oncoming) {
  track.sample(s, _P);
  obj.position.set(_P.x + Math.cos(_P.theta) * x, _P.y, _P.z + Math.sin(_P.theta) * x);
  obj.rotation.set(0, -_P.theta + (oncoming ? Math.PI : 0), 0);
}

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

function addWheels(g, xs, zs, r = 0.33) {
  const geo = new THREE.CylinderGeometry(r, r, 0.25, 10);
  geo.rotateZ(Math.PI / 2);
  const mat = lam('#141414');
  for (const x of xs) for (const z of zs) {
    const w = new THREE.Mesh(geo, mat);
    w.position.set(x, r, z);
    g.add(w);
  }
}

// Boxy sedan used for traffic and the police cruiser. Front faces -Z.
export function makeSedan(color, police = false) {
  const g = new THREE.Group();
  const body = lam(color);
  g.add(box(1.8, 0.6, 4.5, body, 0, 0.55, 0));
  g.add(box(1.6, 0.52, 2.3, lam('#1d2633'), 0, 1.1, 0.2));
  g.add(box(1.64, 0.07, 2.05, body, 0, 1.39, 0.2));
  addWheels(g, [-0.85, 0.85], [-1.4, 1.4]);
  for (const x of [-0.6, 0.6]) {
    g.add(box(0.42, 0.16, 0.05, basic('#d01010'), x, 0.66, 2.26));
    g.add(box(0.36, 0.13, 0.05, basic('#fff2b0'), x, 0.64, -2.26));
  }
  if (police) {
    g.add(box(1.82, 0.32, 1.9, lam('#151515'), 0, 0.55, 0.1));
    const red = basic('#ff2020'), blue = basic('#2040ff');
    g.add(box(0.62, 0.16, 0.32, red, -0.34, 1.5, 0.25));
    g.add(box(0.62, 0.16, 0.32, blue, 0.34, 1.5, 0.25));
    const tex = canvasTex(64, 16, (c, w, h) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#111'; c.font = 'bold 12px monospace'; c.textAlign = 'center'; c.fillText('POLICE', w / 2, 12);
    });
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), basic(0xffffff, { map: tex }));
    label.position.set(0, 0.68, 2.255);
    g.add(label);
    g.userData.lights = { red, blue };
  }
  return g;
}

// The player's rear-engined fastback coupe (shown on the title screen).
export function makeCoupe(color) {
  const g = new THREE.Group();
  const body = lam(color);
  const prof = new THREE.Shape();
  const pts = [
    [-2.15, 0.3], [-2.2, 0.55], [-2.0, 0.68], [-0.75, 0.85], [-0.15, 1.28], [0.45, 1.3],
    [1.0, 1.16], [1.85, 0.86], [2.15, 0.76], [2.2, 0.42], [2.1, 0.3],
  ];
  prof.moveTo(...pts[0]);
  pts.slice(1).forEach((p) => prof.lineTo(...p));
  const geo = new THREE.ExtrudeGeometry(prof, { depth: 1.74, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 });
  geo.translate(0, 0, -0.87);
  geo.rotateY(-Math.PI / 2);
  g.add(new THREE.Mesh(geo, body));

  const glass = lam('#18212e');
  const side = new THREE.Shape();
  [[-0.68, 0.9], [-0.17, 1.24], [0.45, 1.26], [1.05, 1.1], [1.05, 0.9]].forEach((p, i) => (i ? side.lineTo(...p) : side.moveTo(...p)));
  const sg = new THREE.ExtrudeGeometry(side, { depth: 1.86, bevelEnabled: false });
  sg.translate(0, 0, -0.93);
  sg.rotateY(-Math.PI / 2);
  g.add(new THREE.Mesh(sg, glass));
  const wind = box(1.5, 0.02, 0.72, glass, 0, 1.08, -0.45);
  wind.rotation.x = -0.62;
  const rear = box(1.4, 0.02, 0.8, glass, 0, 1.18, 0.9);
  rear.rotation.x = 0.32;
  g.add(wind, rear);

  addWheels(g, [-0.84, 0.84], [-1.35, 1.35]);
  const lens = new THREE.CylinderGeometry(0.14, 0.14, 0.06, 12);
  lens.rotateX(Math.PI / 2);
  for (const x of [-0.6, 0.6]) {
    const l = new THREE.Mesh(lens, basic('#fff6c8'));
    l.position.set(x, 0.72, -1.98);
    g.add(l);
  }
  g.add(box(1.6, 0.1, 0.05, basic('#d01010'), 0, 0.62, 2.27));
  g.add(box(1.5, 0.05, 0.3, body, 0, 0.82, 2.02)); // ducktail
  return g;
}
