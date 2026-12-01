import * as THREE from 'three';
import { Track } from './track.js';
import { CARS, MPH, KMH_PER_MPH, SPEED_LIMIT_KMH, POLICE_MAX_MPH, POLICE_CONTACT, POLICE_LOST, POLICE_BUMPS, stepSpeed, rpmFor, autoShift, wheelspin } from './physics.js';
import { World, makeSedan, makeVehicle, makeCoupe, makeBerlinetta, makeMini, makeF1, makeTalus, placeOnTrack, CANYON_GAS, SKY_HORIZON, SUN_DIR } from './world.js';
import { Dashboard, W, H, MIRROR, fmtTime } from './dashboard.js';
import { Pump, useFuel, roadside, LOW } from './fuel.js';
import { Sound } from './audio.js';
import { OpenRoad } from './openroad.js';
import { Weather, WEATHER_LABEL } from './weather.js';
import { WIPER_LABEL } from './glass.js';

let carIndex = 0;
try { carIndex = Math.max(0, CARS.findIndex((c) => c.id === localStorage.getItem('canyonrun.car'))); } catch { /* storage unavailable */ }
let CAR = CARS[carIndex];
const LIVES = 5;
const TRIGGER_KMH = 100;      // radar trap trips above this (posted limit 90 km/h)
const STAGE_LENGTH = 7000;    // metres to the gas station

// Where to drive: the original canyon stages, or a freshly generated open-road world.
const ROUTES = [
  { id: 'canyon', name: 'CANYON', desc: 'Race up the canyon to the gas station. Dodge traffic and the rocks, and watch your radar detector &mdash; the limit is 90 km/h.' },
  { id: 'flat', name: 'OPEN ROAD: FLATLANDS', desc: 'A huge new countryside of highways, farm roads and towns every game. Drive to the gas station under the green beacon, stop at STOP signs and mind the limits.' },
  { id: 'mountain', name: 'OPEN ROAD: MOUNTAINS', desc: 'Twisting passes, hairpins and guard rails through alpine valleys. Find the beacon, obey the signs and stay off the edge.' },
];
let routeIndex = 0;
try { routeIndex = Math.max(0, ROUTES.findIndex((r) => r.id === localStorage.getItem('canyonrun.route'))); } catch { /* storage unavailable */ }

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: true });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Render scale: 1 = retro 640x400, 2 = HD 1280x800. Toggle with G.
let RS = 2;
try { RS = localStorage.getItem('canyonrun.retro') === '1' ? 1 : 2; } catch { /* storage unavailable */ }
function applyScale() {
  renderer.setSize(W * RS, H * RS, false);
  document.getElementById('gl').classList.toggle('retro', RS === 1);
}
applyScale();
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY_HORIZON);
scene.fog = new THREE.Fog(SKY_HORIZON, 260, 2300);
const hemi = new THREE.HemisphereLight('#d8ecff', '#8a6a48', 1.5);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff0d6', 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 700 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);

const cam = new THREE.PerspectiveCamera(50, W / H, 0.1, 6000);
const mirrorCam = new THREE.PerspectiveCamera(16, MIRROR.w / MIRROR.h, 0.5, 2000);
mirrorCam.projectionMatrix.elements[0] *= -1; // mirror image
mirrorCam.projectionMatrixInverse.copy(mirrorCam.projectionMatrix).invert();

const world = new World(scene);
const dash = new Dashboard(document.getElementById('hud'), CAR);
const sound = new Sound();
const weather = new Weather(scene, world, { sun, hemi }, sound);
const titleEl = document.getElementById('title');
const loadingEl = document.getElementById('loading');

const MODELS = { 'rs-coupe': makeCoupe, 'tt-berlinetta': makeBerlinetta, 'peanut-600': makeMini, 'apex-f1': makeF1, 'talus-4x4': makeTalus };
const showcases = CARS.map((c) => { const m = MODELS[c.id](c.color); scene.add(m); return m; });
let showcase = showcases[carIndex];
let spin = 0; // extra turntable spin when switching cars

const TRAFFIC_COLORS = ['#e8e8e8', '#2a5bd7', '#d8c020', '#2e8b57', '#7a2a2a', '#555555', '#c87533', '#6a4fa0', '#a0a0a0', '#1e3a5f', '#b03030', '#e0d0b0'];
const KINDS = ['sedan', 'sedan', 'pickup', 'sedan', 'van', 'sedan', 'pickup'];
const traffic = TRAFFIC_COLORS.concat(TRAFFIC_COLORS.slice(0, 2)).map((col, i) => {
  const mesh = makeVehicle(KINDS[i % KINDS.length], col);
  scene.add(mesh);
  return { mesh, s: 0, x: 0, dir: 1, mph: 0, base: 0, active: false };
});
const police = { mesh: makeSedan('#f4f4f4', true), state: 'idle', s: 0, x: 0, mph: 0, clocked: 0, cool: 0, bumps: 0 };
scene.add(police.mesh);

// ---------- game state ----------
let track, mode = 'title', prevMode = 'play', time = 0;
const player = { s: 20, x: 1.8, h: 0, mph: 0, gear: 1, steer: 0, rpm: CAR.idle };
const game = { odo: 0, stage: 1, lives: LIVES, tickets: 0, fines: 0, stageTime: 0, totalTime: 0, auto: false, nextTrap: 0, fuel: CAR.tank, spent: 0 };
let msg = null, crashTimer = 0, crashKind = '', ticket = null, shiftCut = 0, beepTimer = 0, squeal = 0, jolt = 0;
let pump = null, pumpAt = null, pumpSnap = null, pumpAfter = 'play', atPump = null, nofuel = 0;
let bodyPose = null, wheelSpin = 0; // where to draw your own car this frame (null = hidden)

const keys = {};
const KEYMAP = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'pump',
};

function say(text, sub = '', secs = 2.5) { msg = { text, sub, until: time + secs }; }

const open = new OpenRoad({
  scene, cam, mirrorCam, world, sound, dash, say, game, followSun,
  getCar: () => CAR, getGrip: () => weather.grip, isAuto: () => game.auto, placeBody: (pose) => { bodyPose = pose; },
});

// Open-road mode sees much further across real terrain, so it needs a tighter near plane and different fog.
function setOpen(on) {
  scene.fog.near = on ? 350 : 260;
  scene.fog.far = on ? 1750 : 2300;
  weather.setBaseFog(scene.fog.near, scene.fog.far);
  cam.near = on ? 0.5 : 0.1;
  cam.updateProjectionMatrix();
  world.setMode(on ? 'open' : 'canyon');
  if (on) {
    traffic.forEach((c) => { c.active = false; c.mesh.visible = false; });
    police.state = 'idle';
    police.mesh.visible = false;
  }
}

function startStage(n) {
  game.stage = n;
  track = new Track(1000 + n * 7919, STAGE_LENGTH);
  world.setTrack(track);
  Object.assign(player, { s: 20, x: 1.8, h: 0, mph: 0, gear: 1, steer: 0 });
  game.stageTime = 0;
  game.nextTrap = 0;
  police.state = 'idle';
  police.mesh.visible = false;
  traffic.forEach((c, i) => spawnCar(c, 120 + i * 90 + Math.random() * 40));
  dash.clearCrack();
  mode = 'play';
  say(`STAGE ${n}`, 'REACH THE GAS STATION', 3);
}

function selectCar(i) {
  carIndex = (i + CARS.length) % CARS.length;
  CAR = CARS[carIndex];
  showcase = showcases[carIndex];
  spin = Math.PI;
  dash.setCar(CAR);
  sound.setVoice(CAR.voice);
  try { localStorage.setItem('canyonrun.car', CAR.id); } catch { /* ignore */ }
  const bar = (n) => `<span class="bar"><i style="width:${n * 10}%"></i></span>`;
  document.getElementById('carName').textContent = CAR.name;
  document.getElementById('carEngine').textContent = CAR.engine;
  document.getElementById('carBlurb').textContent = CAR.blurb;
  document.getElementById('carStats').innerHTML =
    [['POWER', CAR.bars.power], ['TOP SPEED', CAR.bars.speed], ['ACCEL', CAR.bars.accel], ['GRIP', CAR.bars.grip]]
      .map(([k, v]) => `<div><b>${k}</b>${bar(v)}</div>`).join('');
  document.getElementById('carSpecs').innerHTML =
    [['Power', CAR.specs.power], ['0-100 km/h', CAR.specs.zeroTo100], ['Top speed', CAR.specs.top], ['Gearbox', CAR.specs.gearbox],
      ['Fuel tank', `${CAR.tank} L &mdash; ABOUT ${CAR.fuelMins} MIN`]]
      .map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
  document.getElementById('carCount').textContent = `CAR ${carIndex + 1} / ${CARS.length}`;
}

function selectRoute(i) {
  routeIndex = (i + ROUTES.length) % ROUTES.length;
  const r = ROUTES[routeIndex];
  try { localStorage.setItem('canyonrun.route', r.id); } catch { /* ignore */ }
  document.getElementById('routeName').textContent = r.name;
  document.getElementById('routeDesc').innerHTML = r.desc;
  document.getElementById('routeCount').textContent = `ROUTE ${routeIndex + 1} / ${ROUTES.length}`;
}

function newGame() {
  Object.assign(game, { lives: LIVES, tickets: 0, fines: 0, totalTime: 0, stage: 1, fuel: CAR.tank, spent: 0 });
  pump = null; atPump = null;
  weather.reset();
  dash.glass.clear();
  raining = false;
  titleEl.classList.add('hidden');
  sound.init();
  const route = ROUTES[routeIndex].id;
  if (route === 'canyon') {
    setOpen(false);
    startStage(1);
    return;
  }
  startOpenRoad(route);
}

// Generating an open-road world takes a moment: show a progress screen while it's built in steps.
async function startOpenRoad(route) {
  mode = 'loading';
  msg = null;
  dash.clearCrack();
  setOpen(true);
  const bar = document.getElementById('loadBar'), step = document.getElementById('loadStep'), pct = document.getElementById('loadPct');
  document.getElementById('loadRoute').textContent = ROUTES[routeIndex].name;
  bar.style.width = '0%';
  loadingEl.classList.remove('hidden');
  const ok = await open.start(route, (label, p) => {
    bar.style.width = `${Math.round(p * 100)}%`;
    pct.textContent = `${Math.round(p * 100)}%`;
    step.textContent = label;
  });
  if (!ok || mode !== 'loading') return; // cancelled with Esc
  loadingEl.classList.add('hidden');
  mode = 'open';
}

function showTitle() {
  open.stop();
  setOpen(false);
  mode = 'title';
  titleEl.classList.remove('hidden');
  loadingEl.classList.add('hidden');
  // clear any in-progress run so nothing carries over to the menu
  msg = null;
  pump = null; pumpSnap = null; atPump = null;
  sound.pump(0);
  ticket = null;
  squeal = 0;
  player.mph = 0;
  player.rpm = CAR.idle;
  police.state = 'idle';
  dash.clearCrack();
  for (const k in keys) keys[k] = false;
  if (!track) { track = new Track(1000 + 7919, STAGE_LENGTH); world.setTrack(track); }
  traffic.forEach((c) => { c.active = false; c.mesh.visible = false; });
  police.mesh.visible = false;
}

// ---------- traffic ----------
function spawnCar(c, ahead) {
  for (let tries = 0; tries < 6; tries++) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const s = player.s + ahead + tries * 37;
    const x = dir > 0 ? 1.8 : -1.8;
    if (s > track.total - 40) break;
    const nearTrap = track.traps.some((t) => Math.abs(t - s) < 60);
    const clash = traffic.some((o) => o !== c && o.active && o.dir === dir && Math.abs(o.s - s) < 50);
    if (nearTrap || clash) continue;
    Object.assign(c, { s, x, dir, base: dir > 0 ? 40 + Math.random() * 18 : 45 + Math.random() * 20, active: true });
    c.mph = c.base;
    c.mesh.visible = true;
    return;
  }
  c.active = false;
  c.mesh.visible = false;
}

function updateTraffic(dt) {
  for (const c of traffic) {
    if (!c.active) continue;
    if (c.dir > 0) {
      // follow whatever is ahead in the lane (other cars, the player, a parked cruiser)
      let gap = Infinity, gapSpeed = 0;
      for (const o of traffic) {
        if (o === c || !o.active || o.dir < 0 || Math.abs(o.x - c.x) > 1) continue;
        const d = o.s - c.s;
        if (d > 0 && d < gap) { gap = d; gapSpeed = o.mph; }
      }
      const pd = player.s - c.s;
      if (Math.abs(player.x - c.x) < 2.2 && pd > 0 && pd < gap) { gap = pd; gapSpeed = player.mph; }
      const pold = police.s - c.s;
      if (police.mesh.visible && Math.abs(police.x - c.x) < 2 && pold > 0 && pold < gap) { gap = pold; gapSpeed = police.mph; }
      let target = c.base;
      if (gap < 40) target = Math.min(target, gapSpeed - (gap < 15 ? 10 : 0));
      if (gap < 9) target = 0;
      c.mph += Math.max(-30 * dt, Math.min(8 * dt, target - c.mph));
      c.mph = Math.max(0, c.mph);
    }
    c.s += c.dir * c.mph * MPH * dt;
    if (c.s < player.s - 160 || c.s > player.s + 1300) spawnCar(c, 700 + Math.random() * 500);
    else placeOnTrack(c.mesh, track, c.s, c.x, c.dir < 0);
  }
}

function laneFree(s, x) {
  return !traffic.some((c) => c.active && Math.abs(c.x - x) < 1 && c.s > s - 5 && c.s < s + (c.dir > 0 ? 45 : 90));
}

// ---------- police ----------
function updatePolice(dt) {
  const p = police;
  if (p.state === 'idle') {
    const ts = track.traps[game.nextTrap];
    if (ts !== undefined && player.s > ts - 1500) Object.assign(p, { state: 'parked', s: ts, x: 4.3, mph: 0 });
  }
  const gap = player.s - p.s;
  switch (p.state) {
    case 'parked':
      if (gap > 2) {
        if (player.mph * KMH_PER_MPH > TRIGGER_KMH && mode === 'play') {
          Object.assign(p, { state: 'chase', cool: 0, bumps: 0 });
          p.clocked = Math.round(player.mph * KMH_PER_MPH);
          say('RADAR TRAP!', `CLOCKED AT ${p.clocked} KM/H - POLICE IN PURSUIT`, 3);
        } else p.state = 'passed';
      }
      break;
    case 'passed':
    case 'done':
      if (gap > 400) retirePolice();
      break;
    case 'chase': {
      // flat out (140 km/h at most) until close, then ram your back bumper; ease off for a moment after each hit
      p.cool = Math.max(0, p.cool - dt);
      const target = Math.min(POLICE_MAX_MPH, p.cool > 0 || gap < 0 ? player.mph - 4 : gap < 40 ? player.mph + 14 : POLICE_MAX_MPH);
      p.mph = Math.max(0, p.mph + Math.max(-30 * dt, Math.min(22 * dt, target - p.mph)));
      const tx = gap < 60 ? Math.max(-3, Math.min(4.2, player.x)) : laneFree(p.s, 1.8) ? 1.8 : -1.8;
      p.x += Math.max(-5 * dt, Math.min(5 * dt, tx - p.x));
      p.s += p.mph * MPH * dt;
      if (Math.abs(player.x - p.x) < 1.9 && p.s > player.s - POLICE_CONTACT && gap > -2) {
        p.s = player.s - POLICE_CONTACT; // bumper to bumper
        if (mode === 'play' && p.cool <= 0 && p.mph > player.mph + 1) bumpPlayer();
      }
      const g2 = player.s - p.s;
      if (mode === 'play' && g2 < 25 && g2 > -3 && player.mph < 12) {
        // slowed to a crawl with a cruiser on your tail (by choice or by being rammed): you're caught
        p.state = 'pullover';
        mode = 'pullover';
        say('PULL OVER!', 'THE POLICE HAVE STOPPED YOU', 3);
      } else if (gap > POLICE_LOST || mode === 'stageclear') {
        retirePolice();
        if (mode === 'play') say('YOU LOST THEM!', 'THE POLICE GAVE UP', 2.5);
      }
      break;
    }
    case 'pullover': {
      const want = player.s + 14;
      p.mph = p.s < want ? player.mph + 15 : player.mph;
      p.s += p.mph * MPH * dt;
      const tx = p.s > player.s + 6 ? 4.1 : -1.2;
      p.x += Math.max(-4 * dt, Math.min(4 * dt, tx - p.x));
      if (player.mph <= 0.01 && p.s >= want - 1.5 && Math.abs(p.x - 4.1) < 0.2) {
        p.mph = 0;
        p.state = 'ticket';
        mode = 'ticket';
        const fine = 50 + Math.round((p.clocked - SPEED_LIMIT_KMH) * 3);
        game.tickets++;
        game.fines += fine;
        ticket = {
          name: 'DRIVER', vehicle: CAR.name, speed: p.clocked, fine,
          plate: `CR-${String(1000 + ((game.stage * 7 + game.tickets * 131) % 9000))}`,
        };
      }
      break;
    }
  }
  const lit = p.state === 'chase' || p.state === 'pullover' || p.state === 'ticket';
  const L = p.mesh.userData.lights;
  const on = Math.floor(time * 6) % 2 === 0;
  L.red.color.set(lit && on ? '#ff2020' : '#5a1010');
  L.blue.color.set(lit && !on ? '#3060ff' : '#101a5a');
  if (p.state !== 'idle') {
    p.mesh.visible = true;
    placeOnTrack(p.mesh, track, p.s, p.x, false);
  }
}

// The cruiser rams your back bumper: you lose speed and get knocked off line. The third ram stops you.
function bumpPlayer() {
  const p = police;
  player.mph = Math.max(0, player.mph * 0.75 - 3);
  player.h += (Math.random() < 0.5 ? -1 : 1) * (0.07 + Math.random() * 0.09);
  p.mph = Math.max(0, player.mph - 2);
  p.s -= 1.2;
  p.cool = 1.4;
  p.bumps++;
  jolt = 0.45;
  sound.bump();
  if (p.bumps >= POLICE_BUMPS) {
    p.state = 'pullover';
    mode = 'pullover';
    say('PULL OVER!', 'THE POLICE RAMMED YOU TO A STOP', 3);
  } else if (p.bumps === 1) say('BUMPED BY THE POLICE!', 'STOP FOR YOUR TICKET - OR OUTRUN THEM (THEY TOP OUT AT 140 KM/H)', 2);
  else say('RAMMED AGAIN!', 'ONE MORE HIT AND THEY WILL STOP YOU', 2);
}

function retirePolice() {
  police.state = 'idle';
  police.mesh.visible = false;
  game.nextTrap++;
}

// ---------- player ----------
function crash(kind, text) {
  mode = 'crash';
  crashKind = kind;
  crashTimer = 2.6;
  player.mph = 0;
  game.lives--;
  dash.crack();
  sound.crash();
  say(text, game.lives > 0 ? `${game.lives} CAR${game.lives === 1 ? '' : 'S'} LEFT` : '', 2.6);
  if (police.state === 'chase') retirePolice();
}

function afterCrash() {
  if (game.lives <= 0) {
    mode = 'gameover';
    say('GAME OVER', 'PRESS ENTER TO CHOOSE A CAR', 9999);
    return;
  }
  Object.assign(player, { x: 1.8, h: 0, mph: 0, gear: 1, steer: 0 });
  for (const c of traffic) if (c.active && Math.abs(c.s - player.s) < 120) spawnCar(c, 500 + Math.random() * 600);
  dash.clearCrack();
  mode = 'play';
}

// The canyon gas station (distance S along the road) whose forecourt is at distance s, if any.
const stationAt = (s) => track.stations.find((S) => Math.abs(s - S) < CANYON_GAS.half);

function updatePlayer(dt) {
  const p = player;
  const driving = mode === 'play';
  const engine = game.fuel > 0;
  const throttle = driving && keys.gas && engine ? 1 : 0;
  const s0 = p.s, x0 = p.x;
  const S = stationAt(p.s), forecourt = S != null && p.x < -4.4 && p.x > CANYON_GAS.edge;
  let brake = driving && keys.brake ? 1 : 0;
  if (mode === 'stageclear') brake = 0.6;
  const steerTarget = driving ? (keys.right ? 1 : 0) - (keys.left ? 1 : 0) : 0;

  if (game.auto) {
    const g = autoShift(CAR, p.mph, p.gear);
    if (g !== p.gear && shiftCut <= 0) { p.gear = g; shiftCut = 0.25; }
  }
  shiftCut -= dt;

  const offroad = Math.abs(p.x) > 3.9 && !forecourt;
  if (mode === 'pullover') p.mph = Math.max(0, p.mph - 14 * dt);
  else if (mode === 'play' || mode === 'stageclear') {
    p.mph = stepSpeed(CAR, p.mph, p.gear, shiftCut > 0 ? 0 : throttle, brake, dt, offroad);
  }
  if (mode === 'pullover' || mode === 'ticket') {
    // coast down a gear at a time like a real driver would
    while (p.gear > 1 && rpmFor(CAR, p.mph, p.gear) < 2000) p.gear--;
  }
  const rpm = rpmFor(CAR, p.mph, p.gear);
  const launch = p.mph < 15 && p.gear === 1 && throttle ? 2600 + Math.random() * 300 : 0;
  const spinning = mode === 'play' && wheelspin(CAR, p.mph, p.gear, throttle);
  const flare = spinning ? Math.min(CAR.limiter, rpm + 900 + Math.random() * 250) : 0; // tyres break loose
  p.rpm += (Math.max(rpm, launch, flare, throttle ? 1200 : 0) - p.rpm) * Math.min(1, dt * 12);
  if (!engine) p.rpm = p.mph > 4 ? rpm : 0;
  else if (['play', 'pullover', 'ticket', 'stageclear'].includes(mode)) fuelWarning(useFuel(game, CAR, p.rpm, throttle, dt));

  p.steer += (steerTarget - p.steer) * Math.min(1, dt * (steerTarget ? 5 : 8));
  const v = p.mph * MPH;
  const P = track.sample(p.s);
  if (mode === 'play' || mode === 'stageclear') {
    // Heading relative to the road: steering turns the car, road curvature pulls it outward.
    const grip = CAR.grip * weather.grip; // the wet road has less grip
    const maxCurv = Math.min(0.12, grip / Math.max(v * v, 1));
    p.h += (p.steer * maxCurv * v - P.curv * v) * dt;
    if (spinning) p.h += p.steer * 0.35 * dt; // power oversteer: the tail steps out
    p.h -= p.h * CAR.assist * Math.min(1, v / 10) * dt;
    p.h = Math.max(-0.5, Math.min(0.5, p.h));
    p.x += v * Math.sin(p.h) * dt;
    squeal = Math.min(1, Math.max(0, (Math.abs(P.curv) * v * v / grip - 0.8) * 3)) * (v > 15 ? 1 : 0);
    if (spinning) squeal = Math.max(squeal, 0.8);
  } else {
    squeal = 0;
    p.h *= Math.max(0, 1 - dt * 4);
    if (mode === 'pullover') p.x += Math.max(-2.5 * dt, Math.min(2.5 * dt, 4.0 - p.x));
  }
  p.s += v * Math.cos(p.h) * dt;

  if (mode !== 'play') return;
  if (p.x > 4.6) return crash('wall', 'CRASHED INTO THE ROCKS!');
  const S2 = stationAt(p.s);
  if (S2 != null) {
    // on the gas station's pad: the drop is at its far edge, and there are pumps and a shop to avoid
    if (p.x < CANYON_GAS.edge) return crash('edge', 'OVER THE EDGE!');
    const a = p.s - S2;
    const island = Math.abs(a) < 4.5 && Math.abs(p.x - CANYON_GAS.island) < 1.62;
    const shop = p.x < -16.6 && a > -11.2 && a < 7.2;
    if (island || shop) {
      if (v > 7) return crash('wall', island ? 'HIT THE PUMPS!' : 'HIT THE GAS STATION!');
      if (v > 1.5) { sound.bump(); jolt = 0.15; }
      p.s = s0; p.x = x0; p.mph = 0;
    }
  } else if (p.x < -5.6) return crash('edge', 'OVER THE EDGE!');
  // stopped beside a pump?
  const was = atPump;
  atPump = null;
  if (S2 != null && p.mph < 0.75 && Math.abs(p.s - S2) < 3) CANYON_GAS.spots.forEach((sx, k) => { if (Math.abs(p.x - sx) < 1.4) atPump = { S: S2, k }; });
  if (atPump && !was) say('PRESS ENTER TO FILL UP', `CANYON GAS - ${CAR.grade}`, 3);
  if (!engine && p.mph < 0.3) {
    mode = 'nofuel';
    nofuel = 4.5;
    say('OUT OF FUEL', 'CALLING ROADSIDE ASSISTANCE...', 4.5);
    return;
  }
  for (const c of traffic) {
    if (c.active && Math.abs(c.s - p.s) < 4.4 && Math.abs(c.x - p.x) < 1.85) return crash('car', 'COLLISION!');
  }
  const ps = police.state;
  if ((ps === 'parked' || ps === 'passed' || ps === 'done') && Math.abs(police.s - p.s) < 4.4 && Math.abs(police.x - p.x) < 1.85) {
    return crash('car', 'YOU HIT A POLICE CAR!');
  }
  if (p.s >= track.length) {
    mode = 'stageclear';
    game.totalTime += game.stageTime;
    say(`STAGE ${game.stage} COMPLETE`, `TIME ${fmtTime(game.stageTime)} - PRESS ENTER${game.fuel < CAR.tank * 0.97 ? ' TO FILL UP' : ''}`, 9999);
  }
}

function fuelWarning(ev) {
  if (!ev) return;
  const next = (nextStation() - player.s) / 1000;
  if (ev === 'low') { sound.chime(); say('LOW FUEL', `NEXT GAS ${next.toFixed(1)} KM`, 3); }
  else if (ev === 'critical') { sound.chime(); say('FUEL CRITICAL!', 'THE TANK IS NEARLY DRY', 3); }
  else if (ev === 'empty') say('OUT OF FUEL!', 'THE ENGINE HAS DIED - COAST TO A STOP', 3);
}

// the next gas station up the road: the halfway one, or the finish
const nextStation = () => (player.s < track.fuelStop + 3 ? track.fuelStop : track.length);

// ---------- filling up (canyon) ----------
function beginPump(S, k, after) {
  pumpAt = { S, k };
  pumpSnap = { s: S, x: CANYON_GAS.spots[k], h: 0 };
  pumpAfter = after;
  pump = new Pump({ car: CAR, game, sound, name: S === track.fuelStop ? 'CANYON GAS - HALFWAY' : 'CANYON GAS - CHECKPOINT', priceAdj: 0.12 });
  player.mph = 0; player.steer = 0;
  atPump = null;
  mode = 'fuel';
}

function updatePump(dt) {
  pump.update(dt, !!keys.pump);
  if (pumpSnap && pump.outside) { Object.assign(player, pumpSnap, { gear: 1 }); pumpSnap = null; }
  player.rpm = pump.engineOn ? CAR.idle : 0;
  if (!pump.done) return;
  pump = null;
  if (pumpAfter === 'next') startStage(game.stage + 1);
  else mode = 'play';
}

// Your own car: the open-wheeler's body is always in view; any car is shown when you stand at the pump.
function carPose() {
  const P = track.sample(player.s);
  return {
    x: P.x + Math.cos(P.theta) * player.x, y: P.y, z: P.z + Math.sin(P.theta) * player.x,
    yaw: P.theta + player.h, pitch: Math.atan(P.grade), roll: 0, steer: player.steer, speed: player.mph * MPH, helmet: false,
  };
}

function applyBody(dt) {
  showcases.forEach((m) => { m.visible = false; });
  if (!bodyPose) return;
  const m = showcase, u = m.userData;
  m.visible = true;
  m.position.set(bodyPose.x, bodyPose.y, bodyPose.z);
  m.rotation.order = 'YXZ';
  m.rotation.set(bodyPose.pitch || 0, -bodyPose.yaw, bodyPose.roll || 0);
  if (u.wheels) {
    wheelSpin += ((bodyPose.speed || 0) / u.r) * dt;
    for (const w of u.wheels) w.rotation.x = -wheelSpin;
    for (const sp of u.steer) sp.rotation.y = -(bodyPose.steer || 0) * 0.32;
  }
  if (u.helmet) u.helmet.visible = !!bodyPose.helmet;
}

// ---------- camera ----------
const camDir = new THREE.Vector3();
function updateCamera() {
  const p = player;
  if (pump?.outside && !pumpSnap) {
    // standing at the end of the pump island, looking back at the car
    const P = track.sample(pumpAt.S), sx = CANYON_GAS.spots[pumpAt.k], I = CANYON_GAS.island;
    const fx = Math.sin(P.theta), fz = -Math.cos(P.theta), rx = Math.cos(P.theta), rz = Math.sin(P.theta);
    const cx = I - (sx - I) * 0.9, ca = 8.6;
    cam.position.set(P.x + fx * ca + rx * cx, P.y + P.grade * ca + 2.1, P.z + fz * ca + rz * cx);
    cam.lookAt(P.x - fx * 0.6 + rx * (sx + (sx - I) * 0.3), P.y + 0.6, P.z - fz * 0.6 + rz * (sx + (sx - I) * 0.3));
    followSun();
    return;
  }
  const P = track.sample(p.s);
  const yaw = P.theta + p.h;
  let y = P.y + (CAR.eye ?? 1.12), pitch = Math.atan(P.grade) - 0.03;
  let shake = 0;
  if (mode === 'crash') {
    const t = 2.6 - crashTimer;
    if (crashKind === 'edge') { y -= Math.min(40, t * t * 6); pitch -= Math.min(0.9, t * 0.6); }
    else shake = Math.max(0, 0.5 - t) * 0.6;
  } else if (mode === 'play') shake = Math.min(p.mph / 150, 1) * 0.015 + (Math.abs(p.x) > 3.9 ? 0.04 : 0);
  shake += jolt;
  cam.position.set(
    P.x + Math.cos(P.theta) * p.x + (Math.random() - 0.5) * shake,
    y + (Math.random() - 0.5) * shake,
    P.z + Math.sin(P.theta) * p.x,
  );
  camDir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  cam.lookAt(cam.position.clone().add(camDir));
  cam.rotateZ(-p.steer * 0.015);
  mirrorCam.position.copy(cam.position).y += 0.12;
  if (CAR.open) { // wing mirror on the right sidepod
    mirrorCam.position.x += Math.cos(yaw) * 0.62;
    mirrorCam.position.z += Math.sin(yaw) * 0.62;
    mirrorCam.position.y -= 0.26;
  }
  mirrorCam.lookAt(mirrorCam.position.clone().sub(camDir.setY(0)));
  followSun();
}

// Keep the shadow-casting sun centred just ahead of the camera.
const sunAhead = new THREE.Vector3();
function followSun() {
  world.follow(cam.position);
  const ahead = cam.getWorldDirection(sunAhead).setY(0);
  if (ahead.lengthSq() < 1e-6) ahead.set(0, 0, -1);
  ahead.normalize().multiplyScalar(60);
  sun.target.position.copy(cam.position).add(ahead);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 350);
}

function updateTitle() {
  const P = track.sample(40);
  showcases.forEach((m) => { m.visible = m === showcase; });
  placeOnTrack(showcase, track, 40, 1.8, false);
  const u = showcase.userData;
  if (u.helmet) u.helmet.visible = true;
  if (u.steer) u.steer.forEach((sp) => { sp.rotation.y = 0; });
  spin *= 0.9;
  showcase.rotation.y += spin;
  const a = time * 0.35;
  cam.position.set(showcase.position.x + Math.cos(a) * 7.5, P.y + 1.9, showcase.position.z + Math.sin(a) * 7.5);
  cam.lookAt(showcase.position.x, P.y + 0.7, showcase.position.z);
  camDir.set(-Math.cos(a), 0, -Math.sin(a));
  followSun();
}

// ---------- main loop ----------
function update(dt) {
  time += dt;
  if (msg && time > msg.until) msg = null;
  world.update(time);
  if (mode === 'title') {
    updateTitle();
    updateWeather(dt, false);
    sound.update(CAR.idle, 0, false, 0, time); // idle engine, siren off
    return;
  }
  if (mode === 'paused' || mode === 'loading') return;
  bodyPose = null;
  if (mode === 'open') open.update(dt, keys);
  else updateCanyon(dt);
  applyBody(dt);
  updateWeather(dt, true);
}

// ---------- weather ----------
let raining = false;
const weatherDir = new THREE.Vector3();
function updateWeather(dt, active) {
  const inOpen = mode === 'open';
  // in the canyon, storms gather over the road ahead; on the open road, ahead of wherever you're pointing
  const ahead = !inOpen && track ? (d) => track.sample(Math.min(track.total, player.s + d)) : null;
  weather.update(dt, { pos: cam.position, dir: cam.getWorldDirection(weatherDir), ahead, active });
  if (!active) { sound.rain(weather.rain * 0.5); return; }
  const speed = (inOpen ? open.p.mph : player.mph) * MPH;
  dash.glass.update(dt, weather.rain, speed, weather.sensor, !!CAR.open, (k) => sound.wiper(k));
  if (!raining && weather.rain > 0.35) {
    raining = true;
    if (!msg) say(weather.rain > 0.6 ? 'HEAVY RAIN' : 'RAIN', 'WET ROAD - LESS GRIP IN THE CORNERS', 2.5);
  } else if (raining && weather.rain < 0.12) raining = false;
}

function showWeather() {
  document.getElementById('weatherHint').textContent = `R  WEATHER: ${WEATHER_LABEL[weather.mode]}`;
}

function updateCanyon(dt) {
  if (['play', 'pullover', 'ticket', 'crash', 'fuel', 'nofuel'].includes(mode)) game.stageTime += dt;
  jolt = Math.max(0, jolt - dt * 1.5);
  const s0 = player.s;
  if (mode === 'fuel') updatePump(dt);
  else updatePlayer(dt);
  if (mode === 'nofuel' && (nofuel -= dt) <= 0) {
    const { litres, fee } = roadside(game, CAR);
    game.stageTime += 60;
    sound.starter();
    mode = 'play';
    say('ROADSIDE ASSISTANCE', `${litres} L DELIVERED FOR $${fee} - NEXT GAS ${((nextStation() - player.s) / 1000).toFixed(1)} KM`, 4);
  }
  if (CAR.open || pump?.outside) bodyPose = carPose();
  game.odo += Math.max(0, player.s - s0) / 1000; // km
  updateTraffic(dt);
  updatePolice(dt);
  if (mode === 'crash' && (crashTimer -= dt) <= 0) afterCrash();
  if (mode === 'ticket' && !ticket) mode = 'play';
  updateCamera();

  // radar detector
  let radar = 0;
  const ahead = police.s - player.s;
  if (police.state === 'parked' && ahead > 0 && ahead < 700) radar = Math.ceil((1 - ahead / 700) * 8);
  if (police.state === 'chase' || police.state === 'pullover') radar = 8;
  if (radar && mode === 'play' && (beepTimer -= dt) <= 0) { sound.beep(1500 + radar * 60); beepTimer = 1.1 - radar * 0.12; }
  game.radar = radar;

  const engine = game.fuel > 0 && mode !== 'nofuel';
  const load = mode === 'play' && keys.gas && engine ? 1 : 0;
  sound.update(!engine ? 0 : mode === 'crash' || mode === 'gameover' ? CAR.idle * 0.9 : player.rpm, load,
    ['chase', 'pullover'].includes(police.state), squeal, time);
}

// mini / big map of the canyon: the road, its two gas stations and the police
let canyonMap = null;
function canyonMapData() {
  if (!canyonMap || canyonMap.track !== track) {
    const pts = [], P = {};
    for (let s = 0; s <= track.total; s += 24) { track.sample(s, P); pts.push(P.x, P.z); }
    const gas = track.stations.map((S) => { track.sample(S, P); return { x: P.x - Math.cos(P.theta) * 15.7, z: P.z - Math.sin(P.theta) * 15.7 }; });
    canyonMap = { track, roads: [{ pts, type: 'country' }], gas };
  }
  const pose = carPose(), next = canyonMap.gas[player.s < track.fuelStop + 3 ? 0 : 1];
  const cops = police.mesh.visible ? [{ x: police.mesh.position.x, z: police.mesh.position.z, chase: police.state === 'chase' }] : [];
  return {
    x: pose.x, z: pose.z, yaw: pose.yaw, roads: canyonMap.roads, gas: canyonMap.gas, towns: [], cops,
    dest: { ...canyonMap.gas[1], name: 'CHECKPOINT' }, nearGas: next, low: game.fuel < CAR.tank * LOW,
  };
}

function render() {
  if (mode === 'loading') return; // the loading screen sits over the last title frame
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W * RS, H * RS);
  renderer.render(scene, cam);
  const outside = (pump || open.pump)?.outside;
  if (mode !== 'title' && !outside) {
    const M = dash.mirror || MIRROR;
    const vy = (H - M.y - M.h) * RS; // WebGL viewport origin is bottom-left
    renderer.setScissorTest(true);
    renderer.setScissor(M.x * RS, vy, M.w * RS, M.h * RS);
    renderer.setViewport(M.x * RS, vy, M.w * RS, M.h * RS);
    renderer.render(scene, mirrorCam);
    renderer.setScissorTest(false);
  }
  if (mode === 'open' || (mode === 'paused' && prevMode === 'open')) {
    dash.draw({ ...open.hud(keys), mode: mode === 'paused' ? 'paused' : open.mode, message: msg?.text, sub: msg?.sub });
    return;
  }
  const fuel = game.fuel / CAR.tank, nextGas = track ? nextStation() - player.s : 0;
  let lcd = null;
  if (atPump && mode === 'play') lcd = 'PRESS ENTER TO FILL UP';
  else if (mode === 'nofuel') lcd = 'OUT OF FUEL - HELP IS COMING';
  else if (fuel < LOW && mode !== 'stageclear') lcd = `${fuel <= 0 ? 'NO FUEL' : 'LOW FUEL'}  GAS ${Math.max(0, nextGas / 1000).toFixed(2)}KM`;
  const mapData = track && open.mapMode !== 'off' ? canyonMapData() : null;
  dash.draw({
    mode, time, steer: player.steer, odo: game.odo,
    throttle: mode === 'play' && !!keys.gas, brake: mode === 'play' && !!keys.brake, rpm: player.rpm, mph: player.mph, gear: player.gear, auto: game.auto,
    radar: game.radar || 0, radarFlash: police.state === 'chase' || police.state === 'pullover',
    oilTemp: Math.min(1, 0.35 + player.rpm / 14000), fuel, lcd, limit: SPEED_LIMIT_KMH,
    lives: game.lives, tickets: game.tickets, fines: game.fines, stage: game.stage,
    distLeft: nextGas, stageTime: game.stageTime,
    pump: pump ? pump.hud() : null, map: open.mapMode === 'full' ? mapData : null, mini: open.mapMode === 'mini' ? mapData : null,
    message: msg?.text, sub: msg?.sub, ticket: mode === 'ticket' ? ticket : null,
  });
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

// ---------- input ----------
addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.repeat) return;
  if (mode === 'title' && (e.code === 'ArrowLeft' || e.code === 'KeyA')) selectCar(carIndex - 1);
  if (mode === 'title' && (e.code === 'ArrowRight' || e.code === 'KeyD')) selectCar(carIndex + 1);
  if (mode === 'title' && (e.code === 'ArrowUp' || e.code === 'KeyW')) selectRoute(routeIndex - 1);
  if (mode === 'title' && (e.code === 'ArrowDown' || e.code === 'KeyS')) selectRoute(routeIndex + 1);
  switch (e.code) {
    case 'Enter':
      e.preventDefault();
      if (mode === 'title') newGame();
      else if (mode === 'open') { if (open.enter() === 'menu') showTitle(); }
      else if (mode === 'gameover') showTitle();
      else if (mode === 'fuel') pump.pay();
      else if (mode === 'play' && atPump) beginPump(atPump.S, atPump.k, 'play');
      else if (mode === 'stageclear') {
        if (game.fuel < CAR.tank * 0.97) beginPump(track.stations[1], 0, 'next'); // fill up at the checkpoint
        else startStage(game.stage + 1);
      }
      else if (mode === 'ticket') { ticket = null; police.state = 'done'; mode = 'play'; say('DRIVE SAFELY', 'TICKET SIGNED', 2); }
      break;
    case 'KeyE': case 'ShiftLeft': case 'ShiftRight':
      if (mode === 'open') open.shift(1);
      else if (!game.auto && player.gear < CAR.gearTop.length) { player.gear++; shiftCut = 0.15; }
      break;
    case 'KeyQ': case 'ControlLeft': case 'ControlRight':
      if (mode === 'open') open.shift(-1);
      else if (!game.auto && player.gear > 1) { player.gear--; shiftCut = 0.15; }
      break;
    case 'KeyT':
      game.auto = !game.auto;
      if (mode !== 'title') say(game.auto ? 'AUTOMATIC' : 'MANUAL', game.auto ? '' : 'E = SHIFT UP   Q = SHIFT DOWN', 1.5);
      break;
    case 'Escape':
      if (mode !== 'title') showTitle();
      break;
    case 'KeyP':
      if (mode === 'paused') mode = prevMode;
      else if (mode !== 'title' && mode !== 'loading') { prevMode = mode; mode = 'paused'; }
      break;
    case 'KeyG':
      RS = RS === 2 ? 1 : 2;
      applyScale();
      try { localStorage.setItem('canyonrun.retro', RS === 1 ? '1' : '0'); } catch { /* ignore */ }
      if (mode !== 'title') say(RS === 1 ? 'RETRO MODE' : 'HD MODE', '', 1.2);
      break;
    case 'KeyM':
      sound.setMuted(!sound.muted);
      break;
    case 'KeyR': {
      const w = weather.cycle();
      showWeather();
      if (mode !== 'title') say(WEATHER_LABEL[w], w === 'storms' ? 'WATCH FOR DARK CLOUDS ON THE HORIZON' : '', 1.6);
      break;
    }
    case 'KeyV':
      if (mode !== 'title') {
        const w = dash.glass.cycle();
        say(`WIPERS: ${WIPER_LABEL[w]}`, w === 'auto' ? 'RAIN SENSOR CHOOSES THE SPEED' : '', 1.4);
      }
      break;
    case 'KeyN':
      if (mode !== 'title') open.toggleMap(); // mini map -> big map -> off
      break;
  }
});
addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
document.getElementById('start').addEventListener('click', () => { if (mode === 'title') newGame(); });
for (const [id, d] of [['prev', -1], ['next', 1]]) {
  document.getElementById(id).addEventListener('click', (e) => {
    e.currentTarget.blur(); // keep Enter from re-triggering the button
    if (mode === 'title') selectCar(carIndex + d);
  });
}
for (const [id, d] of [['routePrev', -1], ['routeNext', 1]]) {
  document.getElementById(id).addEventListener('click', (e) => {
    e.currentTarget.blur();
    if (mode === 'title') selectRoute(routeIndex + d);
  });
}

selectCar(carIndex);
selectRoute(routeIndex);
showWeather();
spin = 0;

showTitle();
requestAnimationFrame(frame);
