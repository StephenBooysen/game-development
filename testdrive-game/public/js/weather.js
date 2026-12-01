// Weather: drifting rain storms you can see on the horizon and drive into.
// Each storm is a dark cloud base over a curtain of falling rain. Near one, the sky darkens and the fog
// closes in; inside it, rain streaks past the camera, lightning flickers and the road loses grip.
import * as THREE from 'three';

export const WEATHER_MODES = ['storms', 'rain', 'clear'];
export const WEATHER_LABEL = { storms: 'PASSING STORMS', rain: 'NON-STOP RAIN', clear: 'CLEAR SKIES' };

const STORM_FOG = new THREE.Color('#58616b');
const FLASH_FOG = new THREE.Color('#c9d2e0');
const DROPS = 4000;       // rain streaks around the camera
const BOX = 36;           // half-size of the box of rain that follows the camera (m)
const BOX_H = 22;
const FALL = 11;          // rain fall speed (m/s)
const MAX_STORMS = 3;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Vertical streaks for the rain curtain hanging under a storm.
function curtainTex() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, 'rgba(255,255,255,0.0)'); gr.addColorStop(0.15, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.85, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0.15)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 256);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 70; i++) { // gaps between the streaks
    g.fillStyle = `rgba(0,0,0,${0.3 + Math.random() * 0.6})`;
    g.fillRect(Math.random() * 128, 0, 1 + Math.random() * 3, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A soft lumpy cloud for the storm's dark base.
function stormCloudTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  for (let i = 0; i < 40; i++) {
    const x = 40 + Math.random() * 176, y = 80 + Math.random() * 100, r = 24 + Math.random() * 46;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const v = 150 + Math.random() * 70;
    gr.addColorStop(0, `rgba(${v},${v},${v + 8},0.55)`); gr.addColorStop(1, `rgba(${v},${v},${v + 8},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Weather {
  // lights: { sun, hemi } - dimmed under the clouds and flashed by lightning
  constructor(scene, world, lights, sound) {
    this.scene = scene;
    this.world = world;
    this.lights = lights;
    this.sound = sound;
    this.sunBase = lights.sun.intensity;
    this.hemiBase = lights.hemi.intensity;
    this.fogNear = scene.fog.near;
    this.fogFar = scene.fog.far;
    this.fogBase = scene.fog.color.clone();
    this.mode = 'storms';
    try { const m = localStorage.getItem('canyonrun.weather'); if (WEATHER_MODES.includes(m)) this.mode = m; } catch { /* storage unavailable */ }
    this.storms = [];
    this.spawnIn = 15;    // seconds until the next storm forms
    this.rain = 0;        // how hard it is raining where you are, 0..1
    this.gloom = 0;       // how overcast the sky is, 0..1
    this.flash = 0;       // lightning brightness
    this.nextBolt = 6;
    this.flicker = 0;
    this.thunder = [];    // pending thunderclaps { t, loud }
    this.time = 0;
    this.last = null;     // last camera position (for the car's velocity)
    this.vel = new THREE.Vector3();

    this.curtainTex = curtainTex();
    this.cloudTex = stormCloudTex();

    // rain streaks: line segments in a box that travels with the camera
    const pos = new Float32Array(DROPS * 6);
    this.drops = new Float32Array(DROPS * 3);
    for (let i = 0; i < DROPS; i++) {
      this.drops[i * 3] = (Math.random() * 2 - 1) * BOX;
      this.drops[i * 3 + 1] = (Math.random() * 2 - 1) * BOX_H;
      this.drops[i * 3 + 2] = (Math.random() * 2 - 1) * BOX;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setDrawRange(0, 0);
    this.streaks = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: '#b8c4d2', transparent: true, opacity: 0.5, fog: false, depthWrite: false,
    }));
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 5;
    scene.add(this.streaks);
  }

  setMode(m) {
    this.mode = m;
    try { localStorage.setItem('canyonrun.weather', m); } catch { /* ignore */ }
    if (m !== 'storms') this.clearStorms();
    else this.spawnIn = 2;
  }
  cycle() { this.setMode(WEATHER_MODES[(WEATHER_MODES.indexOf(this.mode) + 1) % WEATHER_MODES.length]); return this.mode; }

  // the fog distances weather closes in from (open road and canyon use different ones)
  setBaseFog(near, far) { this.fogNear = near; this.fogFar = far; }

  // a fresh run: no storm overhead, the first one gathers a little way ahead
  reset() {
    this.clearStorms();
    this.spawnIn = 4;
    this.first = true;
    this.rain = this.gloom = this.mode === 'rain' ? 0.85 : 0;
    this.last = null;
  }

  clearStorms() {
    for (const s of this.storms) this.removeStorm(s);
    this.storms = [];
  }

  removeStorm(s) {
    this.scene.remove(s.group);
    s.curtain.geometry.dispose();
    s.curtain.material.map.dispose();
    s.curtain.material.dispose();
    for (const c of s.clouds) c.material.dispose(); // (sprites share one geometry: leave it)
  }

  // How much grip the road has left in the wet.
  get grip() { return 1 - 0.22 * this.rain; }

  // Wiper speed an automatic rain sensor would pick: 0 off, 1 intermittent, 2 slow, 3 fast.
  get sensor() { return this.rain < 0.04 ? 0 : this.rain < 0.3 ? 1 : this.rain < 0.65 ? 2 : 3; }

  spawnStorm(x, z) {
    const r = 650 + Math.random() * 650;
    const group = new THREE.Group();
    const H = 520;
    const curtain = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.92, r, H, 40, 1, true),
      new THREE.MeshBasicMaterial({ map: this.curtainTex.clone(), color: '#6d7783', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    curtain.material.map.repeat.set(Math.round(r / 45), 1);
    curtain.material.map.needsUpdate = true;
    curtain.position.y = H / 2 - 160;
    group.add(curtain);
    const clouds = [];
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5, d = Math.random() * r * 0.8;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.cloudTex, color: '#3c434c', transparent: true, opacity: 0, depthWrite: false, fog: false }));
      const k = r * (1.1 + Math.random() * 0.8);
      sp.scale.set(k, k * 0.5, 1);
      sp.position.set(Math.cos(a) * d, H - 160 + Math.random() * 120, Math.sin(a) * d);
      group.add(sp);
      clouds.push(sp);
    }
    group.position.set(x, 0, z);
    this.scene.add(group);
    const drift = 4 + Math.random() * 6, da = Math.random() * Math.PI * 2;
    this.storms.push({ x, z, r, vx: Math.cos(da) * drift, vz: Math.sin(da) * drift, group, curtain, clouds });
  }

  // pos: camera position. ahead(d): a point d metres further along your route, if the route is known.
  update(dt, { pos, dir, ahead, active }) {
    this.time += dt;
    if (this.last && dt > 0) this.vel.subVectors(pos, this.last).divideScalar(dt);
    if (!this.last || this.vel.lengthSq() > 120 * 120) this.vel.set(0, 0, 0); // teleported (new stage, menu)
    this.last = (this.last || new THREE.Vector3()).copy(pos);

    // ---- storms: form ahead of you, drift with the wind, break up once far behind
    if (this.mode === 'storms' && active) {
      this.spawnIn -= dt;
      if (this.spawnIn <= 0 && this.storms.length < MAX_STORMS) {
        const d = this.first ? 1900 + Math.random() * 500 : 2600 + Math.random() * 2400; // the first one is close: you'll be in it within a minute or two
        this.first = false;
        let x, z;
        const p = ahead ? ahead(d) : null;
        if (p) { x = p.x + (Math.random() - 0.5) * 900; z = p.z + (Math.random() - 0.5) * 900; }
        else {
          const side = (Math.random() - 0.5) * 1800, fx = dir.x, fz = dir.z, l = Math.hypot(fx, fz) || 1;
          x = pos.x + (fx / l) * d - (fz / l) * side; z = pos.z + (fz / l) * d + (fx / l) * side;
        }
        this.spawnStorm(x, z);
        this.spawnIn = 50 + Math.random() * 60;
      }
    } else if (this.storms.length && (!active || this.mode !== 'storms')) this.clearStorms();

    let rain = this.mode === 'rain' ? 0.85 : 0, gloom = rain;
    for (let i = this.storms.length - 1; i >= 0; i--) {
      const s = this.storms[i];
      s.x += s.vx * dt; s.z += s.vz * dt;
      const d = Math.hypot(s.x - pos.x, s.z - pos.z);
      if (d > 9000) { this.removeStorm(s); this.storms.splice(i, 1); continue; }
      s.group.position.set(s.x, pos.y, s.z);
      // heaviest in the middle, easing off toward the edge of the cell
      rain = Math.max(rain, (1 - smooth(s.r * 0.35, s.r * 1.05, d)) * 0.95 + (d < s.r * 0.35 ? 0.05 : 0));
      gloom = Math.max(gloom, (1 - smooth(s.r * 0.6, s.r + 1900, d)) * 0.92 + (d < s.r * 0.6 ? 0.08 : 0));
      // seen from afar the curtain is a grey wall; from inside you only see the rain around you
      const far = 1 - smooth(5500, 7500, d);
      s.curtain.material.opacity = 0.62 * far * smooth(s.r * 0.8, s.r * 1.6, d);
      s.curtain.material.map.offset.y = (this.time * 0.6) % 1;
      for (const c of s.clouds) c.material.opacity = 0.95 * far;
    }
    if (!active && this.mode === 'storms') rain = gloom = 0;
    // ease in and out so a storm rolls in rather than switching on
    this.rain += (rain - this.rain) * Math.min(1, dt * 0.6);
    this.gloom += (gloom - this.gloom) * Math.min(1, dt * 0.5);

    this.updateLightning(dt);
    this.applySky();
    this.updateStreaks(dt, pos);
    this.sound.rain?.(this.rain);
  }

  updateLightning(dt) {
    this.flash = Math.max(0, this.flash - dt * 5);
    if (this.rain > 0.55) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 7 + Math.random() * 16;
        const near = Math.random();
        this.flash = 0.6 + 0.6 * (1 - near);
        this.flicker = Math.random() < 0.6 ? 0.12 + Math.random() * 0.1 : 0; // a second strobe
        this.thunder.push({ t: 0.4 + near * 3, loud: 1 - near * 0.6 });
      }
    }
    if (this.flicker > 0 && (this.flicker -= dt) <= 0) this.flash = Math.max(this.flash, 0.9);
    for (let i = this.thunder.length - 1; i >= 0; i--) {
      if ((this.thunder[i].t -= dt) <= 0) { this.sound.thunder?.(this.thunder[i].loud); this.thunder.splice(i, 1); }
    }
  }

  applySky() {
    const g = this.gloom, f = Math.min(1, this.flash);
    const fog = this.scene.fog;
    fog.color.copy(this.fogBase).lerp(STORM_FOG, g * 0.9).lerp(FLASH_FOG, f * 0.7);
    this.scene.background.copy(fog.color);
    const thick = Math.max(g * 0.55, this.rain);
    fog.near = this.fogNear * (1 - 0.92 * thick);
    fog.far = this.fogFar * (1 - 0.72 * thick);
    this.lights.sun.intensity = this.sunBase * (1 - 0.85 * g) + f * 1.5;
    this.lights.hemi.intensity = this.hemiBase * (1 - 0.5 * g) + f * 3;
    this.world.setOvercast?.(g, f);
  }

  updateStreaks(dt, pos) {
    const n = Math.round(DROPS * Math.min(1, this.rain * 1.1));
    const geo = this.streaks.geometry;
    geo.setDrawRange(0, n * 2);
    this.streaks.visible = n > 0;
    if (!n) return;
    this.streaks.position.copy(pos);
    // rain falls and drifts in the wind; the car driving through it slants the streaks toward you
    const rx = -this.vel.x + 2.5, ry = -FALL + Math.min(0, -this.vel.y), rz = -this.vel.z + 1.2;
    const tail = 0.045, a = geo.attributes.position.array, D = this.drops;
    const wrap = (v, h) => (v > h ? v - 2 * h : v < -h ? v + 2 * h : v);
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const x = (D[k] = wrap(D[k] + rx * dt, BOX));
      const y = (D[k + 1] = wrap(D[k + 1] + ry * dt, BOX_H));
      const z = (D[k + 2] = wrap(D[k + 2] + rz * dt, BOX));
      const j = i * 6;
      if (x * x + z * z < 4 && y > -2 && y < 2.5) { a[j] = a[j + 3] = 0; a[j + 1] = a[j + 4] = 99; a[j + 2] = a[j + 5] = 0; continue; } // not inside the car
      a[j] = x; a[j + 1] = y; a[j + 2] = z;
      a[j + 3] = x - rx * tail; a[j + 4] = y - ry * tail; a[j + 5] = z - rz * tail;
    }
    geo.attributes.position.needsUpdate = true;
    this.streaks.material.opacity = 0.25 + 0.3 * this.rain + this.flash * 0.3;
  }
}
