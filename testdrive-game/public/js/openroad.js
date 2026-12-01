// OPEN ROAD mode: free driving across a procedurally generated road network of highways, farm
// roads and mountain passes. Owns the player car, traffic (which follows the roads and obeys the
// stop signs), police (speed traps and stop-sign watchers), navigation and the camera.
import * as THREE from 'three';
import { RoadNetwork, laneX, wrapAngle, smooth, stationLocal, stationWorld, onStation, nearestGas, GAS, CELL } from './roads.js';
import { OpenWorld, flattenVehicle } from './openworld.js';
import { MPH, KMH_PER_MPH, POLICE_MAX_MPH, POLICE_CONTACT, POLICE_LOST, POLICE_BUMPS, stepSpeed, rpmFor, autoShift, wheelspin, offroadGrip, climbLimit, policeOffroadMph } from './physics.js';
import { makeVehicle, makeSedan } from './world.js';
import { mulberry32 } from './track.js';
import { fmtTime } from './dashboard.js';
import { Pump, useFuel, roadside, LOW } from './fuel.js';

const KINDS = ['sedan', 'sedan', 'pickup', 'truck', 'sedan', 'van', 'sedan', 'pickup', 'truck', 'sedan', 'van', 'sedan', 'pickup', 'sedan', 'truck', 'sedan'];
const COLORS = ['#e8e8e8', '#2a5bd7', '#d8c020', '#2e8b57', '#7a2a2a', '#555555', '#c87533', '#6a4fa0', '#a0a0a0', '#1e3a5f', '#b03030', '#e0d0b0'];
const SIZE = { sedan: [0.92, 2.3], pickup: [0.95, 2.55], van: [0.97, 2.45], truck: [1.25, 5.6] }; // half width, half length
const PLAYER = [0.92, 2.25];
const TRAFFIC_R = 1150;
const TRAIL_STEP = 1.5;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const bboxDist = (e, x, z) => Math.hypot(Math.max(e.minX - x, 0, x - e.maxX), Math.max(e.minZ - z, 0, z - e.maxZ));

// Separating-axis test for two cars seen from above (yaw 0 faces -Z).
function obbHit(ax, az, ayaw, [ahw, ahl], bx, bz, byaw, [bhw, bhl]) {
  const dx = bx - ax, dz = bz - az;
  if (dx * dx + dz * dz > (ahl + bhl + 1) ** 2) return false;
  const ar = [Math.cos(ayaw), Math.sin(ayaw)], af = [Math.sin(ayaw), -Math.cos(ayaw)];
  const br = [Math.cos(byaw), Math.sin(byaw)], bf = [Math.sin(byaw), -Math.cos(byaw)];
  for (const [ux, uz] of [ar, af, br, bf]) {
    const ra = ahw * Math.abs(ux * ar[0] + uz * ar[1]) + ahl * Math.abs(ux * af[0] + uz * af[1]);
    const rb = bhw * Math.abs(ux * br[0] + uz * br[1]) + bhl * Math.abs(ux * bf[0] + uz * bf[1]);
    if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
  }
  return true;
}

export class OpenRoad {
  // ctx: { scene, cam, mirrorCam, world, sound, dash, say, game, followSun, getCar, getGrip, isAuto, placeBody }
  constructor(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    this.group.visible = false;
    ctx.scene.add(this.group);
    this.cars = KINDS.map((kind, i) => {
      const mesh = flattenVehicle(makeVehicle(kind, COLORS[(i * 5) % COLORS.length]));
      mesh.rotation.order = 'YXZ';
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, kind, size: SIZE[kind], active: false, x: 0, y: 0, z: 0, yaw: 0, mph: 0 };
    });
    const cop = () => {
      const mesh = makeSedan('#f4f4f4', true);
      mesh.rotation.order = 'YXZ';
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    };
    this.cops = [0, 1, 2].map(() => ({ mesh: cop(), spot: null }));
    this.chaserMesh = cop();
    this.p = { x: 0, y: 0, z: 0, yaw: 0, mph: 0, gear: 1, steer: 0, rpm: 900, pitch: 0, roll: 0, grade: 0, rev: 0, revHold: 0 };
    this.mode = 'idle';
    this.loadId = 0;
    this.net = null;
    this.view = null;
    this.mapMode = 'mini'; // N cycles: mini map -> big map -> off
    try { this.mapMode = localStorage.getItem('canyonrun.map') || 'mini'; } catch { /* storage unavailable */ }
    this._P = {}; this._L = {}; this._a = {}; this._b = {}; this.q = {}; this.hi = {};
    this.camDir = new THREE.Vector3();
  }

  // ---------------------------------------------------------------- lifecycle
  // Builds a new world. The work is split into steps with a frame in between, calling onProgress(label, 0..1)
  // so a loading screen can show how far along it is. Resolves false if stop() cancelled it part way.
  async start(region, onProgress = () => {}) {
    const { game, world } = this.ctx;
    const id = ++this.loadId;
    const breathe = async (label, p) => {
      onProgress(label, p);
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); // let the page repaint
      return id === this.loadId;
    };
    this.mode = 'loading';
    if (!(await breathe('SURVEYING THE LAND', 0))) return false;
    this.region = region;
    const seed = (Math.random() * 2147483647) | 0;
    this.rnd = mulberry32(seed ^ 0x5bd1e995);
    this.net = new RoadNetwork(seed);
    this.view?.dispose();
    this.view = new OpenWorld(this.ctx.scene, this.net, world.tex);
    const node = this.net.findStart(region);
    const links = this.net.links(node);
    const hw = links.filter((l) => l.edge.type === 'highway');
    const link = region !== 'mountain' && hw.length ? hw[Math.floor(this.rnd() * hw.length)] : links[Math.floor(this.rnd() * links.length)];
    this.respawnOn(link.edge, link.atA ? node.padR + 40 : link.edge.L - node.padR - 40, link.atA ? 1 : -1);
    Object.assign(this.p, { mph: 0, gear: 1, steer: 0, rpm: this.ctx.getCar().idle, pitch: 0, roll: 0, rev: 0 });
    this.time = 0;
    this.stageTime = 0;
    this.trail = [];
    this.chaser = null;
    this.chaserMesh.visible = false;
    this.cooldown = new Map();
    this.cops.forEach((c) => { c.spot = null; c.mesh.visible = false; });
    this.ticket = null;
    this.appr = null;
    this.limit = 90;
    this.squeal = 0; this.scrape = 0; this.shiftCut = 0; this.beepTimer = 0; this.radar = 0; this.jolt = 0; this.rough = 1; this.bogAt = -99;
    this.nextSpots = 0; this.nextSpawnList = 0; this.nextEvict = 5; this.mapAt = -9; this.mtn = node.m;
    this.dest = null;
    this.pump = null; this.pumpSnap = null; this.atPump = null; this.nofuel = 0; this.gas = null; this.nextGas = 0;
    let last = performance.now();
    for (const st of this.view.primeSteps(this.p.x, this.p.z, region === 'mountain')) {
      if (st.wait || performance.now() - last > 30) {
        if (!(await breathe(st.label, st.p))) return false;
        last = performance.now();
      }
    }
    if (!(await breathe('SENDING OUT THE TRAFFIC', 0.99))) return false;
    world.setMode('open', node.m);
    this.newDestination();
    this.refreshSpawnList();
    for (const c of this.cars) this.spawnCar(c, 60, 900);
    this.group.visible = true;
    this.mode = 'play';
    game.stage = 1;
    this.ctx.say(`DRIVE TO ${this.dest.name}`, `${(this.destDist() / 1000).toFixed(1)} KM ${this.compass(this.destBearing())}  -  FOLLOW THE GREEN BEACON`, 4);
    onProgress('READY', 1);
    return true;
  }

  stop() {
    this.loadId++; // cancels a start() in progress
    this.mode = 'idle';
    this.group.visible = false;
    this.pump = null;
    this.ctx.sound.pump(0);
    this.view?.dispose();
    this.view = null;
    this.net = null;
  }

  newDestination() {
    const p = this.p;
    const node = this.net.pickDestination(p.x, p.z, this.rnd, this.region, this.dest?.node);
    this.dest = { node, name: node.name, x: node.x, z: node.z };
    this.destStart = this.destDist();
    this.stageTime = 0;
    this.view.setDestination(node);
  }

  destDist() { return Math.hypot(this.dest.x - this.p.x, this.dest.z - this.p.z); }
  destBearing() { return Math.atan2(this.dest.x - this.p.x, -(this.dest.z - this.p.z)); }
  compass(a) { return COMPASS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8]; }

  // Put the player in the outer lane of an edge, facing along `dir`.
  respawnOn(e, s, dir) {
    this.lanePos(e, s, dir, e.T.lanes - 1, this._a);
    Object.assign(this.p, { x: this._a.x, z: this._a.z, y: this._a.y, yaw: this._a.yaw });
  }

  lanePos(e, s, dir, lane, out) {
    const P = e.sample(s, this._P);
    const lat = dir * laneX(lane);
    out.x = P.x + Math.cos(P.theta) * lat;
    out.z = P.z + Math.sin(P.theta) * lat;
    out.y = P.y + 0.05;
    out.yaw = P.theta + (dir < 0 ? Math.PI : 0);
    out.grade = P.grade * dir;
    return out;
  }

  // ---------------------------------------------------------------- input from main
  enter() {
    const { say, game } = this.ctx, CAR = this.ctx.getCar();
    if (this.mode === 'fuel') this.pump.pay();
    else if (this.mode === 'stageclear') {
      // you've arrived at a gas station: fill up before the next drive (unless the tank is full)
      const v = this.view.stations.get(this.dest.node.key);
      if (v && game.fuel < CAR.tank * 0.97) this.beginPump(v, null, true);
      else this.nextDrive();
    } else if (this.mode === 'play' && this.atPump) this.beginPump(this.atPump.v, this.atPump.k, false);
    else if (this.mode === 'ticket') {
      this.ticket = null;
      if (this.chaser) this.chaser.state = 'done';
      this.mode = 'play';
      say('DRIVE SAFELY', 'TICKET SIGNED', 2);
    } else if (this.mode === 'gameover') return 'menu';
    return null;
  }

  shift(d) {
    const p = this.p, CAR = this.ctx.getCar();
    if (this.ctx.isAuto()) return;
    if (d > 0 && p.gear < CAR.gearTop.length) { p.gear++; this.shiftCut = 0.15; }
    if (d < 0 && p.gear > 1) { p.gear--; this.shiftCut = 0.15; }
  }

  toggleMap() {
    this.mapMode = { mini: 'full', full: 'off', off: 'mini' }[this.mapMode] || 'mini';
    try { localStorage.setItem('canyonrun.map', this.mapMode); } catch { /* ignore */ }
  }

  nextDrive() {
    const { say, game } = this.ctx;
    game.stage++;
    this.newDestination();
    this.mode = 'play';
    say(`DRIVE TO ${this.dest.name}`, `${(this.destDist() / 1000).toFixed(1)} KM ${this.compass(this.destBearing())}`, 3.5);
  }

  // ---------------------------------------------------------------- filling up
  // Step out at pump bay k of station v (or the bay nearest the car). The car is moved onto the bay
  // while the screen is faded out; `toJunction` parks it facing the way out.
  beginPump(v, k, toJunction) {
    const p = this.p, st = v.st, CAR = this.ctx.getCar();
    const L = stationLocal(st, p.x, p.z, this._L);
    if (k == null) { k = 0; GAS.spots.forEach((sx, i) => { if (Math.abs(L.lx - sx) < Math.abs(L.lx - GAS.spots[k])) k = i; }); }
    const pos = stationWorld(st, GAS.spots[k], GAS.spotZ, {});
    const along = Math.cos(p.yaw - st.th) >= 0;
    this.pumpSnap = { x: pos.x, z: pos.z, yaw: toJunction || along ? st.th : st.th + Math.PI };
    this.pumpAt = { st, k };
    this.afterPump = this.mode === 'stageclear' ? 'next' : 'play';
    Object.assign(p, { mph: 0, rev: 0, revHold: 0, steer: 0 });
    this.pump = new Pump({ car: CAR, game: this.ctx.game, sound: this.ctx.sound, name: `${st.node.name} GAS`, priceAdj: st.price });
    this.mode = 'fuel';
    this.atPump = null;
  }

  updatePump(dt, keys) {
    const p = this.p, pump = this.pump;
    pump.update(dt, !!keys.pump);
    if (this.pumpSnap && pump.outside) {
      Object.assign(p, this.pumpSnap, { gear: 1, pitch: 0, roll: 0 });
      p.y = this.net.height(p.x, p.z);
      this.trail = [];
      this.pumpSnap = null;
    }
    p.rpm = pump.engineOn ? this.ctx.getCar().idle : 0;
    if (!pump.done) return;
    this.pump = null;
    if (this.afterPump === 'next') this.nextDrive();
    else this.mode = 'play';
  }

  // ---------------------------------------------------------------- main update
  update(dt, keys) {
    const { game, sound } = this.ctx, p = this.p, CAR = this.ctx.getCar();
    this.time += dt;
    this.view.update(p.x, p.z, this.time);
    if (['play', 'pullover', 'ticket', 'crash', 'fuel', 'nofuel'].includes(this.mode)) this.stageTime += dt;
    const x0 = p.x, z0 = p.z;
    if (this.mode === 'fuel') this.updatePump(dt, keys);
    else this.updatePlayer(dt, keys);
    if (this.mode === 'nofuel' && (this.nofuel -= dt) <= 0) {
      const { litres, fee } = roadside(game, CAR);
      this.stageTime += 60;
      sound.starter();
      this.mode = 'play';
      this.ctx.say('ROADSIDE ASSISTANCE', `${litres} L DELIVERED FOR $${fee} - NOW FIND A GAS STATION`, 4);
    }
    if (this.time >= this.nextGas) { this.nextGas = this.time + 1; this.gas = nearestGas(this.net, p.x, p.z, 4); }
    game.odo += Math.hypot(p.x - x0, p.z - z0) / 1000;
    if (this.time >= this.nextSpawnList) this.refreshSpawnList();
    for (const c of this.cars) if (c.active) this.updateCar(c, dt);
    if (this.time >= this.nextSpots) { this.nextSpots = this.time + 0.5; this.refreshSpots(); }
    this.updatePolice(dt);
    if (this.mode === 'crash' && (this.crashTimer -= dt) <= 0) this.afterCrash();
    if (this.mode === 'ticket' && !this.ticket) this.mode = 'play';
    this.updateCamera();

    // distant blue range follows how mountainous it is here
    this.mtn += (this.hi.m - this.mtn) * Math.min(1, dt * 0.5);
    this.ctx.world.setMode('open', this.mtn);
    if (this.mapMode !== 'off') this.net.prefetch(p.x, p.z, this.mapMode === 'full' ? 4500 : 2600, this.mapMode === 'full' ? 2 : 1);
    if (this.time >= this.nextEvict) { this.nextEvict = this.time + 5; this.net.evict(p.x, p.z, 5200); }

    // radar detector: parked cruisers ahead, full and flashing in a chase
    let radar = 0;
    for (const cop of this.cops) if (cop.spot) radar = Math.max(radar, Math.ceil((1 - Math.min(700, dist(cop.spot, p)) / 700) * 8));
    const chasing = this.chaser && (this.chaser.state === 'chase' || this.chaser.state === 'pullover' || this.chaser.state === 'join');
    if (chasing) radar = 8;
    if (radar && this.mode === 'play' && (this.beepTimer -= dt) <= 0) { sound.beep(1500 + radar * 60); this.beepTimer = 1.1 - radar * 0.12; }
    this.radar = radar;
    this.scrape = Math.max(0, this.scrape - dt);
    this.jolt = Math.max(0, this.jolt - dt * 1.5);
    const engine = game.fuel > 0 && this.mode !== 'nofuel';
    const load = this.mode === 'play' && keys.gas && engine ? 1 : 0;
    const rpm = !engine ? 0 : this.mode === 'crash' || this.mode === 'gameover' ? CAR.idle * 0.9 : p.rpm;
    sound.update(rpm, load, !!chasing, Math.max(this.squeal, this.scrape > 0 ? 0.9 : 0), this.time);
    this.placeBody();
  }

  // The car body: always shown for the open-wheeler (its nose and wheels are in view), and for
  // every car when you're standing outside it at the pump.
  placeBody() {
    const p = this.p, CAR = this.ctx.getCar(), outside = this.pump?.outside;
    if (!CAR.open && !outside) { this.ctx.placeBody(null); return; }
    this.ctx.placeBody({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, roll: p.roll, steer: p.steer, speed: p.mph * MPH - p.rev, helmet: false });
  }

  // ---------------------------------------------------------------- player
  updatePlayer(dt, keys) {
    const p = this.p, CAR = this.ctx.getCar(), net = this.net, game = this.ctx.game;
    const driving = this.mode === 'play';
    const engine = game.fuel > 0;
    const throttle = driving && keys.gas && engine ? 1 : 0;
    const x0 = p.x, z0 = p.z;
    let brake = driving && keys.brake ? 1 : 0;
    if (this.mode === 'stageclear') brake = 0.6;
    const steerTarget = driving ? (keys.right ? 1 : 0) - (keys.left ? 1 : 0) : 0;

    // the road under the car
    const q = net.nearestRoad(p.x, p.z, 60, this.q) ? this.q : null;
    let onRoad = false, onPad = null;
    if (q) {
      const e = q.edge, n = q.s < e.L / 2 ? e.a : e.b;
      if (Math.hypot(p.x - n.x, p.z - n.z) < n.padR + 1) onPad = n;
      onRoad = q.d < e.T.half + 0.4 || !!onPad;
      if (!onPad && onRoad) this.limit = e.T.limit;
    }
    // gas station forecourts and driveways are paved
    const sv = this.view.stationNear(p.x, p.z, 4);
    const paved = !!sv && onStation(sv.st, p.x, p.z, 0.5);
    if (paved) onRoad = true;
    const offroad = !onRoad && (!q || q.d > q.edge.T.half + 1);
    this.offroad = offroad;

    // reverse: hold the brake at a standstill
    if (driving && p.mph < 0.05 && keys.brake && !keys.gas) p.revHold += dt; else p.revHold = 0;
    if (p.revHold > 0.4) p.rev = Math.min(5, p.rev + 4 * dt);
    else p.rev = Math.max(0, p.rev - 10 * dt);

    if (this.ctx.isAuto()) {
      const g = autoShift(CAR, p.mph, p.gear);
      if (g !== p.gear && this.shiftCut <= 0) { p.gear = g; this.shiftCut = 0.25; }
    }
    this.shiftCut -= dt;

    if (this.mode === 'pullover') p.mph = Math.max(0, p.mph - 14 * dt);
    else if (driving || this.mode === 'stageclear') {
      p.mph = stepSpeed(CAR, p.mph, p.gear, this.shiftCut > 0 ? 0 : throttle, p.rev > 0 ? 0 : brake, dt, offroad ? this.rough : 0);
      if (!(brake && p.mph < 2)) p.mph = Math.max(0, p.mph - 13 * p.grade * dt); // gravity on hills (the brakes hold you)
    }
    if (this.mode === 'pullover' || this.mode === 'ticket') while (p.gear > 1 && rpmFor(CAR, p.mph, p.gear) < 2000) p.gear--;
    const rpm = rpmFor(CAR, p.mph, p.gear);
    const launch = p.mph < 15 && p.gear === 1 && throttle ? 2600 + Math.random() * 300 : 0;
    const spinning = driving && !offroad && wheelspin(CAR, p.mph, p.gear, throttle);
    // a road car on rough ground: the wheels dig in and spin, and it barely moves
    const bogged = driving && offroad && throttle && (1 - (CAR.offroad ?? 0)) * this.rough > 1.3 && p.mph < 30;
    if (bogged && p.mph < 10 && this.time - this.bogAt > 20) {
      this.bogAt = this.time;
      this.ctx.say('BOGGED DOWN!', `THE ${CAR.name} IS NOT BUILT FOR ROUGH GROUND - GET BACK ON THE ROAD`, 3);
    }
    const flare = spinning || bogged ? Math.min(CAR.limiter, rpm + (bogged ? 1600 : 900) + Math.random() * 250) : 0;
    p.rpm += (Math.max(rpm, launch, flare, throttle ? 1200 : 0) - p.rpm) * Math.min(1, dt * 12);
    if (!engine) p.rpm = p.mph > 4 ? rpm : 0; // a dead engine only turns while the wheels drive it
    else if (['play', 'pullover', 'ticket', 'stageclear'].includes(this.mode)) this.fuelWarning(useFuel(game, CAR, p.rpm, throttle, dt));

    p.steer += (steerTarget - p.steer) * Math.min(1, dt * (steerTarget ? 5 : 8));
    const v = p.mph * MPH - p.rev;
    if (driving || this.mode === 'stageclear') {
      const grip = CAR.grip * (this.ctx.getGrip?.() ?? 1); // less in the wet
      const maxCurv = Math.min(0.12, (grip * (offroad ? offroadGrip(CAR) : 1)) / Math.max(v * v, 1));
      const yawRate = p.steer * maxCurv * v;
      p.yaw += yawRate * dt;
      if (spinning) p.yaw += p.steer * 0.35 * dt; // power oversteer
      // gentle lane keeping along the road (off at junctions so you can turn)
      if (q && onRoad && !onPad && !paved && v > 2) {
        let rel = wrapAngle(p.yaw - q.theta);
        if (Math.abs(rel) > Math.PI / 2) rel = wrapAngle(rel - Math.PI);
        const w = 1 - smooth(0.2, 0.5, Math.abs(rel));
        p.yaw -= rel * CAR.assist * 0.8 * w * Math.min(1, v / 10) * dt;
      }
      this.squeal = offroad ? 0 : Math.min(1, Math.max(0, (Math.abs(yawRate * v) / grip - 0.8) * 3)) * (v > 15 ? 1 : 0);
      if (spinning) this.squeal = Math.max(this.squeal, 0.8);
    } else {
      this.squeal = 0;
      if (this.mode === 'pullover' && q) {
        // ease onto the shoulder and line up with the road
        const along = Math.cos(p.yaw - q.theta) >= 0 ? 1 : -1;
        const mv = Math.max(-2.5 * dt, Math.min(2.5 * dt, along * (q.edge.T.edgeLine + 1.1) - q.lat));
        p.x += Math.cos(q.theta) * mv;
        p.z += Math.sin(q.theta) * mv;
        p.yaw += wrapAngle(q.theta + (along < 0 ? Math.PI : 0) - p.yaw) * Math.min(1, dt * 3);
      }
    }
    const sx = Math.sin(p.yaw), cz = Math.cos(p.yaw);
    p.x += v * sx * dt;
    p.z -= v * cz * dt;

    // follow the ground
    p.y = net.heightInfo(p.x, p.z, this.hi).h;
    const hf = net.height(p.x + sx * 2, p.z - cz * 2), hb = net.height(p.x - sx * 2, p.z + cz * 2);
    const hr = net.height(p.x + cz * 1.2, p.z + sx * 1.2), hl = net.height(p.x - cz * 1.2, p.z - sx * 1.2);
    p.grade = (hf - hb) / 4;
    p.pitch += (Math.atan(p.grade) - p.pitch) * Math.min(1, dt * 8);
    p.roll += (Math.atan((hr - hl) / 2.4) * 0.6 - p.roll) * Math.min(1, dt * 8);
    // how rough the going is off the road: rocky mountain ground and steep slopes are worse than a field
    this.rough = 1 + 0.6 * (this.hi.m || 0) + 4 * Math.max(0, Math.hypot(p.grade, (hr - hl) / 2.4) - 0.1);
    if (offroad && Math.abs(v) > 3) { // bumpy ground: long-travel springs soak most of it up
      const k = ((CAR.offroad ?? 0) > 0.5 ? 0.5 : 1.5) * Math.min(2, this.rough);
      p.roll += (Math.random() - 0.5) * 0.01 * k;
      p.pitch += (Math.random() - 0.5) * 0.006 * k;
    }

    // breadcrumb trail for the police to follow
    const last = this.trail[this.trail.length - 1];
    const step = last ? Math.hypot(p.x - last.x, p.z - last.z) : 0;
    if (!last || step >= TRAIL_STEP) this.trail.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, d: last ? last.d + step : 0, r: offroad ? this.rough : 0 });
    if (this.trail.length > 6000) {
      this.trail.splice(0, 2000);
      if (this.chaser) { this.chaser.i -= 2000; if (this.chaser.i < 0) this.retireChaser(); }
    }

    if (!driving) return;
    // guard rails: scrape along, or crash if you hit them hard
    if (q && q.edge.rail && !onPad) {
      const e = q.edge, i = Math.min(e.n - 1, Math.round(q.s / e.step)), side = q.lat > 0 ? 1 : -1;
      const lim = e.T.half + 0.35 - 0.95;
      if (Math.abs(q.lat) > lim && Math.abs(q.lat) < lim + 3 && e.rail[i] & (side > 0 ? 2 : 1)) {
        const rel = wrapAngle(p.yaw - q.theta), latV = v * Math.sin(rel); // sideways speed, + = towards +lat
        const mv = side * lim - q.lat;
        p.x += Math.cos(q.theta) * mv;
        p.z += Math.sin(q.theta) * mv;
        if (latV * side > 0) { // moving into the rail: glance off it, or crash if it's a hard hit
          if (Math.abs(latV) > 9) return this.crash('wall', 'HIT THE GUARDRAIL!');
          const sn = -0.3 * Math.sin(rel);
          p.yaw = q.theta + (Math.cos(rel) >= 0 ? Math.asin(sn) : Math.PI - Math.asin(sn));
          p.mph *= 1 - 0.6 * Math.abs(Math.sin(rel));
          this.scrape = 0.35;
        }
      }
    }
    if (sv) {
      for (const b of sv.boxes) {
        if (!obbHit(p.x, p.z, p.yaw, PLAYER, b.x, b.z, b.th, [b.hx, b.hz])) continue;
        if (Math.abs(v) > 7) return this.crash('wall', b.pump ? 'HIT THE PUMPS!' : 'HIT THE GAS STATION!');
        if (Math.abs(v) > 1.5) { this.ctx.sound.bump(); this.jolt = 0.15; } // a nudge at parking speed just stops you
        p.x = x0; p.z = z0; p.mph = 0; p.rev = 0;
        break;
      }
    }
    // stopped beside a pump?
    const wasAt = this.atPump;
    this.atPump = null;
    if (sv && paved && p.mph < 1.2 && p.rev < 0.3) {
      const L = stationLocal(sv.st, p.x, p.z, this._L);
      if (Math.abs(L.lz - GAS.spotZ) < 3) GAS.spots.forEach((sx, k) => { if (Math.abs(L.lx - sx) < 1.5) this.atPump = { v: sv, k }; });
    }
    if (this.atPump && !wasAt) this.ctx.say('PRESS ENTER TO FILL UP', `${sv.node.name} GAS - ${this.ctx.getCar().grade}`, 3);
    if (!engine && p.mph < 0.3 && p.rev < 0.1) {
      this.mode = 'nofuel';
      this.nofuel = 4.5;
      this.ctx.say('OUT OF FUEL', 'CALLING ROADSIDE ASSISTANCE...', 4.5);
      return;
    }
    if (offroad) {
      const dir = v >= 0 ? 1 : -1;
      const slope = (net.height(p.x + sx * 3 * dir, p.z - cz * 3 * dir) - p.y) / 3, lim = climbLimit(CAR);
      if (slope > lim) return this.crash('wall', 'CRASHED INTO THE ROCKS!');
      if (slope < -(lim + 0.05) && Math.abs(v) > 4) return this.crash('edge', 'OVER THE EDGE!');
      const hit = this.view.hitTest(p.x, p.z, 1.1);
      if (hit) return this.crash('wall', hit === 'tree' ? 'HIT A TREE!' : 'HIT A BUILDING!');
    }
    for (const c of this.cars) {
      if (c.active && obbHit(p.x, p.z, p.yaw, PLAYER, c.x, c.z, c.yaw, c.size)) return this.crash('car', 'COLLISION!');
    }
    for (const cop of this.cops) {
      if (cop.spot && obbHit(p.x, p.z, p.yaw, PLAYER, cop.spot.x, cop.spot.z, cop.spot.yaw, SIZE.sedan)) return this.crash('car', 'YOU HIT A POLICE CAR!');
    }
    if (!paved) this.checkStop(q, onPad, v);
    const dv = this.view.stations.get(this.dest.node.key);
    if (this.destDist() < this.dest.node.padR + 10 || (dv && sv === dv && paved)) {
      this.mode = 'stageclear';
      this.ctx.game.totalTime += this.stageTime;
      const fill = this.ctx.game.fuel < this.ctx.getCar().tank * 0.97;
      this.ctx.say(`ARRIVED AT ${this.dest.name}`, `TIME ${fmtTime(this.stageTime)} - PRESS ENTER ${fill ? 'TO FILL UP' : 'FOR THE NEXT DRIVE'}`, 9999);
    }
  }

  fuelWarning(ev) {
    if (!ev) return;
    const { say, sound } = this.ctx;
    if (ev === 'low') { sound.chime(); say('LOW FUEL', 'FOLLOW THE ARROW TO THE NEAREST GAS STATION', 3); }
    else if (ev === 'critical') { sound.chime(); say('FUEL CRITICAL!', 'THE TANK IS NEARLY DRY', 3); }
    else if (ev === 'empty') say('OUT OF FUEL!', 'THE ENGINE HAS DIED - COAST TO A STOP', 3);
  }

  // Did the player come to a (near) stop before entering a junction with a stop sign?
  checkStop(q, onPad, v) {
    const p = this.p;
    if (q && !onPad && v > 0.5) {
      const e = q.edge, plus = Math.cos(p.yaw - q.theta) > 0;
      const node = plus ? e.b : e.a, toNode = plus ? e.L - q.s : q.s;
      if (toNode < 40 && toNode > node.padR) {
        const link = this.net.linkAt(node, e);
        if (link && link.stop) {
          if (!this.appr || this.appr.node !== node) this.appr = { node, min: p.mph };
          else this.appr.min = Math.min(this.appr.min, p.mph);
        }
      }
    }
    const a = this.appr;
    if (!a) return;
    const dn = Math.hypot(p.x - a.node.x, p.z - a.node.z);
    if (dn < a.node.padR - 1.5) {
      this.appr = null;
      if (a.min > 6) this.ranStop(a.node); // a rolling stop under ~10 km/h is fine
    } else if (dn > 80) this.appr = null;
  }

  ranStop(node) {
    const { say } = this.ctx;
    let best = null, bd = 220;
    for (const cop of this.cops) {
      if (!cop.spot) continue;
      const d = Math.hypot(cop.spot.x - node.x, cop.spot.z - node.z);
      if (d < bd) { bd = d; best = cop; }
    }
    if (best && !this.chaser) this.startChase(best, 'STOP SIGN', Math.round(this.p.mph * KMH_PER_MPH), this.limit);
    else if (!this.chaser) say('RAN A STOP SIGN!', 'NO POLICE AROUND - THIS TIME', 2);
  }

  crash(kind, text) {
    const { game, dash, sound, say } = this.ctx;
    this.mode = 'crash';
    this.crashKind = kind;
    this.crashTimer = 2.6;
    this.crashFrom = this.p.mph;
    this.p.mph = 0;
    this.p.rev = 0;
    game.lives--;
    dash.crack();
    sound.crash();
    say(text, game.lives > 0 ? `${game.lives} CAR${game.lives === 1 ? '' : 'S'} LEFT` : '', 2.6);
    if (this.chaser && this.chaser.state !== 'done') this.retireChaser();
  }

  afterCrash() {
    const { game, dash, say } = this.ctx, p = this.p;
    if (game.lives <= 0) {
      this.mode = 'gameover';
      say('GAME OVER', 'PRESS ENTER TO CHOOSE A CAR', 9999);
      return;
    }
    // back onto the nearest road, in the right lane, facing the way you were going
    const q = this.net.nearestRoad(p.x, p.z, 400, {});
    if (q) {
      const dir = Math.cos(p.yaw - q.theta) >= 0 ? 1 : -1;
      const e = q.edge, s = Math.min(e.L - e.b.padR - 5, Math.max(e.a.padR + 5, q.s));
      this.respawnOn(e, s, dir);
    }
    Object.assign(p, { mph: 0, gear: 1, steer: 0, rev: 0, pitch: 0, roll: 0 });
    p.y = this.net.height(p.x, p.z);
    this.trail = [];
    this.appr = null;
    for (const c of this.cars) if (c.active && dist(c, p) < 120) this.spawnCar(c, 400, 1000);
    dash.clearCrack();
    this.mode = 'play';
  }

  // ---------------------------------------------------------------- traffic
  refreshSpawnList() {
    this.nextSpawnList = this.time + 1;
    const list = this.net.edgesNear(this.p.x, this.p.z, 1000, []);
    this.spawnList = list;
    this.spawnWeights = list.map((e) => (e.type === 'highway' ? 3 : e.type === 'country' ? 1.4 : 1) * Math.min(2, e.L / 1000));
    for (const c of this.cars) if (!c.active && this.rnd() < 0.5) this.spawnCar(c, 450, 1000);
  }

  spawnCar(c, minD, maxD) {
    const list = this.spawnList, w = this.spawnWeights, p = this.p;
    const total = w ? w.reduce((a, b) => a + b, 0) : 0;
    for (let tries = 0; total > 0 && tries < 12; tries++) {
      let r = this.rnd() * total, k = 0;
      while (k < list.length - 1 && (r -= w[k]) > 0) k++;
      const e = list[k];
      if (c.kind === 'truck' && e.type === 'mountain') continue;
      this.net.links(e.a); this.net.links(e.b);
      const ra = e.a.padR + 20, rb = e.b.padR + 20;
      if (e.L < ra + rb + 10) continue;
      const dir = this.rnd() < 0.5 ? 1 : -1, lane = e.T.lanes === 2 && this.rnd() < 0.6 ? 1 : 0;
      const s = ra + this.rnd() * (e.L - ra - rb);
      const pos = this.lanePos(e, s, dir, lane, this._a);
      const d = dist(pos, p);
      if (d < minD || d > maxD) continue;
      if (this.cars.some((o) => o !== c && o.active && dist(o, pos) < 40)) continue;
      Object.assign(c, { edge: e, dir, s, lane, laneF: lane, passUntil: 0, state: 'drive', next: null, nextNode: null, stopReq: false, wait: 0, turn: null, ghost: 0, stuck: 0, active: true });
      c.base = (e.T.speed[0] + this.rnd() * (e.T.speed[1] - e.T.speed[0])) * (c.kind === 'truck' ? 0.88 : 1);
      c.mph = c.base * 0.9;
      this.placeCar(c, pos);
      c.mesh.visible = true;
      return;
    }
    c.active = false;
    c.mesh.visible = false;
  }

  placeCar(c, pos) {
    c.x = pos.x; c.y = pos.y; c.z = pos.z; c.yaw = pos.yaw;
    c.mesh.position.set(pos.x, pos.y, pos.z);
    c.mesh.rotation.set(Math.atan(pos.grade || 0), -pos.yaw, 0);
  }

  // Nearest thing ahead in a lane `shift` metres to this car's right (0 = its own lane):
  // { d: gap in metres, v: its speed along our heading, beside: something alongside or just behind }.
  gapAhead(c, shift = 0, ignoreTraffic = false) {
    const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = Math.cos(c.yaw), rz = Math.sin(c.yaw);
    let best = Infinity, bv = 0, beside = false;
    const test = (x, z, yaw, mph, hl) => {
      const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz;
      if (f < -18 || f > 55 || Math.abs(dx * rx + dz * rz - shift) > 2.2) return;
      const gap = f - c.size[1] - hl;
      if (f <= 0 || gap < 1) { beside = true; if (f <= 0) return; }
      if (gap < best) { best = gap; bv = Math.max(0, mph * Math.cos(yaw - c.yaw)); }
    };
    if (!ignoreTraffic) for (const o of this.cars) if (o !== c && o.active) test(o.x, o.z, o.yaw, o.mph, o.size[1]);
    if (this.mode !== 'crash') test(this.p.x, this.p.z, this.p.yaw, this.p.mph, PLAYER[1]);
    for (const cop of this.cops) if (cop.spot) test(cop.spot.x, cop.spot.z, cop.spot.yaw, 0, 2.3);
    if (this.chaser) test(this.chaser.x, this.chaser.z, this.chaser.yaw, this.chaser.mph, 2.3);
    return { d: best, v: bv, beside };
  }

  chooseNext(c, node) {
    const links = this.net.links(node);
    const incoming = links.find((l) => l.edge === c.edge && l.atA === c.dir < 0);
    let opts = links.filter((l) => l !== incoming);
    if (!opts.length) opts = incoming ? [incoming] : links;
    const w = opts.map((l) => 1 + 1.5 * Math.max(0, Math.cos(l.angle - c.yaw)) + (c.edge.type === 'highway' && l.edge.type === 'highway' ? 4 : 0));
    let r = this.rnd() * w.reduce((a, b) => a + b, 0), k = 0;
    while (k < opts.length - 1 && (r -= w[k]) > 0) k++;
    c.next = opts[k];
    c.nextNode = node;
    c.stopReq = !!incoming?.stop;
    c.turnAngle = wrapAngle(c.next.angle - c.yaw);
  }

  beginTurn(c, node) {
    const l = c.next, e2 = l.edge, dir2 = l.atA ? 1 : -1;
    const s2 = l.atA ? node.padR + 1 : e2.L - node.padR - 1;
    const lane2 = e2.T.lanes === 2 ? (c.edge.type === 'highway' ? c.lane : 1) : 0;
    const b = this.lanePos(e2, s2, dir2, lane2, this._b);
    const f0x = Math.sin(c.yaw), f0z = -Math.cos(c.yaw), f3x = Math.sin(b.yaw), f3z = -Math.cos(b.yaw);
    const chord = Math.hypot(b.x - c.x, b.z - c.z), h = chord * 0.4 + 1;
    c.turn = {
      x0: c.x, z0: c.z, x1: c.x + f0x * h, z1: c.z + f0z * h, x2: b.x - f3x * h, z2: b.z - f3z * h, x3: b.x, z3: b.z,
      y0: c.y, y3: b.y, len: chord * 1.15 + 1, u: 0, e2, dir2, s2, lane2, node,
    };
    c.state = 'turn';
    node.busyUntil = this.time + 2.5;
  }

  junctionClear(c, node) {
    if (node.busyUntil > this.time) return false;
    const p = this.p;
    const dp = Math.hypot(p.x - node.x, p.z - node.z);
    if (dp < node.padR + 6 && p.mph > 2) return false;
    if (dp < 90 && p.mph > 8 && Math.sin(p.yaw) * (node.x - p.x) - Math.cos(p.yaw) * (node.z - p.z) > 0) return false;
    for (const o of this.cars) {
      if (o === c || !o.active) continue;
      if (o.state === 'turn' && o.turn.node === node) return false;
      if (o.state === 'drive' && o.nextNode === node && !o.stopReq && (o.dir > 0 ? o.edge.L - o.s : o.s) < 70) return false;
    }
    return true;
  }

  updateCar(c, dt) {
    let target = c.base;
    // after a long standoff at a junction other traffic is ignored for a moment (never the player or police)
    if (c.ghost > 0) c.ghost -= dt;
    const gap = this.gapAhead(c, 0, c.ghost > 0);
    if (gap.d < 38) {
      target = Math.min(target, gap.v - (gap.d < 12 ? 10 : 0));
      if (gap.d < 3) target = 0;
    }
    if (c.state === 'drive') {
      const e = c.edge, node = c.dir > 0 ? e.b : e.a, toEnd = c.dir > 0 ? e.L - c.s : c.s;
      // two-lane roads: pull out to pass slower traffic, then move back over
      if (e.T.lanes === 2 && c.lane === c.laneF && toEnd > 180 && e.L - toEnd > 40) {
        const other = 1 - c.lane, shift = laneX(other) - laneX(c.lane);
        if (c.lane === 1 && gap.d < 45 && gap.v < c.base - 5) {
          const g2 = this.gapAhead(c, shift);
          if (!g2.beside && g2.d > 50) { c.lane = 0; c.passUntil = this.time + 5; }
        } else if (c.lane === 0 && this.time > c.passUntil) {
          const g2 = this.gapAhead(c, shift);
          if (!g2.beside && g2.d > 35) c.lane = 1;
        }
      }
      if (!c.next && toEnd < 160) this.chooseNext(c, node);
      if (c.next) {
        if (c.stopReq) {
          const room = toEnd - (node.padR + 2.4);
          target = Math.min(target, Math.sqrt(Math.max(0, 2 * 3.2 * room)) / MPH);
          if (room < 0.8 && c.mph < 3) { c.state = 'stop'; c.wait = 1 + this.rnd() * 0.8; c.mph = 0; }
        } else {
          if (Math.abs(c.turnAngle) > 0.45) target = Math.min(target, 20 + Math.sqrt(Math.max(0, 2 * 2.5 * (toEnd - node.padR))) / MPH);
          if (toEnd <= node.padR + 1) this.beginTurn(c, node);
        }
      }
    } else if (c.state === 'stop') {
      target = 0;
      c.wait -= dt;
      if (c.wait <= 0 && this.junctionClear(c, c.nextNode)) this.beginTurn(c, c.nextNode);
    }
    if (c.state === 'turn') target = Math.min(target, Math.abs(c.turnAngle) > 0.45 ? 22 : c.base);
    c.mph += Math.max(-30 * dt, Math.min(7 * dt, target - c.mph));
    if (c.mph < 0) c.mph = 0;
    // stuck nose to nose at a junction: drive through after a while
    if (c.mph < 0.5 && c.state !== 'stop' && gap.d < 10) {
      c.stuck += dt;
      if (c.stuck > 5) { c.ghost = 2.5; c.stuck = 0; }
    } else c.stuck = 0;

    const ds = c.mph * MPH * dt;
    if (c.state === 'turn') {
      const t = c.turn;
      t.u += ds / t.len;
      if (t.u >= 1) {
        Object.assign(c, { edge: t.e2, dir: t.dir2, s: t.s2, lane: t.lane2, laneF: t.lane2, state: 'drive', next: null, nextNode: null, turn: null });
        this.placeCar(c, this.lanePos(c.edge, c.s, c.dir, c.lane, this._a));
      } else {
        const u = t.u, a = (1 - u) ** 3, b = 3 * (1 - u) ** 2 * u, cc = 3 * (1 - u) * u * u, d = u ** 3;
        const dx = 3 * (1 - u) ** 2 * (t.x1 - t.x0) + 6 * (1 - u) * u * (t.x2 - t.x1) + 3 * u * u * (t.x3 - t.x2);
        const dz = 3 * (1 - u) ** 2 * (t.z1 - t.z0) + 6 * (1 - u) * u * (t.z2 - t.z1) + 3 * u * u * (t.z3 - t.z2);
        const pos = this._a;
        pos.x = a * t.x0 + b * t.x1 + cc * t.x2 + d * t.x3;
        pos.z = a * t.z0 + b * t.z1 + cc * t.z2 + d * t.z3;
        pos.y = t.y0 + (t.y3 - t.y0) * u;
        pos.yaw = Math.atan2(dx, -dz);
        pos.grade = 0;
        this.placeCar(c, pos);
      }
    } else if (c.state === 'drive') {
      c.s += c.dir * ds;
      const dl = Math.max(-0.4 * dt, Math.min(0.4 * dt, c.lane - c.laneF));
      c.laneF = Math.abs(c.lane - c.laneF - dl) < 1e-3 ? c.lane : c.laneF + dl;
      const pos = this.lanePos(c.edge, c.s, c.dir, c.laneF, this._a);
      if (dl) pos.yaw += Math.atan2((dl / dt) * 3.6, Math.max(2, c.mph * MPH)); // angled while changing lanes
      this.placeCar(c, pos);
    }
    if (dist(c, this.p) > TRAFFIC_R) this.spawnCar(c, 450, 1000);
  }

  // ---------------------------------------------------------------- police
  // Parked cruisers: speed traps on some roads, and watchers at some stop-sign junctions.
  refreshSpots() {
    const p = this.p, net = this.net, spots = [], P = this._P;
    const edges = net.edgesNear(p.x, p.z, 750, []);
    const nodes = new Set();
    for (const e of edges) {
      nodes.add(e.a); nodes.add(e.b);
      if (!e.trap) continue;
      e.sample(e.trap.s, P);
      const lat = e.trap.dir * (e.T.edgeLine + 1);
      spots.push({ key: `e${e.id}`, edge: e, x: P.x + Math.cos(P.theta) * lat, z: P.z + Math.sin(P.theta) * lat, y: P.y + 0.05, yaw: P.theta + (e.trap.dir < 0 ? Math.PI : 0), grade: P.grade * e.trap.dir });
    }
    for (const n of nodes) {
      net.links(n);
      const l = n.watch;
      if (!l) continue;
      const e = l.edge, s = l.atA ? n.padR + 16 : e.L - n.padR - 16, dir = l.atA ? -1 : 1;
      e.sample(s, P);
      const lat = dir * (e.T.edgeLine + 1);
      spots.push({ key: `n${n.key}`, node: n, x: P.x + Math.cos(P.theta) * lat, z: P.z + Math.sin(P.theta) * lat, y: P.y + 0.05, yaw: P.theta + (dir < 0 ? Math.PI : 0), grade: P.grade * dir });
    }
    const near = spots.filter((s) => !(this.cooldown.get(s.key) > this.time) && dist(s, p) < 750)
      .sort((a, b) => dist(a, p) - dist(b, p)).slice(0, this.cops.length);
    const keys = new Set(near.map((s) => s.key));
    for (const cop of this.cops) if (cop.spot && !keys.has(cop.spot.key)) { cop.spot = null; cop.mesh.visible = false; }
    for (const s of near) {
      if (this.cops.some((c) => c.spot?.key === s.key)) continue;
      const free = this.cops.find((c) => !c.spot);
      if (!free) break;
      free.spot = s;
      free.mesh.position.set(s.x, s.y, s.z);
      free.mesh.rotation.set(Math.atan(s.grade), -s.yaw, 0);
      free.mesh.visible = true;
      const L = free.mesh.userData.lights;
      L.red.color.set('#5a1010'); L.blue.color.set('#101a5a');
    }
  }

  startChase(cop, offence, kmh, zone) {
    const s = cop.spot;
    this.cooldown.set(s.key, this.time + 150);
    cop.spot = null;
    cop.mesh.visible = false;
    let bi = this.trail.length - 1, bd = Infinity;
    for (let i = Math.max(0, this.trail.length - 600); i < this.trail.length; i++) {
      const d = Math.hypot(this.trail[i].x - s.x, this.trail[i].z - s.z);
      if (d < bd) { bd = d; bi = i; }
    }
    this.chaser = { x: s.x, y: s.y, z: s.z, yaw: s.yaw, mph: 0, state: 'join', i: Math.max(0, bi), d: 0, offence, clocked: kmh, zone, cool: 0, bumps: 0 };
    this.chaserMesh.visible = true;
    this.placeChaser();
    if (offence === 'SPEEDING') this.ctx.say('RADAR TRAP!', `CLOCKED AT ${kmh} KM/H IN A ${zone} ZONE - POLICE IN PURSUIT`, 3);
    else this.ctx.say('RAN A STOP SIGN!', 'THE POLICE SAW THAT - STOP FOR THEM OR OUTRUN THEM', 3);
  }

  // The cruiser rams your back bumper: you lose speed and get knocked off line. The third ram stops you.
  bumped(ch) {
    const p = this.p;
    p.mph = Math.max(0, p.mph * 0.75 - 3);
    p.yaw += (this.rnd() < 0.5 ? -1 : 1) * (0.07 + this.rnd() * 0.09);
    ch.mph = Math.max(0, p.mph - 2);
    ch.d -= 1.2;
    ch.cool = 1.4;
    ch.bumps++;
    this.jolt = 0.45;
    this.ctx.sound.bump();
    if (ch.bumps >= POLICE_BUMPS) {
      ch.state = 'pullover';
      this.mode = 'pullover';
      this.ctx.say('PULL OVER!', 'THE POLICE RAMMED YOU TO A STOP', 3);
    } else if (ch.bumps === 1) this.ctx.say('BUMPED BY THE POLICE!', 'STOP FOR YOUR TICKET - OR OUTRUN THEM (THEY TOP OUT AT 140 KM/H)', 2);
    else this.ctx.say('RAMMED AGAIN!', 'ONE MORE HIT AND THEY WILL STOP YOU', 2);
  }

  retireChaser() {
    this.chaser = null;
    this.chaserMesh.visible = false;
  }

  placeChaser() {
    const ch = this.chaser;
    const r = this.trail[Math.min(ch.i ?? 0, this.trail.length - 1)]?.r || 0; // bouncing over rough ground
    this.chaserMesh.position.set(ch.x, ch.y + 0.05, ch.z);
    this.chaserMesh.rotation.set(r && ch.mph > 2 ? (Math.random() - 0.5) * 0.05 : 0, -ch.yaw, r && ch.mph > 2 ? (Math.random() - 0.5) * 0.08 : 0);
  }

  updatePolice(dt) {
    const p = this.p, CAR = this.ctx.getCar();
    // speed traps clock you as you pass
    if (!this.chaser && this.mode === 'play') {
      const kmh = p.mph * KMH_PER_MPH;
      for (const cop of this.cops) {
        if (cop.spot && dist(cop.spot, p) < 60 && kmh > this.limit + 10) { this.startChase(cop, 'SPEEDING', Math.round(kmh), this.limit); break; }
      }
    }
    const ch = this.chaser;
    if (!ch) return;
    if (this.mode === 'stageclear' && ch.state !== 'done') { this.retireChaser(); return; }
    const tr = this.trail, last = tr[tr.length - 1];
    if (!last) { this.retireChaser(); return; }
    const playerD = last.d + Math.hypot(p.x - last.x, p.z - last.z);
    if (ch.state === 'join') {
      // pull out and join the road you drove along
      const T = tr[Math.min(ch.i, tr.length - 1)];
      ch.mph = Math.min(T.r ? policeOffroadMph(T.r) : POLICE_MAX_MPH, ch.mph + 25 * dt);
      const d = Math.hypot(T.x - ch.x, T.z - ch.z), mv = ch.mph * MPH * dt;
      if (d <= mv + 1) { ch.state = 'chase'; ch.d = T.d; }
      else {
        ch.x += ((T.x - ch.x) / d) * mv; ch.z += ((T.z - ch.z) / d) * mv; ch.y += (T.y - ch.y) * Math.min(1, dt * 4);
        ch.yaw = Math.atan2(T.x - ch.x, -(T.z - ch.z));
      }
    } else if (ch.state === 'chase' || ch.state === 'pullover') {
      let gap = playerD - ch.d, target;
      ch.cool = Math.max(0, ch.cool - dt);
      // flat out (140 km/h at most) until close, then ram your back bumper; ease off for a moment after each hit
      if (ch.state === 'chase') target = Math.min(POLICE_MAX_MPH, ch.cool > 0 ? p.mph - 4 : gap < 40 ? p.mph + 14 : POLICE_MAX_MPH);
      else target = Math.max(0, p.mph + Math.max(-12, Math.min(12, (gap - 12) * 1.5)));
      const here = tr[Math.min(ch.i, tr.length - 1)];
      if (here.r) { // a cruiser is a road car: across rough ground it crawls and bounces
        target = Math.min(target, policeOffroadMph(here.r));
        if (!ch.bogged && ch.state === 'chase' && this.mode === 'play') { ch.bogged = true; this.ctx.say('THE POLICE ARE STRUGGLING', 'THEIR CRUISER CAN\'T KEEP UP OFF ROAD', 2.5); }
      }
      ch.mph = Math.max(0, ch.mph + Math.max(-30 * dt, Math.min(22 * dt, target - ch.mph)));
      ch.d = Math.min(playerD - POLICE_CONTACT, ch.d + ch.mph * MPH * dt);
      gap = playerD - ch.d;
      if (ch.state === 'chase' && this.mode === 'play' && gap <= POLICE_CONTACT + 0.01 && ch.cool <= 0 && ch.mph > p.mph + 1) this.bumped(ch);
      while (ch.i < tr.length - 2 && tr[ch.i + 1].d < ch.d) ch.i++;
      const A = tr[ch.i], B = tr[Math.min(ch.i + 1, tr.length - 1)];
      const f = B.d > A.d ? Math.min(1, Math.max(0, (ch.d - A.d) / (B.d - A.d))) : 0;
      ch.x = A.x + (B.x - A.x) * f; ch.y = A.y + (B.y - A.y) * f; ch.z = A.z + (B.z - A.z) * f;
      ch.yaw = A.yaw + wrapAngle(B.yaw - A.yaw) * f;
      if (ch.state === 'chase') {
        if (this.mode === 'play' && gap < 25 && p.mph < 12) {
          // slowed to a crawl with a cruiser on your tail (by choice or by being rammed): you're caught
          ch.state = 'pullover';
          this.mode = 'pullover';
          this.ctx.say('PULL OVER!', 'THE POLICE HAVE STOPPED YOU', 3);
        } else if (gap > POLICE_LOST || this.mode === 'stageclear') {
          this.retireChaser();
          if (this.mode === 'play') this.ctx.say('YOU LOST THEM!', 'THE POLICE GAVE UP', 2.5);
          return;
        }
      } else if (p.mph < 0.05 && Math.abs(gap - 12) < 2) {
        ch.mph = 0;
        ch.state = 'ticket';
        this.mode = 'ticket';
        const { game } = this.ctx;
        const speeding = ch.offence === 'SPEEDING';
        const fine = speeding ? 50 + Math.round((ch.clocked - ch.zone) * 3) : 150;
        game.tickets++;
        game.fines += fine;
        this.ticket = {
          title: speeding ? 'SPEEDING TICKET' : 'TRAFFIC CITATION', offence: speeding ? 'SPEEDING' : 'RAN STOP SIGN',
          name: 'DRIVER', vehicle: CAR.name, speed: ch.clocked, zone: ch.zone, fine,
          plate: `OR-${String(1000 + ((game.stage * 7 + game.tickets * 131) % 9000))}`,
        };
      }
    } else if (ch.state === 'done' && dist(ch, p) > 350) { this.retireChaser(); return; }
    this.placeChaser();
    const lit = ch.state !== 'done';
    const L = this.chaserMesh.userData.lights, on = Math.floor(this.time * 6) % 2 === 0;
    L.red.color.set(lit && on ? '#ff2020' : '#5a1010');
    L.blue.color.set(lit && !on ? '#3060ff' : '#101a5a');
  }

  // ---------------------------------------------------------------- camera
  updateCamera() {
    const { cam, mirrorCam, followSun } = this.ctx, p = this.p, CAR = this.ctx.getCar();
    if (this.pump?.outside && !this.pumpSnap) {
      // standing by the end of the pump island, looking back at the car
      const { st, k } = this.pumpAt, sx = GAS.spots[k], ix = Math.sign(sx) * GAS.island;
      const c = stationWorld(st, ix + Math.sign(sx) * 1.9, GAS.spotZ - 8.6, {}), t = stationWorld(st, sx - Math.sign(sx) * 0.6, GAS.spotZ + 0.6, {});
      cam.position.set(c.x, st.y + 2.1, c.z);
      cam.lookAt(t.x, st.y + 0.6, t.z);
      followSun();
      return;
    }
    let y = p.y + (CAR.eye ?? 1.12), pitch = p.pitch - 0.03, shake = 0;
    if (this.mode === 'crash') {
      const t = 2.6 - this.crashTimer;
      if (this.crashKind === 'edge') { y -= Math.min(40, t * t * 6); pitch -= Math.min(0.9, t * 0.6); }
      else shake = Math.max(0, 0.5 - t) * 0.6;
    } else if (this.mode === 'play') {
      shake = Math.min(p.mph / 150, 1) * 0.015 + (this.offroad ? ((CAR.offroad ?? 0) > 0.5 ? 0.02 : 0.06) * Math.min(2, this.rough) * Math.min(1, p.mph / 15) : 0) + (this.scrape > 0 ? 0.04 : 0);
    }
    shake += this.jolt;
    cam.position.set(p.x + (Math.random() - 0.5) * shake, y + (Math.random() - 0.5) * shake, p.z + (Math.random() - 0.5) * shake);
    const d = this.camDir.set(Math.sin(p.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(p.yaw) * Math.cos(pitch));
    cam.lookAt(cam.position.x + d.x, cam.position.y + d.y, cam.position.z + d.z);
    cam.rotateZ(-p.steer * 0.015 + p.roll);
    mirrorCam.position.copy(cam.position).y += 0.12;
    if (CAR.open) { // wing mirror out on the right sidepod
      mirrorCam.position.x += Math.cos(p.yaw) * 0.62;
      mirrorCam.position.z += Math.sin(p.yaw) * 0.62;
      mirrorCam.position.y -= 0.26;
    }
    mirrorCam.lookAt(mirrorCam.position.x - d.x, mirrorCam.position.y, mirrorCam.position.z - d.z);
    followSun();
  }

  // ---------------------------------------------------------------- dashboard
  hud(keys) {
    const p = this.p, g = this.ctx.game, CAR = this.ctx.getCar();
    const d = this.destDist();
    const name = this.dest.name.length > 10 ? this.dest.name.slice(0, 10) : this.dest.name;
    const fuel = g.fuel / CAR.tank, gp = this.gas && (this.gas.st || this.gas);
    const toGas = fuel < LOW && gp && this.mode !== 'stageclear';
    const gd = gp ? Math.hypot(gp.x - p.x, gp.z - p.z) : 0, gb = gp ? Math.atan2(gp.x - p.x, -(gp.z - p.z)) : 0;
    let lcd = `LIM ${this.limit}  ${name} ${(d / 1000).toFixed(1)}KM  ${fmtTime(this.stageTime)}`;
    if (this.atPump) lcd = 'PRESS ENTER TO FILL UP';
    else if (this.mode === 'nofuel') lcd = 'OUT OF FUEL - HELP IS COMING';
    else if (toGas) lcd = `${fuel <= 0 ? 'NO FUEL' : 'LOW FUEL'}  GAS ${(gd / 1000).toFixed(1)}KM ${this.compass(gb)}`;
    const mapData = this.mapMode !== 'off' ? this.mapData() : null;
    return {
      mode: this.mode, time: this.time, steer: p.steer, odo: g.odo,
      throttle: this.mode === 'play' && !!keys.gas, brake: this.mode === 'play' && !!keys.brake,
      rpm: p.rpm, mph: p.mph, gear: p.gear, auto: this.ctx.isAuto(),
      radar: this.radar, radarFlash: !!this.chaser && this.chaser.state !== 'done',
      oilTemp: Math.min(1, 0.35 + p.rpm / 14000), fuel, limit: this.limit,
      lives: g.lives, tickets: g.tickets, fines: g.fines, stage: g.stage,
      distLeft: d, stageTime: this.stageTime,
      ticket: this.mode === 'ticket' ? this.ticket : null,
      lcd, nav: wrapAngle((toGas ? gb : this.destBearing()) - p.yaw),
      map: this.mapMode === 'full' ? mapData : null, mini: this.mapMode === 'mini' ? mapData : null,
      pump: this.pump ? this.pump.hud() : null,
    };
  }

  mapData() {
    const p = this.p;
    if (this.time - this.mapAt > 1) {
      this.mapAt = this.time;
      // gas stations and towns on the junction grid around you
      const ci = Math.round(p.x / CELL), cj = Math.round(p.z / CELL);
      this.mapGas = []; this.mapTowns = [];
      for (let i = ci - 5; i <= ci + 5; i++) for (let j = cj - 5; j <= cj + 5; j++) {
        const n = this.net.node(i, j);
        if (n.gas) { const at = n.st || n; this.mapGas.push({ x: at.x, z: at.z }); }
        if (n.town) this.mapTowns.push({ x: n.x, z: n.z, name: n.name });
      }
      this.mapRoads = this.net.allEdges().filter((e) => bboxDist(e, p.x, p.z) < 5200).map((e) => {
        if (!e.mapPts) {
          const pts = [];
          for (let i = 0; i < e.n; i += 6) pts.push(e.x[i], e.z[i]);
          pts.push(e.x[e.n - 1], e.z[e.n - 1]);
          e.mapPts = pts;
        }
        return { pts: e.mapPts, type: e.type };
      });
    }
    const cops = this.cops.filter((c) => c.spot).map((c) => ({ x: c.spot.x, z: c.spot.z }));
    if (this.chaser) cops.push({ x: this.chaser.x, z: this.chaser.z, chase: true });
    const dst = this.dest.node.st || this.dest, gp = this.gas && (this.gas.st || this.gas);
    const low = this.ctx.game.fuel < this.ctx.getCar().tank * LOW;
    return { x: p.x, z: p.z, yaw: p.yaw, roads: this.mapRoads, dest: { x: dst.x, z: dst.z, name: this.dest.name }, cops, gas: this.mapGas, towns: this.mapTowns, nearGas: gp, low };
  }
}

