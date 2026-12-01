import * as THREE from 'three';
import { STEP, mulberry32 } from './track.js';

// Every material is double sided: the rear-view mirror uses a mirrored projection,
// which flips triangle winding.
const DS = THREE.DoubleSide;
export const lam = (color, extra = {}) =>
  new THREE.MeshLambertMaterial({ color, flatShading: true, side: DS, ...extra });
const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, side: DS, ...extra });

export const SKY_HORIZON = '#cfe8f7';
const SKY_ZENITH = '#2c84d6';
export const SUN_DIR = new THREE.Vector3(-0.45, 0.75, 0.48).normalize();

function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function noise(x) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u; }
const fbm = (x) => noise(x) * 0.6 + noise(x * 2.7 + 17) * 0.28 + noise(x * 7.1 + 41) * 0.12;

const tmpColor = new THREE.Color();
const grey = (f) => new THREE.Color(f, f, f);
function shade(hex, f) { return tmpColor.set(hex).multiplyScalar(f).clone(); }

// ---------------------------------------------------------------- textures
export function canvasTex(w, h, draw, { repeat = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function pixelNoise(c, w, h, rnd, fn) {
  const img = c.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < w * h; i++) {
    const [r, g, b] = fn(rnd(), i % w, Math.floor(i / w), d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
}

// Bright greyscale asphalt that modulates the vertex colours.
function asphaltTex() {
  return canvasTex(256, 256, (c, w, h) => {
    const rnd = mulberry32(7);
    c.fillStyle = '#e0e0e0'; c.fillRect(0, 0, w, h);
    pixelNoise(c, w, h, rnd, (r) => {
      const v = r < 0.04 ? 150 + r * 600 : r > 0.97 ? 250 : 205 + r * 40;
      return [v, v, v];
    });
    // tar crack sealant
    c.strokeStyle = 'rgba(70,70,70,0.75)'; c.lineWidth = 1.6; c.lineCap = 'round';
    for (let k = 0; k < 7; k++) {
      let x = 30 + rnd() * 196, y = 30 + rnd() * 196, a = rnd() * 6.28;
      c.beginPath(); c.moveTo(x, y);
      for (let j = 0; j < 14; j++) { a += (rnd() - 0.5) * 1.2; x += Math.cos(a) * 6; y += Math.sin(a) * 6; c.lineTo(x, y); }
      c.stroke();
    }
    // patches
    for (let k = 0; k < 3; k++) {
      c.fillStyle = `rgba(90,90,90,${0.12 + rnd() * 0.1})`;
      c.fillRect(40 + rnd() * 150, 40 + rnd() * 150, 20 + rnd() * 40, 15 + rnd() * 30);
    }
  });
}

// Coloured sandstone strata, mapped by world height so bands stay horizontal.
function rockTex() {
  return canvasTex(256, 256, (c, w, h) => {
    const rnd = mulberry32(11);
    const pal = ['#a4562f', '#b8683a', '#8e4526', '#c47a48', '#9c5030', '#d0905a', '#7e3c22', '#b05e34'];
    let y = 0;
    while (y < h) {
      const bh = 4 + Math.floor(rnd() * 22);
      c.fillStyle = pal[Math.floor(rnd() * pal.length)];
      c.fillRect(0, y, w, bh);
      c.fillStyle = 'rgba(40,15,5,0.35)'; c.fillRect(0, y + bh - 1, w, 1); // ledge shadow
      y += bh;
    }
    pixelNoise(c, w, h, rnd, (r, x, yy, R, G, B) => {
      const n = (r - 0.5) * 34 + Math.sin(x * 0.09 + yy * 0.02) * 6;
      return [R + n, G + n * 0.8, B + n * 0.6];
    });
    c.strokeStyle = 'rgba(45,18,8,0.55)'; c.lineWidth = 1.2;
    for (let k = 0; k < 26; k++) {
      let x = rnd() * w, yy = rnd() * h;
      c.beginPath(); c.moveTo(x, yy);
      for (let j = 0; j < 8; j++) { x += (rnd() - 0.5) * 6; yy += 4 + rnd() * 6; c.lineTo(x, yy); }
      c.stroke();
    }
  });
}

function dirtTex() {
  return canvasTex(256, 256, (c, w, h) => {
    const rnd = mulberry32(23);
    c.fillStyle = '#b9a27c'; c.fillRect(0, 0, w, h);
    pixelNoise(c, w, h, rnd, (r, x, y, R, G, B) => {
      const n = (r - 0.5) * 40;
      return [R + n, G + n, B + n * 0.9];
    });
    for (let k = 0; k < 260; k++) {
      const s = 1 + rnd() * 2.5;
      c.fillStyle = rnd() < 0.5 ? 'rgba(90,70,45,0.6)' : 'rgba(230,215,185,0.6)';
      c.beginPath(); c.arc(rnd() * w, rnd() * h, s, 0, Math.PI * 2); c.fill();
    }
    c.strokeStyle = 'rgba(95,110,45,0.8)'; c.lineWidth = 1;
    for (let k = 0; k < 90; k++) {
      const x = rnd() * w, y = rnd() * h;
      for (let j = 0; j < 4; j++) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + (rnd() - 0.5) * 8, y - 3 - rnd() * 5); c.stroke(); }
    }
  });
}

function valleyTex() {
  return canvasTex(512, 512, (c, w, h) => {
    const rnd = mulberry32(31);
    c.fillStyle = '#b79a68'; c.fillRect(0, 0, w, h);
    const blot = ['rgba(120,130,70,0.35)', 'rgba(200,170,120,0.35)', 'rgba(150,110,70,0.3)', 'rgba(95,115,60,0.35)'];
    for (let k = 0; k < 160; k++) {
      const x = rnd() * w, y = rnd() * h, r = 10 + rnd() * 60;
      for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
        const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        g.addColorStop(0, blot[k % 4]); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
    pixelNoise(c, w, h, rnd, (r, x, y, R, G, B) => { const n = (r - 0.5) * 22; return [R + n, G + n, B + n]; });
  });
}

function cloudTex() {
  return canvasTex(256, 128, (c, w, h) => {
    const rnd = mulberry32(5);
    for (let k = 0; k < 22; k++) {
      const x = 40 + rnd() * 176, y = 50 + rnd() * 40, r = 18 + rnd() * 30;
      const g = c.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.6, 'rgba(250,252,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }, { repeat: false });
}

function glowTex(inner, outer) {
  return canvasTex(128, 128, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, inner); g.addColorStop(0.15, inner); g.addColorStop(0.35, outer); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, w);
  }, { repeat: false });
}

export function signTex(w, h, draw) {
  const t = canvasTex(w, h, draw, { repeat: false });
  t.generateMipmaps = true;
  return t;
}

// ---------------------------------------------------------------- geometry helper
export class GeoBuilder {
  constructor() { this.pos = []; this.col = []; this.uv = []; this.idx = []; }
  // Strip of quads following a road (a Track or an open-road Edge) between s0..s1.
  // colFn(s, j, P) -> [lateralOffset, height, THREE.Color, u?, v?]
  along(track, s0, s1, ncols, colFn) {
    const step = track.step || STEP;
    const rows = Math.max(2, Math.ceil((s1 - s0) / step) + 1);
    const base = this.pos.length / 3;
    const P = {};
    for (let r = 0; r < rows; r++) {
      const s = Math.min(s1, s0 + r * step);
      track.sample(s, P);
      const rx = Math.cos(P.theta), rz = Math.sin(P.theta);
      for (let j = 0; j < ncols; j++) {
        const [o, h, c, u = o / 4, v = s / 8] = colFn(s, j, P);
        this.pos.push(P.x + rx * o, P.y + h, P.z + rz * o);
        this.col.push(c.r, c.g, c.b);
        this.uv.push(u, v);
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
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
  }
}

// Closed ring of distant ridges. mesa=true gives flat-topped buttes.
function ridgeRing(R, n, base, amp, mesa, top, bottom, seed) {
  const rnd = mulberry32(seed);
  const harm = [3, 5, 8, 13, 21, 34, 55].map((k, i) => ({ k, a: 1 / (i + 1.3), p: rnd() * 6.28 }));
  const norm = harm.reduce((s, h) => s + h.a, 0);
  const pos = [], col = [], idx = [];
  const cTop = new THREE.Color(top), cBot = new THREE.Color(bottom);
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    let t = harm.reduce((s, h) => s + h.a * Math.sin(h.k * a + h.p), 0) / norm * 0.5 + 0.5;
    if (mesa) t = Math.min(1, Math.max(0.08, (t - 0.42) * 4)) * (0.85 + 0.15 * Math.sin(a * 89 + seed));
    const h = base + amp * t;
    const c = Math.cos(a), s = Math.sin(a);
    pos.push(c * R, -20, s * R, c * (R - 60), h, s * (R - 60));
    col.push(cBot.r, cBot.g, cBot.b);
    const mix = cBot.clone().lerp(cTop, Math.min(1, h / (base + amp)));
    col.push(mix.r, mix.g, mix.b);
    if (i < n) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return new THREE.Mesh(g, basic(0xffffff, { vertexColors: true, fog: false }));
}

// ---------------------------------------------------------------- world
export class World {
  constructor(scene) {
    this.scene = scene;
    this.group = null;
    this.groundY = -110;
    this.birds = [];
    this.tex = { asphalt: asphaltTex(), rock: rockTex(), dirt: dirtTex(), valley: valleyTex() };
    this.tex.valley.repeat.set(40, 40);

    // Sky dome, sun, clouds and distant ridges follow the camera so they feel infinitely far away.
    this.backdrop = new THREE.Group();
    const sky = new THREE.SphereGeometry(4600, 32, 16);
    const hz = new THREE.Color(SKY_HORIZON), zn = new THREE.Color(SKY_ZENITH);
    const sp = sky.attributes.position, skyCol = [];
    for (let i = 0; i < sp.count; i++) {
      const t = Math.max(0, sp.getY(i) / 4600);
      const c = hz.clone().lerp(zn, Math.pow(t, 0.55));
      skyCol.push(c.r, c.g, c.b);
    }
    sky.setAttribute('color', new THREE.Float32BufferAttribute(skyCol, 3));
    const skyMesh = new THREE.Mesh(sky, basic(0xffffff, { vertexColors: true, fog: false, depthWrite: false }));
    skyMesh.renderOrder = -10;
    this.skyMesh = skyMesh;
    this.backdrop.add(skyMesh);

    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex('rgba(255,255,240,1)', 'rgba(255,240,200,0.35)'), fog: false, depthWrite: false,
      blending: THREE.AdditiveBlending, transparent: true,
    }));
    sun.position.copy(SUN_DIR).multiplyScalar(4200);
    sun.scale.setScalar(900);
    this.backdrop.add(sun);
    this.sunSprite = sun;

    const cloudMat = new THREE.SpriteMaterial({ map: cloudTex(), fog: false, depthWrite: false, transparent: true, opacity: 0.92 });
    this.cloudMat = cloudMat;
    for (let i = 0; i < 26; i++) {
      const a = hash(i * 9.1) * Math.PI * 2, d = 3300 + hash(i * 3.3) * 900;
      const cl = new THREE.Sprite(cloudMat);
      cl.position.set(Math.cos(a) * d, 450 + hash(i * 5.7) * 1100, Math.sin(a) * d);
      const k = 700 + hash(i * 2.2) * 1100;
      cl.scale.set(k, k * 0.45, 1);
      this.backdrop.add(cl);
    }

    this.ridges = new THREE.Group();
    this.ridges.add(ridgeRing(3400, 220, 120, 520, false, '#8f86a8', '#c4cfe0', 3));
    this.ridges.add(ridgeRing(2600, 260, 60, 360, true, '#9a5a3c', '#c2a08a', 9));
    this.ridges.add(ridgeRing(2000, 200, 20, 160, true, '#7c4a30', '#a98366', 15));
    this.backdrop.add(this.ridges);
    scene.add(this.backdrop);
  }

  // 'canyon' shows the stage scenery and mesa rings; 'open' hides them (the open road has real terrain)
  // and keeps only the far blue range, scaled by how mountainous the surroundings are.
  setMode(mode, mountains = 0) {
    const open = mode === 'open';
    if (this.group) this.group.visible = !open;
    const [far, mesa, nearMesa] = this.ridges.children;
    mesa.visible = nearMesa.visible = !open;
    far.visible = !open || mountains > 0.05;
    far.scale.y = open ? 0.25 + mountains * 0.9 : 1;
    this.groundY = open ? 0 : this.canyonGroundY ?? this.groundY;
  }

  // Weather: g = how overcast (0 clear .. 1 storm), f = lightning flash brightness.
  setOvercast(g, f = 0) {
    const k = 1 - 0.68 * g + f * 0.8;
    this.skyMesh.material.color.setRGB(k * 0.97, k * 0.99, k);
    this.sunSprite.material.opacity = Math.max(0, 1 - g * 1.4);
    this.cloudMat.color.setScalar(Math.min(1.4, 1 - 0.62 * g + f));
    this.cloudMat.opacity = 0.92 + 0.08 * g;
    for (const r of this.ridges.children) {
      r.material.transparent = g > 0.01;
      r.material.opacity = 1 - 0.85 * g;
      r.material.color.setScalar(1 - 0.5 * g + f * 0.5);
    }
  }

  follow(pos) {
    this.backdrop.position.x = pos.x;
    this.backdrop.position.z = pos.z;
    this.backdrop.position.y = pos.y;
    this.ridges.position.y = this.groundY - pos.y;
  }

  update(time) {
    for (const b of this.birds) {
      const a = time * b.speed + b.phase;
      b.obj.position.set(b.cx + Math.cos(a) * b.r, b.cy + Math.sin(time * 0.7 + b.phase) * 3, b.cz + Math.sin(a) * b.r);
      b.obj.rotation.y = -a;
      const flap = Math.sin(time * 9 + b.phase) * 0.6 * (Math.sin(time * 0.8 + b.phase) > 0.2 ? 1 : 0.1);
      b.left.rotation.z = flap; b.right.rotation.z = -flap;
    }
  }

  setTrack(track) {
    if (this.group) {
      this.scene.remove(this.group);
      this.group.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
          if (m.map && !Object.values(this.tex).includes(m.map)) m.map.dispose();
          m.dispose();
        });
      });
    }
    const g = (this.group = new THREE.Group());
    const groundY = (this.groundY = this.canyonGroundY = track.minY - 110);
    const nearStation = (s) => track.stations.some((S) => Math.abs(s - S) < 36);
    const rnd = mulberry32(track.seed);
    const P = {};
    const texMat = (map) => new THREE.MeshLambertMaterial({ map, vertexColors: true, side: DS });

    // ---------- valley floor ----------
    const mid = track.sample(track.total / 2);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshLambertMaterial({ map: this.tex.valley, side: DS }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(mid.x, groundY, mid.z);
    g.add(ground);

    // ---------- road surface with darker wheel tracks ----------
    const road = new GeoBuilder();
    const roadCols = [-5.2, -3.6, -2.7, -1.8, -0.9, 0, 0.9, 1.8, 2.7, 3.6, 5.2];
    const roadShade = [1, 1, 0.9, 1, 0.9, 1, 0.9, 1, 0.9, 1, 1];
    road.along(track, 0, track.total, roadCols.length, (s, j) => {
      const o = roadCols[j];
      const v = 0.94 + 0.08 * noise(s / 40);
      const shoulder = j === 0 || j === roadCols.length - 1;
      return [o, 0, shoulder ? shade('#c8b48c', v) : shade('#8c8a88', v * roadShade[j]), o / 3.6, s / 3.6];
    });
    const roadMesh = road.mesh(texMat(this.tex.asphalt));
    roadMesh.receiveShadow = true;
    g.add(roadMesh);

    // ---------- paint ----------
    const paint = new GeoBuilder();
    const yellow = new THREE.Color('#f0c419'), white = new THREE.Color('#f4f4f0');
    for (let s = 20; s < track.total - 6; s += 12) {
      paint.along(track, s, s + 6, 2, (_, j) => [j ? 0.1 : -0.1, 0.02, yellow]);
    }
    for (const e of [-3.5, 3.38]) paint.along(track, 0, track.total, 2, (_, j) => [e + j * 0.12, 0.02, white]);
    for (let q = 0; q < 12; q++) {
      const c = q % 2 ? white : new THREE.Color('#202020');
      paint.along(track, 12, 13.5, 2, (_, j) => [-3.6 + q * 0.6 + j * 0.6, 0.025, c]);
    }
    const paintMesh = paint.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: DS, polygonOffset: true, polygonOffsetFactor: -2 }));
    paintMesh.receiveShadow = true;
    g.add(paintMesh);

    // ---------- canyon ridge on the right: wall, plateau and back slope ----------
    const cliff = new GeoBuilder();
    cliff.along(track, 0, track.total, 12, (s, j, Pt) => {
      const n = (k) => fbm(s / 22 + k * 37.1);
      const cols = [
        [5.2, 0], [5.55, 0.35], [6.0, 1.5 + n(1)], [6.6 + n(2), 4 + n(3) * 2],
        [7.4 + n(4) * 2, 9 + n(5) * 3], [8.2 + n(6) * 3 - n(7) * 1.5, 16 + n(8) * 5],
        [9.5 + n(9) * 3, 24 + n(10) * 6], [10.2 + n(11) * 3, 34 + n(12) * 8],
        [12 + n(13) * 2, 46 + n(14) * 10], [17 + n(15) * 4, 54 + n(16) * 8],
        [45, 60 + n(17) * 12], [75, groundY - Pt.y - 2],
      ];
      const [o, h] = cols[j];
      const dust = j < 3 ? 1.12 : 1;
      const f = (0.72 + 0.38 * noise(s / 9 + j * 13)) * dust;
      return [o, h, j < 2 ? shade('#e6cfae', f) : grey(f), (s + o * 3) / 30, (Pt.y + h) / 26];
    });
    const cliffMesh = cliff.mesh(texMat(this.tex.rock));
    cliffMesh.castShadow = cliffMesh.receiveShadow = true;
    g.add(cliffMesh);

    // ---------- drop-off to the valley on the left ----------
    const drop = new GeoBuilder();
    drop.along(track, 0, track.total, 10, (s, j, Pt) => {
      const n1 = fbm(s / 30 + 200), n2 = fbm(s / 13 + 300);
      const bottom = groundY - Pt.y;
      const cols = [
        [-5.2, 0], [-5.8, -0.3], [-6.6, -1.4], [-8.5, -5 - n1 * 3],
        [-11 - n1 * 3, -14 - n2 * 6], [-16 - n2 * 5, -30 - n1 * 10],
        [-24 - n1 * 6, Math.max(bottom + 30, -55 - n2 * 10)], [-34, Math.max(bottom + 12, -85)],
        [-46, bottom + 0.5], [-60, bottom - 1],
      ];
      const [o, h] = cols[j];
      const tint = j < 3 ? '#eadcc0' : j > 6 ? '#c9d0a0' : '#ffffff';
      return [o, h, shade(tint, 0.78 + 0.3 * noise(s / 9 + j * 7)), (s + o) / 14, (Pt.y + h) / 14];
    });
    const dropMesh = drop.mesh(texMat(this.tex.dirt));
    dropMesh.receiveShadow = true;
    g.add(dropMesh);

    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v3 = new THREE.Vector3();
    const eul = new THREE.Euler();
    const at = (s, o, h) => {
      track.sample(s, P);
      return v3.set(P.x + Math.cos(P.theta) * o, P.y + h, P.z + Math.sin(P.theta) * o);
    };

    // ---------- boulders ----------
    const boulders = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), lam(0xffffff), 520);
    const rockCols = ['#9a5634', '#86492c', '#a8704a', '#7b6a58', '#b08060'];
    for (let i = 0; i < 520; i++) {
      const s = rnd() * track.total;
      const zone = rnd();
      let o, h, k;
      if (zone < 0.45) { o = 5.6 + rnd() * 1.2; h = 0.1; k = 0.25 + rnd() * 0.6; }
      else if (zone < 0.8) { o = -7 - rnd() * 14; h = -(Math.abs(o) - 5.2) * 1.9; k = 0.5 + rnd() * 1.4; }
      else { o = -50 - rnd() * 80; track.sample(s, P); h = groundY - P.y; k = 1 + rnd() * 3; }
      eul.set(rnd() * 3, rnd() * 3, rnd() * 3);
      sc.set(k * (0.8 + rnd() * 0.5), k * (0.5 + rnd() * 0.4), k * (0.8 + rnd() * 0.5));
      if (o < 0 && o > -30 && nearStation(s)) sc.set(0, 0, 0); // keep the gas station forecourts clear
      m4.compose(at(s, o, h), q.setFromEuler(eul), sc);
      boulders.setMatrixAt(i, m4);
      boulders.setColorAt(i, new THREE.Color(rockCols[i % rockCols.length]));
    }
    boulders.castShadow = boulders.receiveShadow = true;
    g.add(boulders);

    // ---------- scrub bushes clinging to the rock ----------
    const bushCount = 500;
    const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.6, 0), lam(0xffffff), bushCount);
    const greens = ['#5a7f2e', '#486e25', '#76913a', '#64782f', '#8a8a44'];
    for (let i = 0; i < bushCount; i++) {
      const s = rnd() * track.total;
      const onCliff = rnd() < 0.55;
      const o = onCliff ? 5.8 + rnd() * 4 : -6.2 - rnd() * 12;
      const h = onCliff ? (o - 5.2) * 2.6 : -(Math.abs(o) - 5.2) * 1.9;
      const k = 0.5 + rnd() * 1.1;
      sc.set(k, k * 0.7, k);
      if (o < 0 && nearStation(s)) sc.set(0, 0, 0);
      m4.compose(at(s, o, h), q.identity(), sc);
      bushes.setMatrixAt(i, m4);
      bushes.setColorAt(i, new THREE.Color(greens[i % greens.length]));
    }
    bushes.castShadow = true;
    g.add(bushes);

    // ---------- conifers in the valley and along the ridge top ----------
    const coarse = [];
    for (let s = 0; s < track.total; s += 24) { track.sample(s, P); coarse.push([P.x, P.z]); }
    const clearOfRoad = (x, z, d) => coarse.every(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 > d * d);
    const treeCount = 1100;
    const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), lam(0xffffff), treeCount);
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 1, 5), lam('#5a3d26'), treeCount);
    const treeGreens = ['#3d5e2a', '#2f5226', '#4b6b30', '#56703a', '#3a4f2a'];
    let placed = 0;
    for (let tries = 0; tries < 6000 && placed < treeCount; tries++) {
      const s = rnd() * track.total;
      const ridge = rnd() < 0.3;
      const o = ridge ? 20 + rnd() * 22 : -(48 + Math.pow(rnd(), 1.6) * 700);
      track.sample(s, P);
      const pos = at(s, o, 0).clone();
      if (!clearOfRoad(pos.x, pos.z, ridge ? 16 : 44)) continue;
      pos.y = ridge ? P.y + 58 : groundY;
      const hgt = 4 + rnd() * 7, rad = hgt * (0.28 + rnd() * 0.1);
      m4.compose(v3.set(pos.x, pos.y + hgt * 0.15 + hgt / 2, pos.z), q.identity(), sc.set(rad, hgt, rad));
      crowns.setMatrixAt(placed, m4);
      crowns.setColorAt(placed, new THREE.Color(treeGreens[placed % treeGreens.length]).multiplyScalar(0.85 + rnd() * 0.3));
      m4.compose(v3.set(pos.x, pos.y + hgt * 0.15, pos.z), q.identity(), sc.set(1, hgt * 0.3, 1));
      trunks.setMatrixAt(placed, m4);
      placed++;
    }
    crowns.count = trunks.count = placed;
    crowns.castShadow = true;
    g.add(crowns, trunks);

    // ---------- reflector posts every 25 m ----------
    const nPosts = Math.floor(track.total / 25) * 2;
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1.05, 0.1), lam('#f2f2f2'), nPosts);
    const refl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.18, 0.02), basic(0xffffff), nPosts);
    let pi = 0;
    for (let s = 30; s < track.total && pi < nPosts - 1; s += 25) {
      for (const [o, col] of [[5.05, '#ff7a1a'], [-5.45, '#ffffff']]) {
        if (o < 0 && nearStation(s)) continue;
        track.sample(s, P);
        q.setFromEuler(eul.set(0, -P.theta, 0));
        m4.compose(at(s, o, 0.52), q, sc.set(1, 1, 1));
        posts.setMatrixAt(pi, m4);
        m4.compose(at(s, o, 0.85).add(new THREE.Vector3(-Math.sin(P.theta), 0, Math.cos(P.theta)).multiplyScalar(0.06)), q, sc);
        refl.setMatrixAt(pi, m4);
        refl.setColorAt(pi, new THREE.Color(col));
        pi++;
      }
    }
    posts.count = refl.count = pi;
    posts.castShadow = true;
    g.add(posts, refl);

    // ---------- signs ----------
    const postMat = lam('#8a8a8a');
    const addSign = (s, x, tex, w, h, height = 2.1, flip = false) => {
      const sign = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, height, 0.08), postMat);
      post.position.y = height / 2;
      post.castShadow = true;
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex, side: DS }));
      plate.position.set(0, height, 0.05);
      if (flip) plate.scale.x = -1;
      plate.castShadow = true;
      sign.add(post, plate);
      placeOnTrack(sign, track, s, x, false);
      g.add(sign);
    };
    const speedTex = signTex(96, 128, (c, w, h) => {
      c.fillStyle = '#fafafa'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#111'; c.lineWidth = 5; c.strokeRect(6, 6, w - 12, h - 12);
      c.fillStyle = '#111'; c.textAlign = 'center';
      c.font = 'bold 18px sans-serif'; c.fillText('SPEED', w / 2, 34); c.fillText('LIMIT', w / 2, 54);
      c.font = 'bold 50px sans-serif'; c.fillText('90', w / 2, 98);
      c.font = 'bold 13px sans-serif'; c.fillText('km/h', w / 2, 116);
    });
    for (const s of track.signs) addSign(s, 5.0, speedTex, 1.05, 1.4);

    const diamond = (draw) => signTex(128, 128, (c, w) => {
      c.save(); c.translate(w / 2, w / 2); c.rotate(Math.PI / 4);
      c.fillStyle = '#f5c400'; c.fillRect(-42, -42, 84, 84);
      c.strokeStyle = '#111'; c.lineWidth = 4; c.strokeRect(-38, -38, 76, 76);
      c.restore();
      c.fillStyle = '#111'; c.textAlign = 'center';
      draw(c, w);
    });
    const rocksTex = diamond((c, w) => { c.font = 'bold 15px sans-serif'; c.fillText('FALLING', w / 2, 60); c.fillText('ROCKS', w / 2, 78); });
    for (let s = 500; s < track.length - 300; s += 1900) addSign(s, 5.0, rocksTex, 1.1, 1.1);
    const gasAheadTex = signTex(160, 96, (c, w, h) => {
      c.fillStyle = '#1d5fb0'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#fff'; c.lineWidth = 4; c.strokeRect(5, 5, w - 10, h - 10);
      c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = 'bold 26px sans-serif';
      c.fillText('GAS', w / 2, 42); c.font = 'bold 22px sans-serif'; c.fillText('1 KM', w / 2, 74);
    });
    addSign(track.length - 1000, 5.0, gasAheadTex, 1.6, 0.95, 2.4);

    // chevrons on the outside of sharp curves
    const chevTex = signTex(64, 80, (c, w, h) => {
      c.fillStyle = '#f5c400'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#111';
      c.beginPath(); c.moveTo(14, 10); c.lineTo(38, 40); c.lineTo(14, 70); c.lineTo(28, 70); c.lineTo(52, 40); c.lineTo(28, 10); c.fill();
    });
    for (let s = 300; s < track.total - 50; s += 28) {
      track.sample(s, P);
      if (Math.abs(P.curv) < 1 / 260) continue;
      const right = P.curv > 0; // turning right -> outside is the left (drop) side
      if (right && nearStation(s)) continue;
      addSign(s, right ? -5.5 : 5.0, chevTex, 0.6, 0.75, 1.3, !right);
    }

    // ---------- gas station checkpoint ----------
    const gasTex = signTex(512, 64, (c, w, h) => {
      c.fillStyle = '#1b3f9c'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffd400'; c.font = 'bold 40px sans-serif'; c.textAlign = 'center';
      c.fillText('GAS  ★  CHECKPOINT', w / 2, 46);
    });
    const gantry = new THREE.Group();
    const pole = lam('#d0d0d0');
    for (const x of [-6.2, 6.2]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 0.4), pole);
      p.position.set(x, 3.5, 0);
      p.castShadow = true;
      gantry.add(p);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12.8, 1.4, 0.3), lam('#1b3f9c'));
    beam.position.y = 6.4;
    beam.castShadow = true;
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(12.4, 1.3), basic(0xffffff, { map: gasTex }));
    banner.position.set(0, 6.4, 0.17);
    gantry.add(beam, banner);
    placeOnTrack(gantry, track, track.length, 0, false);
    g.add(gantry);
    for (const S of track.stations) g.add(makeGasStation(track, S, groundY));
    // advance warning for the halfway station
    const aheadTex = signTex(256, 128, (c, w, h) => {
      c.fillStyle = '#1b3f9c'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#fff'; c.lineWidth = 5; c.strokeRect(6, 6, w - 12, h - 12);
      c.fillStyle = '#ffd400'; c.font = 'bold 44px sans-serif'; c.textAlign = 'center'; c.fillText('GAS ★', w / 2, 56);
      c.fillStyle = '#fff'; c.font = 'bold 32px sans-serif'; c.fillText('← 400 M', w / 2, 102);
    });
    addSign(track.fuelStop - 400, 5.6, aheadTex, 2.4, 1.2, 2.6);

    // ---------- circling hawks ----------
    this.birds = [];
    const birdMat = basic('#2a2420');
    for (let s = 600; s < track.total; s += 1700) {
      const c = at(s, -70 - rnd() * 60, 30 + rnd() * 25).clone();
      for (let k = 0; k < 2; k++) {
        const obj = new THREE.Group();
        const wing = new THREE.BufferGeometry();
        wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.3, 0, 0, 0.3, 1.1, 0.05, 0.1], 3));
        const left = new THREE.Mesh(wing, birdMat), right = new THREE.Mesh(wing, birdMat);
        right.scale.x = -1;
        obj.add(left, right);
        g.add(obj);
        this.birds.push({ obj, left, right, cx: c.x, cy: c.y + k * 6, cz: c.z, r: 18 + rnd() * 20, speed: 0.25 + rnd() * 0.15, phase: rnd() * 6 });
      }
    }

    this.scene.add(g);
  }
}

// A canyon gas station on a rock-fill pad built out over the drop, on the left of the road at
// distance S. Pumps are on an island parallel to the road; pull in beside it (see CANYON_GAS).
export const CANYON_GAS = { island: -11, spots: [-8.9, -13.1], len: 3, edge: -27, half: 30 };
function makeGasStation(track, S, groundY) {
  const P = track.sample(S);
  const g = new THREE.Group();
  const add = (w, h, d, mat, x, y, z) => { const m = box(w, h, d, mat, x, y, z); g.add(m); return m; };
  const depth = P.y - groundY + 2;
  add(22.6, depth, 60, lam('#9a6a48'), -15.7, -depth / 2 - 0.02, 0);                     // rock fill
  add(22.6, 0.06, 60, lam('#7d7b78'), -15.7, 0.0, 0).receiveShadow = true;               // forecourt
  add(0.25, 0.25, 60, lam('#d8d0b8'), -27.1, 0.1, 0);                                     // kerb at the drop
  const I = CANYON_GAS.island;
  add(1.4, 0.3, 4.6, lam('#bdbdbd'), I, 0.15, 0);
  for (const z of [-2.45, 2.45]) add(1.42, 0.34, 0.3, lam('#e0b400'), I, 0.17, z);
  add(0.35, 5.0, 0.35, lam('#cccccc'), I, 2.8, 0);
  for (const z of [-1.2, 1.2]) {
    add(0.6, 1.7, 0.9, lam('#c0392b'), I, 1.15, z);
    add(0.62, 0.32, 0.92, lam('#f2f2f2'), I, 2.15, z);
    for (const sd of [-1, 1]) {
      add(0.02, 0.4, 0.62, basic('#1a1f26'), I + sd * 0.31, 1.62, z);
      add(0.01, 0.07, 0.42, basic('#b6ff8a'), I + sd * 0.322, 1.7, z);
      add(0.05, 0.95, 0.05, lam('#141414'), I + sd * 0.33, 1.0, z + 0.28);
      add(0.09, 0.2, 0.13, lam('#262626'), I + sd * 0.35, 1.28, z + 0.3);
    }
  }
  add(9, 0.6, 12, lam('#f4f4f4'), I, 5.35, 0);                                            // canopy
  add(9.05, 0.22, 12.05, basic('#1b3f9c'), I, 5.1, 0);
  add(8, 4, 14, lam('#e8e0cc'), -21.5, 2, 2);                                             // shop
  add(8.6, 0.4, 14.6, lam('#c0392b'), -21.5, 4.2, 2);
  add(0.05, 2.2, 1.4, basic('#24303c'), -17.47, 1.1, -2);
  add(0.05, 1.3, 6, basic('#4a6a88'), -17.47, 1.8, 4);
  add(0.05, 0.7, 9, basic('#1b3f9c'), -17.46, 3.5, 2);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  placeOnTrack(g, track, S, 0, false);
  g.rotation.order = 'YXZ';
  g.rotation.x = Math.atan(P.grade); // follow the slope of the road
  return g;
}

const _P = {};
// Place an object at distance s along the track, lateral offset x. oncoming=true faces backwards.
export function placeOnTrack(obj, track, s, x, oncoming) {
  track.sample(s, _P);
  obj.position.set(_P.x + Math.cos(_P.theta) * x, _P.y, _P.z + Math.sin(_P.theta) * x);
  obj.rotation.set(0, -_P.theta + (oncoming ? Math.PI : 0), 0);
}

// ---------------------------------------------------------------- vehicles
function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

// Side profile [z, y] pairs (front is negative z) extruded across the car's width.
function profile(points, width, bevel = 0.04) {
  const sh = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
  const geo = new THREE.ExtrudeGeometry(sh, {
    depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

// A flat glass panel between two profile points (windscreens).
function glassPanel(z0, y0, z1, y1, width, mat) {
  const len = Math.hypot(z1 - z0, y1 - y0);
  const m = box(width, 0.03, len, mat, 0, (y0 + y1) / 2 + 0.02, (z0 + z1) / 2);
  m.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
  return m;
}

const SHARED = {};
function shared() {
  if (SHARED.tyre) return SHARED;
  SHARED.tyreGeo = new THREE.CylinderGeometry(1, 1, 1, 16).rotateZ(Math.PI / 2);
  SHARED.tyre = lam('#151515');
  SHARED.hub = lam('#c8c8c8');
  SHARED.glass = new THREE.MeshLambertMaterial({ color: '#1a2533', side: DS });
  SHARED.trim = lam('#2a2a2a');
  SHARED.chrome = lam('#d8d8d8');
  SHARED.tail = basic('#d01010');
  SHARED.head = basic('#fff4c4');
  SHARED.plate = lam('#f2e6b0');
  return SHARED;
}

function addWheels(g, xs, zs, r = 0.33) {
  const S = shared();
  for (const x of xs) for (const z of zs) {
    const t = new THREE.Mesh(S.tyreGeo, S.tyre);
    t.scale.set(0.24, r, r);
    t.position.set(x, r, z);
    const h = new THREE.Mesh(S.tyreGeo, S.hub);
    h.scale.set(0.25, r * 0.55, r * 0.55);
    h.position.set(x * 1.005, r, z);
    g.add(t, h);
  }
}

function addLights(g, halfW, zFront, zRear, y) {
  const S = shared();
  for (const s of [-1, 1]) {
    g.add(box(0.42, 0.15, 0.05, S.tail, s * (halfW - 0.3), y + 0.05, zRear));
    g.add(box(0.36, 0.13, 0.05, S.head, s * (halfW - 0.3), y, zFront));
  }
  g.add(box(0.52, 0.13, 0.02, S.plate, 0, y - 0.18, zRear + 0.03));
}

function finish(g) {
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// Traffic vehicles. kind: 'sedan' | 'pickup' | 'van'. Front faces -Z.
export function makeVehicle(kind, color, police = false) {
  const S = shared();
  const g = new THREE.Group();
  const body = lam(color);
  if (kind === 'pickup') {
    g.add(new THREE.Mesh(profile([[-2.5, 0.38], [-2.56, 0.72], [-2.4, 0.98], [-1.25, 1.04], [-0.95, 1.62], [-0.05, 1.64], [0.05, 1.04], [2.5, 1.04], [2.56, 0.72], [2.5, 0.38]], 1.86), body));
    g.add(new THREE.Mesh(profile([[-1.12, 1.08], [-0.9, 1.56], [-0.12, 1.58], [-0.12, 1.08]], 1.9, 0), S.glass));
    g.add(glassPanel(-1.25, 1.04, -0.95, 1.62, 1.6, S.glass));
    g.add(box(1.62, 0.06, 2.3, S.trim, 0, 1.04, 1.2));
    g.add(box(1.92, 0.22, 0.2, S.chrome, 0, 0.45, -2.56), box(1.92, 0.22, 0.2, S.chrome, 0, 0.45, 2.56));
    addWheels(g, [-0.88, 0.88], [-1.6, 1.6], 0.38);
    addLights(g, 0.93, -2.57, 2.53, 0.78);
    return finish(g);
  }
  if (kind === 'truck') {
    g.add(new THREE.Mesh(profile([[-5.55, 0.55], [-5.6, 1.35], [-5.35, 1.62], [-4.35, 1.78], [-4.05, 2.8], [-2.75, 2.85], [-2.75, 0.55]], 2.3), body));
    g.add(glassPanel(-4.35, 1.78, -4.05, 2.8, 2.0, S.glass));
    g.add(box(2.34, 0.6, 0.9, S.glass, 0, 2.25, -3.45));
    g.add(box(2.48, 2.95, 8.0, lam('#e9e6df'), 0, 2.38, 1.55));         // box body
    g.add(box(2.5, 0.25, 8.05, body, 0, 1.05, 1.55));                    // body stripe
    g.add(box(2.1, 0.35, 11.0, S.trim, 0, 0.72, 0));                     // chassis
    g.add(box(2.36, 0.3, 0.2, S.chrome, 0, 0.62, -5.62));                 // bumper
    g.add(box(1.5, 0.6, 0.04, S.chrome, 0, 1.15, -5.6));                  // grille
    addWheels(g, [-1.02, 1.02], [-4.3, 2.6, 4.0], 0.5);
    addLights(g, 1.17, -5.62, 5.56, 1.02);
    return finish(g);
  }
  if (kind === 'van') {
    g.add(new THREE.Mesh(profile([[-2.4, 0.36], [-2.46, 0.78], [-2.25, 1.02], [-1.65, 1.2], [-1.15, 1.95], [2.35, 1.98], [2.42, 0.36]], 1.9), body));
    g.add(glassPanel(-1.65, 1.2, -1.15, 1.95, 1.7, S.glass));
    g.add(box(1.94, 0.42, 2.6, S.glass, 0, 1.6, 0.1));
    g.add(box(1.96, 0.24, 0.18, S.trim, 0, 0.45, -2.45), box(1.96, 0.24, 0.18, S.trim, 0, 0.45, 2.42));
    addWheels(g, [-0.9, 0.9], [-1.5, 1.5], 0.34);
    addLights(g, 0.95, -2.47, 2.44, 0.75);
    return finish(g);
  }
  // sedan
  g.add(new THREE.Mesh(profile([[-2.25, 0.3], [-2.32, 0.6], [-2.2, 0.74], [-1.05, 0.82], [-0.5, 1.3], [0.8, 1.32], [1.3, 0.88], [2.2, 0.82], [2.3, 0.6], [2.25, 0.3]], 1.8), body));
  g.add(new THREE.Mesh(profile([[-0.92, 0.87], [-0.47, 1.25], [0.78, 1.27], [1.17, 0.9]], 1.84, 0), S.glass));
  g.add(glassPanel(-1.05, 0.82, -0.5, 1.3, 1.55, S.glass));
  g.add(glassPanel(0.8, 1.32, 1.3, 0.88, 1.5, S.glass));
  g.add(box(1.88, 0.2, 0.18, S.trim, 0, 0.42, -2.3), box(1.88, 0.2, 0.18, S.trim, 0, 0.42, 2.3));
  g.add(box(0.9, 0.14, 0.04, S.trim, 0, 0.62, -2.33));
  for (const s of [-1, 1]) g.add(box(0.14, 0.1, 0.2, police ? S.trim : body, s * 0.96, 0.96, -0.55));
  addWheels(g, [-0.85, 0.85], [-1.4, 1.4]);
  addLights(g, 0.9, -2.33, 2.31, 0.66);
  if (police) {
    g.add(box(1.88, 0.36, 1.9, lam('#141414'), 0, 0.6, 0.1));
    g.add(box(1.3, 0.06, 0.34, S.chrome, 0, 1.36, 0.25));
    const red = basic('#ff2020'), blue = basic('#2040ff');
    g.add(box(0.62, 0.16, 0.32, red, -0.33, 1.47, 0.25));
    g.add(box(0.62, 0.16, 0.32, blue, 0.33, 1.47, 0.25));
    const tex = signTex(128, 32, (c, w, h) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#111'; c.font = 'bold 24px sans-serif'; c.textAlign = 'center'; c.fillText('POLICE', w / 2, 25);
    });
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), basic(0xffffff, { map: tex }));
    label.position.set(0, 0.74, 2.27);
    label.rotation.x = -0.15;
    g.add(label);
    g.userData.lights = { red, blue };
  }
  return finish(g);
}

export const makeSedan = (color, police = false) => makeVehicle('sedan', color, police);

// The player's rear-engined fastback coupe (shown on the title screen).
export function makeCoupe(color) {
  const S = shared();
  const g = new THREE.Group();
  const body = lam(color);
  g.add(new THREE.Mesh(profile([
    [-2.15, 0.3], [-2.2, 0.55], [-2.0, 0.68], [-0.75, 0.85], [-0.15, 1.28], [0.45, 1.3],
    [1.0, 1.16], [1.85, 0.86], [2.15, 0.76], [2.2, 0.42], [2.1, 0.3],
  ], 1.78), body));
  g.add(new THREE.Mesh(profile([[-0.68, 0.9], [-0.17, 1.24], [0.45, 1.26], [1.05, 1.1], [1.05, 0.9]], 1.82, 0), S.glass));
  g.add(glassPanel(-0.75, 0.85, -0.15, 1.28, 1.5, S.glass));
  g.add(glassPanel(0.5, 1.29, 1.3, 1.02, 1.4, S.glass));
  addWheels(g, [-0.84, 0.84], [-1.35, 1.35]);
  const lens = new THREE.CylinderGeometry(0.14, 0.14, 0.06, 16).rotateX(Math.PI / 2);
  for (const x of [-0.6, 0.6]) {
    const l = new THREE.Mesh(lens, S.head);
    l.position.set(x, 0.72, -1.98);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 6, 16), S.chrome);
    ring.position.set(x, 0.72, -2.0);
    g.add(l, ring);
    g.add(box(0.14, 0.09, 0.2, body, x * 1.55, 0.98, -0.6)); // mirrors
  }
  g.add(box(1.64, 0.1, 0.05, S.tail, 0, 0.62, 2.27));
  g.add(box(1.8, 0.16, 0.16, S.trim, 0, 0.4, -2.2), box(1.8, 0.16, 0.16, S.trim, 0, 0.4, 2.2));
  g.add(box(0.52, 0.12, 0.02, S.plate, 0, 0.5, 2.29));
  g.add(box(1.5, 0.05, 0.3, body, 0, 0.82, 2.02)); // ducktail
  return finish(g);
}

// Mid-engined twin-turbo wedge with a big rear wing (the second selectable car).
export function makeBerlinetta(color) {
  const S = shared();
  const g = new THREE.Group();
  const body = lam(color);
  const deck = (z) => 1.12 - ((z - 0.35) / 1.85) * 0.22; // rear deck height along its slope
  g.add(new THREE.Mesh(profile([
    [-2.25, 0.26], [-2.3, 0.46], [-2.15, 0.56], [-0.95, 0.78], [-0.3, 1.1], [0.35, 1.12],
    [2.2, 0.9], [2.28, 0.82], [2.3, 0.4], [2.2, 0.26],
  ], 1.98), body));
  // glass
  g.add(new THREE.Mesh(profile([[-0.84, 0.82], [-0.3, 1.06], [0.3, 1.08], [0.62, 0.95], [0.62, 0.84]], 2.0, 0), S.glass));
  g.add(glassPanel(-0.95, 0.78, -0.3, 1.1, 1.55, S.glass));
  // engine-cover louvres
  for (let z = 0.75; z < 1.95; z += 0.16) g.add(box(1.3, 0.025, 0.07, S.trim, 0, deck(z) + 0.01, z));
  // rear wing on two uprights
  for (const x of [-0.75, 0.75]) g.add(box(0.06, 0.32, 0.18, body, x, deck(2.0) + 0.16, 2.0));
  const wing = box(2.02, 0.05, 0.4, body, 0, deck(2.0) + 0.34, 2.05);
  wing.rotation.x = -0.08;
  g.add(wing);
  for (const x of [-1.0, 1.0]) g.add(box(0.03, 0.18, 0.44, body, x, deck(2.0) + 0.3, 2.05)); // end plates
  // side intakes, nose duct, splitter
  for (const s of [-1, 1]) {
    g.add(box(0.04, 0.22, 0.6, S.trim, s * 1.0, 0.72, 0.55));
    g.add(box(0.14, 0.08, 0.18, body, s * 1.04, 0.92, -0.55)); // mirrors
  }
  g.add(box(0.7, 0.03, 0.4, S.trim, 0, 0.66, -1.65));
  g.add(box(2.0, 0.04, 0.3, S.trim, 0, 0.24, -2.15));
  // slim lights in the nose, four round tail lights in a black panel
  for (const x of [-0.62, 0.62]) g.add(box(0.42, 0.07, 0.04, S.head, x, 0.52, -2.27));
  g.add(box(1.9, 0.26, 0.04, S.trim, 0, 0.62, 2.31));
  const lens = new THREE.CylinderGeometry(0.085, 0.085, 0.04, 14).rotateX(Math.PI / 2);
  for (const x of [-0.75, -0.5, 0.5, 0.75]) {
    const l = new THREE.Mesh(lens, S.tail);
    l.position.set(x, 0.63, 2.34);
    g.add(l);
  }
  g.add(box(0.52, 0.12, 0.02, S.plate, 0, 0.4, 2.31));
  for (const x of [-0.3, 0.3]) { // exhausts
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 8).rotateX(Math.PI / 2), S.chrome);
    ex.position.set(x, 0.3, 2.3);
    g.add(ex);
  }
  addWheels(g, [-0.9, 0.9], [-1.4, 1.42], 0.34);
  return finish(g);
}

// Tiny two-box city car with a contrasting white roof (the third selectable car).
export function makeMini(color) {
  const S = shared();
  const g = new THREE.Group();
  const body = lam(color);
  const white = lam('#f2f0ea');
  g.add(new THREE.Mesh(profile([
    [-1.52, 0.22], [-1.56, 0.5], [-1.46, 0.72], [-0.86, 0.78], [-0.62, 1.24],
    [1.3, 1.27], [1.5, 0.8], [1.56, 0.46], [1.5, 0.22],
  ], 1.42), body));
  g.add(new THREE.Mesh(profile([[-0.78, 0.82], [-0.58, 1.19], [1.26, 1.21], [1.42, 0.84]], 1.46, 0), S.glass));
  g.add(glassPanel(-0.86, 0.78, -0.62, 1.24, 1.2, S.glass));
  g.add(glassPanel(1.3, 1.27, 1.5, 0.8, 1.15, S.glass));
  g.add(box(1.38, 0.07, 1.98, white, 0, 1.3, 0.34)); // white roof
  const lens = new THREE.CylinderGeometry(0.11, 0.11, 0.06, 16).rotateX(Math.PI / 2);
  for (const x of [-0.48, 0.48]) {
    const l = new THREE.Mesh(lens, S.head);
    l.position.set(x, 0.64, -1.5);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 6, 16), S.chrome);
    ring.position.set(x, 0.64, -1.52);
    g.add(l, ring);
    g.add(box(0.12, 0.26, 0.04, S.tail, x * 1.2, 0.62, 1.55)); // upright tail lights
    g.add(box(0.1, 0.08, 0.14, S.chrome, x * 1.6, 0.9, -0.62)); // door mirrors
  }
  g.add(box(0.62, 0.22, 0.04, S.chrome, 0, 0.52, -1.56)); // grille
  for (let y = 0.45; y < 0.62; y += 0.05) g.add(box(0.56, 0.015, 0.05, S.trim, 0, y, -1.565));
  g.add(box(1.46, 0.07, 0.08, S.chrome, 0, 0.32, -1.56), box(1.46, 0.07, 0.08, S.chrome, 0, 0.32, 1.56));
  g.add(box(0.44, 0.11, 0.02, S.plate, 0, 0.44, 1.57));
  addWheels(g, [-0.66, 0.66], [-1.0, 1.0], 0.25);
  return finish(g);
}

// Boxy body-on-frame off-roader on big knobbly tyres, with a roof rack, light bar, snorkel and a
// spare wheel on the tailgate (the fifth selectable car).
export function makeTalus(color) {
  const S = shared();
  const g = new THREE.Group();
  const body = lam(color), black = lam('#1d1d1b'), steel = lam('#5b5e60');
  g.add(new THREE.Mesh(profile([
    [-2.22, 0.66], [-2.28, 1.08], [-2.12, 1.22], [-1.32, 1.27], [-0.95, 1.92], [1.98, 1.95], [2.22, 1.9], [2.26, 0.66],
  ], 1.86), body));
  g.add(new THREE.Mesh(profile([[-1.22, 1.32], [-0.9, 1.86], [1.92, 1.88], [1.92, 1.34]], 1.88, 0), S.glass));
  g.add(glassPanel(-1.32, 1.27, -0.95, 1.92, 1.66, S.glass));
  for (const z of [-0.1, 0.95]) g.add(box(1.9, 0.56, 0.1, body, 0, 1.6, z));        // door pillars
  g.add(box(1.5, 0.22, 3.7, black, 0, 0.56, 0));                                    // chassis rails
  g.add(box(1.94, 0.18, 4.42, black, 0, 0.74, 0));                                  // rocker cladding
  for (const sd of [-1, 1]) {
    for (const z of [-1.45, 1.4]) g.add(box(0.16, 0.14, 1.18, black, sd * 0.99, 1.0, z)); // wheel-arch flares
    g.add(box(0.26, 0.06, 1.7, black, sd * 1.02, 0.6, 0));                            // side steps
    g.add(box(0.1, 0.17, 0.22, black, sd * 1.02, 1.42, -1.08));                       // mirrors
    g.add(box(0.13, 0.34, 0.04, S.tail, sd * 0.84, 1.12, 2.28));                      // tail lights
  }
  // front: bumper, bull bar, slatted grille, round headlamps
  g.add(box(2.02, 0.24, 0.26, black, 0, 0.72, -2.32));
  g.add(box(1.62, 0.08, 0.08, steel, 0, 1.0, -2.47));
  for (const x of [-0.42, 0.42]) g.add(box(0.08, 0.42, 0.08, steel, x, 0.86, -2.46));
  g.add(box(0.9, 0.32, 0.04, black, 0, 1.03, -2.3));
  for (let y = 0.94; y < 1.15; y += 0.07) g.add(box(0.86, 0.025, 0.05, S.chrome, 0, y, -2.31));
  const lens = new THREE.CylinderGeometry(0.13, 0.13, 0.06, 16).rotateX(Math.PI / 2);
  for (const x of [-0.66, 0.66]) {
    const l = new THREE.Mesh(lens, S.head);
    l.position.set(x, 1.03, -2.29);
    g.add(l);
  }
  g.add(box(0.52, 0.12, 0.02, S.plate, 0, 0.72, -2.46));
  // rear: bumper, plate, spare wheel on the tailgate
  g.add(box(2.02, 0.2, 0.22, black, 0, 0.72, 2.32));
  g.add(box(0.52, 0.12, 0.02, S.plate, 0, 0.9, 2.28));
  const spare = new THREE.Mesh(S.tyreGeo, S.tyre);
  spare.scale.set(0.28, 0.4, 0.4); spare.rotation.y = Math.PI / 2; spare.position.set(0, 1.35, 2.42);
  const spareHub = new THREE.Mesh(S.tyreGeo, steel);
  spareHub.scale.set(0.3, 0.2, 0.2); spareHub.rotation.y = Math.PI / 2; spareHub.position.set(0, 1.35, 2.43);
  g.add(spare, spareHub);
  // roof rack with a light bar, and a snorkel up the right-hand pillar
  for (const x of [-0.84, 0.84]) g.add(box(0.06, 0.08, 2.7, black, x, 2.02, 0.5));
  for (const z of [-0.55, 0.25, 1.0, 1.75]) g.add(box(1.74, 0.05, 0.06, black, 0, 2.05, z));
  g.add(box(1.3, 0.13, 0.13, black, 0, 2.12, -0.82));
  for (const x of [-0.45, -0.15, 0.15, 0.45]) g.add(box(0.2, 0.08, 0.02, S.head, x, 2.12, -0.9));
  g.add(box(0.12, 1.02, 0.12, black, 0.99, 1.45, -1.24));
  g.add(box(0.17, 0.13, 0.24, black, 0.99, 1.99, -1.3));
  // big knobbly tyres on steel wheels
  for (const x of [-0.86, 0.86]) for (const z of [-1.45, 1.4]) {
    const t = new THREE.Mesh(S.tyreGeo, S.tyre);
    t.scale.set(0.32, 0.45, 0.45); t.position.set(x, 0.45, z);
    const h = new THREE.Mesh(S.tyreGeo, steel);
    h.scale.set(0.33, 0.22, 0.22); h.position.set(x * 1.01, 0.45, z);
    g.add(t, h);
    for (let k = 0; k < 10; k++) { // tread blocks around the shoulder
      const a = (k / 10) * Math.PI * 2;
      const lug = box(0.34, 0.07, 0.1, S.tyre, x, 0.45 + Math.sin(a) * 0.45, z + Math.cos(a) * 0.45);
      lug.rotation.x = -a;
      g.add(lug);
    }
  }
  return finish(g);
}

// Open-wheel single-seater. Origin is on the ground under the driver's eye (0, eye, 0); front faces -Z.
// userData: wheels (spin about X), steer (front pivots, turn about Y), helmet (hidden from the cockpit).
function taper(mat, z0, z1, w0, w1, b0, t0, b1, t1, x = 0) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getZ(i) + 0.5; // 0 at the front face (z0), 1 at the back (z1)
    const w = w0 + (w1 - w0) * u, bot = b0 + (b1 - b0) * u, top = t0 + (t1 - t0) * u;
    p.setXYZ(i, x + p.getX(i) * w, p.getY(i) > 0 ? top : bot, z0 + (z1 - z0) * u);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

export function makeF1(color) {
  const S = shared();
  const g = new THREE.Group();
  const body = lam(color), white = lam('#f2f2f2'), carbon = lam('#1b1c1f'), dark = lam('#0d0d0d');
  // nose and front of the tub, then the cockpit sides (open on top) and the seat
  g.add(taper(body, -2.42, -0.62, 0.16, 0.5, 0.2, 0.34, 0.16, 0.6));
  g.add(taper(white, -2.43, -1.95, 0.1, 0.2, 0.26, 0.345, 0.24, 0.39));
  g.add(taper(body, -0.62, -0.42, 0.5, 0.72, 0.14, 0.6, 0.12, 0.64));
  for (const sd of [-1, 1]) g.add(taper(body, -0.42, 0.42, 0.1, 0.1, 0.12, 0.64, 0.12, 0.7, sd * 0.33));
  g.add(box(0.56, 0.3, 0.84, dark, 0, 0.27, 0.0));
  g.add(box(0.62, 0.12, 0.2, lam(color), 0, 0.72, 0.36));                     // headrest
  // sidepods with intakes, engine cover and airbox, floor
  for (const sd of [-1, 1]) {
    g.add(taper(body, -0.35, 1.15, 0.48, 0.18, 0.12, 0.56, 0.12, 0.4, sd * 0.62));
    g.add(box(0.36, 0.26, 0.04, dark, sd * 0.64, 0.4, -0.37));
    g.add(box(0.12, 0.06, 0.16, body, sd * 0.56, 0.74, -0.34));                 // mirrors
    g.add(box(0.03, 0.18, 0.03, carbon, sd * 0.53, 0.64, -0.34));
  }
  g.add(taper(body, 0.42, 1.75, 0.48, 0.22, 0.12, 1.02, 0.12, 0.5));
  g.add(taper(white, 0.6, 1.7, 0.18, 0.1, 0.9, 1.035, 0.4, 0.515));             // stripe along the spine
  g.add(box(0.26, 0.2, 0.04, dark, 0, 0.92, 0.44));                           // airbox intake
  g.add(box(1.4, 0.04, 3.3, carbon, 0, 0.07, 0.2));
  // front wing: two elements and end plates
  g.add(box(1.86, 0.035, 0.36, carbon, 0, 0.11, -2.26));
  const flap = box(1.7, 0.03, 0.22, body, 0, 0.19, -2.13); flap.rotation.x = 0.35; g.add(flap);
  for (const sd of [-1, 1]) g.add(box(0.025, 0.22, 0.52, white, sd * 0.94, 0.2, -2.2));
  // rear wing on a central pylon
  g.add(box(0.06, 0.5, 0.2, carbon, 0, 0.72, 2.02));
  g.add(box(1.02, 0.05, 0.36, carbon, 0, 0.93, 2.12));
  const upper = box(1.0, 0.04, 0.24, body, 0, 1.06, 2.2); upper.rotation.x = -0.3; g.add(upper);
  for (const sd of [-1, 1]) g.add(box(0.03, 0.6, 0.62, white, sd * 0.52, 0.86, 2.14));
  g.add(box(0.5, 0.06, 0.2, carbon, 0, 0.28, 2.3));                           // diffuser
  g.add(box(0.06, 0.12, 0.04, S.tail, 0, 0.42, 2.26));                        // rain light
  // suspension arms
  const arm = (x0, x1, y, z) => g.add(box(Math.abs(x1 - x0), 0.025, 0.05, carbon, (x0 + x1) / 2, y, z));
  for (const sd of [-1, 1]) {
    arm(sd * 0.2, sd * 0.68, 0.42, -1.48); arm(sd * 0.12, sd * 0.68, 0.24, -1.62);
    arm(sd * 0.3, sd * 0.6, 0.46, 1.5); arm(sd * 0.3, sd * 0.6, 0.22, 1.62);
  }
  // exposed wheels: front ones steer
  const wheels = [], steer = [];
  const wheel = (x, z, r, w, front) => {
    const spin = new THREE.Group();
    const t = new THREE.Mesh(S.tyreGeo, S.tyre); t.scale.set(w, r, r); spin.add(t);
    const rim = new THREE.Mesh(S.tyreGeo, lam('#2b2d31')); rim.scale.set(w + 0.01, r * 0.62, r * 0.62); spin.add(rim);
    for (const a of [0, Math.PI / 2]) {
      const sp = box(w + 0.02, r * 1.1, 0.05, lam('#c9c9c9'), 0, 0, 0); sp.rotation.x = a; spin.add(sp);
    }
    const band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.82, 0.012, 4, 20), lam('#ffd400'));
    band.rotation.y = Math.PI / 2; band.position.x = Math.sign(x) * (w / 2 + 0.005); spin.add(band);
    wheels.push(spin);
    if (front) {
      const pivot = new THREE.Group();
      pivot.position.set(x, r, z);
      pivot.add(spin);
      steer.push(pivot);
      g.add(pivot);
    } else { spin.position.set(x, r, z); g.add(spin); }
  };
  wheel(-0.8, -1.55, 0.33, 0.3, true); wheel(0.8, -1.55, 0.33, 0.3, true);
  wheel(-0.78, 1.55, 0.35, 0.4, false); wheel(0.78, 1.55, 0.35, 0.4, false);
  // the driver's helmet
  const helmet = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), lam('#ffd400'));
  const visor = box(0.22, 0.06, 0.1, lam('#111111'), 0, 0.01, -0.11);
  helmet.add(shell, visor);
  helmet.position.set(0, 0.86, 0.02);
  g.add(helmet);
  g.userData = { wheels, steer, helmet, r: 0.34 };
  return finish(g);
}
