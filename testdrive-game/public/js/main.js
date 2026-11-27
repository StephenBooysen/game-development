import * as THREE from 'three';
import { Track } from './track.js';
import { CARS, MPH, stepSpeed, rpmFor, autoShift } from './physics.js';
import { World, makeSedan, makeCoupe, placeOnTrack } from './world.js';
import { Dashboard, W, H, MIRROR, fmtTime } from './dashboard.js';
import { Sound } from './audio.js';

const CAR = CARS[0];
const LIVES = 5;
const TRIGGER_MPH = 62;       // radar trap trips above this (posted limit 55)
const STAGE_LENGTH = 7000;    // metres to the gas station

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: false });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
const SKY = '#3cb6f0';
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 350, 1400);
scene.add(new THREE.HemisphereLight('#dff4ff', '#7a5a3a', 1.6));
const sun = new THREE.DirectionalLight('#fff4dc', 2.2);
sun.position.set(0.5, 1, 0.3);
scene.add(sun);

const cam = new THREE.PerspectiveCamera(50, W / H, 0.1, 5000);
const mirrorCam = new THREE.PerspectiveCamera(16, MIRROR.w / MIRROR.h, 0.5, 2000);
mirrorCam.projectionMatrix.elements[0] *= -1; // mirror image
mirrorCam.projectionMatrixInverse.copy(mirrorCam.projectionMatrix).invert();

const world = new World(scene);
const dash = new Dashboard(document.getElementById('hud'));
const sound = new Sound();
const titleEl = document.getElementById('title');

const showcase = makeCoupe(CAR.color);
scene.add(showcase);

const TRAFFIC_COLORS = ['#e8e8e8', '#2a5bd7', '#d8c020', '#2e8b57', '#7a2a2a', '#555555', '#c87533', '#6a4fa0', '#a0a0a0', '#1e3a5f', '#b03030', '#e0d0b0'];
const traffic = TRAFFIC_COLORS.concat(TRAFFIC_COLORS.slice(0, 2)).map((col) => {
  const mesh = makeSedan(col);
  scene.add(mesh);
  return { mesh, s: 0, x: 0, dir: 1, mph: 0, base: 0, active: false };
});
const police = { mesh: makeSedan('#f4f4f4', true), state: 'idle', s: 0, x: 0, mph: 0, clocked: 0 };
scene.add(police.mesh);

// ---------- game state ----------
let track, mode = 'title', prevMode = 'play', time = 0;
const player = { s: 20, x: 1.8, h: 0, mph: 0, gear: 1, steer: 0, rpm: CAR.idle };
const game = { stage: 1, lives: LIVES, tickets: 0, fines: 0, stageTime: 0, totalTime: 0, auto: false, nextTrap: 0 };
let msg = null, crashTimer = 0, crashKind = '', ticket = null, shiftCut = 0, beepTimer = 0, squeal = 0;

const keys = {};
const KEYMAP = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};

function say(text, sub = '', secs = 2.5) { msg = { text, sub, until: time + secs }; }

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

function newGame() {
  Object.assign(game, { lives: LIVES, tickets: 0, fines: 0, totalTime: 0 });
  titleEl.classList.add('hidden');
  sound.init();
  startStage(1);
}

function showTitle() {
  mode = 'title';
  titleEl.classList.remove('hidden');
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
        if (player.mph > TRIGGER_MPH && mode === 'play') {
          p.state = 'chase';
          p.clocked = Math.round(player.mph);
          say('RADAR TRAP!', `CLOCKED AT ${p.clocked} MPH - POLICE IN PURSUIT`, 3);
        } else p.state = 'passed';
      }
      break;
    case 'passed':
    case 'done':
      if (gap > 400) retirePolice();
      break;
    case 'chase': {
      const target = Math.min(170, Math.max(player.mph + 30, 90));
      p.mph += Math.max(-30 * dt, Math.min(22 * dt, target - p.mph));
      const tx = gap < 60 ? Math.max(-3, Math.min(4.2, player.x)) : laneFree(p.s, 1.8) ? 1.8 : -1.8;
      p.x += Math.max(-5 * dt, Math.min(5 * dt, tx - p.x));
      p.s += p.mph * MPH * dt;
      if (mode === 'play' && gap < 6.5 && gap > -3 && Math.abs(player.x - p.x) < 2.6) {
        p.state = 'pullover';
        mode = 'pullover';
        say('PULL OVER!', 'THE POLICE HAVE CAUGHT YOU', 3);
      } else if (gap > 1100 || mode === 'stageclear') {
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
        const fine = 50 + (p.clocked - 55) * 5;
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
    say('GAME OVER', 'PRESS ENTER', 9999);
    return;
  }
  Object.assign(player, { x: 1.8, h: 0, mph: 0, gear: 1, steer: 0 });
  for (const c of traffic) if (c.active && Math.abs(c.s - player.s) < 120) spawnCar(c, 500 + Math.random() * 600);
  dash.clearCrack();
  mode = 'play';
}

function updatePlayer(dt) {
  const p = player;
  const driving = mode === 'play';
  const throttle = driving && keys.gas ? 1 : 0;
  let brake = driving && keys.brake ? 1 : 0;
  if (mode === 'stageclear') brake = 0.6;
  const steerTarget = driving ? (keys.right ? 1 : 0) - (keys.left ? 1 : 0) : 0;

  if (game.auto) {
    const g = autoShift(CAR, p.mph, p.gear);
    if (g !== p.gear && shiftCut <= 0) { p.gear = g; shiftCut = 0.25; }
  }
  shiftCut -= dt;

  const offroad = Math.abs(p.x) > 3.9;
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
  p.rpm += (Math.max(rpm, launch, throttle ? 1200 : 0) - p.rpm) * Math.min(1, dt * 12);

  p.steer += (steerTarget - p.steer) * Math.min(1, dt * (steerTarget ? 5 : 8));
  const v = p.mph * MPH;
  const P = track.sample(p.s);
  if (mode === 'play' || mode === 'stageclear') {
    // Heading relative to the road: steering turns the car, road curvature pulls it outward.
    const maxCurv = Math.min(0.12, CAR.grip / Math.max(v * v, 1));
    p.h += (p.steer * maxCurv * v - P.curv * v) * dt;
    p.h -= p.h * 1.6 * Math.min(1, v / 10) * dt;
    p.h = Math.max(-0.5, Math.min(0.5, p.h));
    p.x += v * Math.sin(p.h) * dt;
    squeal = Math.min(1, Math.max(0, (Math.abs(P.curv) * v * v / CAR.grip - 0.8) * 3)) * (v > 15 ? 1 : 0);
  } else {
    squeal = 0;
    p.h *= Math.max(0, 1 - dt * 4);
    if (mode === 'pullover') p.x += Math.max(-2.5 * dt, Math.min(2.5 * dt, 4.0 - p.x));
  }
  p.s += v * Math.cos(p.h) * dt;

  if (mode !== 'play') return;
  if (p.x > 4.6) return crash('wall', 'CRASHED INTO THE ROCKS!');
  if (p.x < -5.6) return crash('edge', 'OVER THE EDGE!');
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
    say(`STAGE ${game.stage} COMPLETE`, `TIME ${fmtTime(game.stageTime)} - PRESS ENTER`, 9999);
  }
}

// ---------- camera ----------
const camDir = new THREE.Vector3();
function updateCamera() {
  const p = player;
  const P = track.sample(p.s);
  const yaw = P.theta + p.h;
  let y = P.y + 1.12, pitch = Math.atan(P.grade) - 0.03;
  let shake = 0;
  if (mode === 'crash') {
    const t = 2.6 - crashTimer;
    if (crashKind === 'edge') { y -= Math.min(40, t * t * 6); pitch -= Math.min(0.9, t * 0.6); }
    else shake = Math.max(0, 0.5 - t) * 0.6;
  } else if (mode === 'play') shake = Math.min(p.mph / 150, 1) * 0.015 + (Math.abs(p.x) > 3.9 ? 0.04 : 0);
  cam.position.set(
    P.x + Math.cos(P.theta) * p.x + (Math.random() - 0.5) * shake,
    y + (Math.random() - 0.5) * shake,
    P.z + Math.sin(P.theta) * p.x,
  );
  camDir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  cam.lookAt(cam.position.clone().add(camDir));
  cam.rotateZ(-p.steer * 0.015);
  mirrorCam.position.copy(cam.position).y += 0.12;
  mirrorCam.lookAt(mirrorCam.position.clone().sub(camDir.setY(0)));
  world.follow(cam.position);
}

function updateTitle() {
  const P = track.sample(40);
  placeOnTrack(showcase, track, 40, 1.8, false);
  const a = time * 0.35;
  cam.position.set(showcase.position.x + Math.cos(a) * 7.5, P.y + 1.9, showcase.position.z + Math.sin(a) * 7.5);
  cam.lookAt(showcase.position.x, P.y + 0.7, showcase.position.z);
  world.follow(cam.position);
}

// ---------- main loop ----------
function update(dt) {
  time += dt;
  if (msg && time > msg.until) msg = null;
  showcase.visible = mode === 'title';
  if (mode === 'title') { updateTitle(); return; }
  if (mode === 'paused') return;

  if (['play', 'pullover', 'ticket', 'crash'].includes(mode)) game.stageTime += dt;
  updatePlayer(dt);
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

  const load = mode === 'play' && keys.gas ? 1 : 0;
  sound.update(mode === 'crash' || mode === 'gameover' ? CAR.idle * 0.9 : player.rpm, load,
    ['chase', 'pullover'].includes(police.state), squeal, time);
}

function render() {
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
  renderer.render(scene, cam);
  if (mode !== 'title') {
    const vy = H - MIRROR.y - MIRROR.h; // WebGL viewport origin is bottom-left
    renderer.setScissorTest(true);
    renderer.setScissor(MIRROR.x, vy, MIRROR.w, MIRROR.h);
    renderer.setViewport(MIRROR.x, vy, MIRROR.w, MIRROR.h);
    renderer.render(scene, mirrorCam);
    renderer.setScissorTest(false);
  }
  const progress = track ? Math.min(1, player.s / track.length) : 0;
  dash.draw({
    mode, time, steer: player.steer, rpm: player.rpm, mph: player.mph, gear: player.gear, auto: game.auto,
    radar: game.radar || 0, radarFlash: police.state === 'chase' || police.state === 'pullover',
    oilTemp: Math.min(1, 0.35 + player.rpm / 14000), fuel: 1 - progress * 0.7,
    lives: game.lives, tickets: game.tickets, fines: game.fines, stage: game.stage,
    distLeft: track ? track.length - player.s : 0, stageTime: game.stageTime,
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
  switch (e.code) {
    case 'Enter':
      if (mode === 'title' || mode === 'gameover') newGame();
      else if (mode === 'stageclear') startStage(game.stage + 1);
      else if (mode === 'ticket') { ticket = null; police.state = 'done'; mode = 'play'; say('DRIVE SAFELY', 'TICKET SIGNED', 2); }
      break;
    case 'KeyE': case 'ShiftLeft': case 'ShiftRight':
      if (!game.auto && player.gear < CAR.gearTop.length) { player.gear++; shiftCut = 0.15; }
      break;
    case 'KeyQ': case 'ControlLeft': case 'ControlRight':
      if (!game.auto && player.gear > 1) { player.gear--; shiftCut = 0.15; }
      break;
    case 'KeyT':
      game.auto = !game.auto;
      if (mode !== 'title') say(game.auto ? 'AUTOMATIC' : 'MANUAL', game.auto ? '' : 'E = SHIFT UP   Q = SHIFT DOWN', 1.5);
      break;
    case 'KeyP': case 'Escape':
      if (mode === 'paused') mode = prevMode;
      else if (mode !== 'title') { prevMode = mode; mode = 'paused'; }
      break;
    case 'KeyM':
      sound.setMuted(!sound.muted);
      break;
  }
});
addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
document.getElementById('start').addEventListener('click', () => { if (mode === 'title') newGame(); });

showTitle();
requestAnimationFrame(frame);
