import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, stepSpeed, rpmFor, autoShift, wheelspin, offroadGrip, climbLimit, policeOffroadMph, POLICE_MAX_MPH, KMH_PER_MPH } from '../public/js/physics.js';
import { Track } from '../public/js/track.js';

const car = CARS[0];

function run(seconds, gearFn, car = CARS[0]) {
  let mph = 0, gear = 1, t = 0;
  const dt = 1 / 60;
  const marks = {};
  while (t < seconds) {
    gear = gearFn(mph, gear);
    mph = stepSpeed(car, mph, gear, 1, 0, dt);
    t += dt;
    if (mph >= 60 && marks.zeroTo60 === undefined) marks.zeroTo60 = t;
  }
  return { mph, gear, ...marks };
}

test('coupe accelerates 0-60 in a sporty time', () => {
  const r = run(20, (mph, g) => autoShift(car, mph, g));
  assert.ok(r.zeroTo60 > 4 && r.zeroTo60 < 8, `0-60 took ${r.zeroTo60}`);
});

test('top speed is around 150 mph in 5th', () => {
  const r = run(120, (mph, g) => autoShift(car, mph, g));
  assert.equal(r.gear, 5);
  assert.ok(r.mph > 140 && r.mph < 165, `top speed ${r.mph}`);
});

test('first gear hits the rev limiter', () => {
  const r = run(15, () => 1);
  assert.ok(r.mph < car.gearTop[0] * car.limiter / car.redline + 0.5, `1st gear speed ${r.mph}`);
  assert.ok(rpmFor(car, r.mph, 1) >= car.redline);
});

test('berlinetta is much faster but spins its wheels', () => {
  const b = CARS[1];
  const fast = run(20, (mph, g) => autoShift(b, mph, g), b);
  const slow = run(20, (mph, g) => autoShift(car, mph, g));
  assert.ok(fast.zeroTo60 < slow.zeroTo60 - 1, `0-60 ${fast.zeroTo60} vs ${slow.zeroTo60}`);
  assert.ok(fast.zeroTo60 > 3 && fast.zeroTo60 < 5, `berlinetta 0-60 ${fast.zeroTo60}`);
  const top = run(150, (mph, g) => autoShift(b, mph, g), b);
  assert.ok(top.mph > 185 && top.mph < 205, `berlinetta top ${top.mph}`);
  assert.ok(wheelspin(b, 30, 1, 1)); // boost hits mid-range
  assert.ok(!wheelspin(car, 30, 1, 1));
  assert.ok(b.grip < car.grip);
});

test('peanut 600 never exceeds 60 km/h', () => {
  const m = CARS.find((c) => c.id === 'peanut-600');
  let mph = 0, gear = 1, max = 0;
  for (let i = 0; i < 60 * 120; i++) {
    gear = autoShift(m, mph, gear);
    mph = stepSpeed(m, mph, gear, 1, 0, 1 / 60);
    max = Math.max(max, mph);
  }
  const kmh = max * 1.609344;
  assert.ok(kmh <= 60 && kmh > 55, `peanut top speed ${kmh} km/h`);
  // even a cheeky downshift-free run in 4th can't beat it
  assert.ok(stepSpeed(m, 37.2, 4, 1, 0, 1) <= 37.2);
  assert.ok(m.cockpit.speedMax >= 60);
});

test('braking stops the car', () => {
  let mph = 100;
  for (let i = 0; i < 600; i++) mph = stepSpeed(car, mph, 3, 0, 1, 1 / 60);
  assert.equal(mph, 0);
});

test('track is deterministic and continuous', () => {
  const a = new Track(42), b = new Track(42);
  assert.deepEqual(a.sample(1234.5), b.sample(1234.5));
  assert.ok(a.traps.length >= 2);
  const p = {}, q = {};
  for (let s = 0; s < a.total; s += 10) {
    a.sample(s, p); a.sample(s + 1, q);
    assert.ok(Math.hypot(q.x - p.x, q.z - p.z) < 1.2, `jump at ${s}`);
    assert.ok(Math.abs(p.curv) <= 1 / 140 + 1e-6);
  }
});

test('express serves the page and three.js', async () => {
  const { app } = await import('../server.js');
  const server = app.listen(0);
  const port = server.address().port;
  try {
    for (const url of ['/', '/vendor/three/three.module.js', '/js/main.js']) {
      const res = await fetch(`http://localhost:${port}${url}`);
      assert.equal(res.status, 200, url);
    }
  } finally {
    server.close();
  }
});

test('police top out at 140 km/h, so the fast cars can outrun them', () => {
  assert.ok(Math.abs(POLICE_MAX_MPH * KMH_PER_MPH - 140) < 1e-9);
  for (const id of ['rs-coupe', 'tt-berlinetta']) {
    const c = CARS.find((x) => x.id === id);
    const r = run(120, (mph, g) => autoShift(c, mph, g), c);
    assert.ok(r.mph > POLICE_MAX_MPH * 1.4, `${c.name} tops out at ${(r.mph * KMH_PER_MPH).toFixed(0)} km/h`);
  }
});

// ---------------------------------------------------------------- fuel and the open-wheeler
import { fuelFlow, torque as torqueCurve } from '../public/js/physics.js';
import { Pump, useFuel, roadside } from '../public/js/fuel.js';

// Minutes a full tank lasts with the throttle held (flat out) or cruising at 80% of top speed
// with a slow corner every 36 s (normal driving).
function tankMinutes(car, style) {
  const dt = 1 / 30;
  let mph = 0, gear = 1, cut = 0, t = 0, fuel = car.tank, top = 0;
  for (let i = 0; i < 150 / dt; i++) { gear = autoShift(car, mph, gear); mph = stepSpeed(car, mph, gear, 1, 0, dt); top = Math.max(top, mph); }
  mph = 0; gear = 1;
  while (fuel > 0 && t < 3600) {
    const g = autoShift(car, mph, gear);
    if (g !== gear && cut <= 0) { gear = g; cut = 0.25; }
    cut -= dt;
    const target = style === 'flat' ? Infinity : (t % 36 < 30 ? 0.8 : 0.4) * top;
    const thr = mph < target ? 1 : 0, brk = mph > target + 3 ? 1 : 0;
    mph = stepSpeed(car, mph, gear, cut > 0 ? 0 : thr, brk, dt);
    const rpm = Math.max(rpmFor(car, mph, gear), thr && mph < 15 && gear === 1 ? (car.launch ?? 2500) + 200 : 0);
    fuel -= fuelFlow(car, rpm, thr) * dt;
    t += dt;
  }
  return t / 60;
}

test('a tank lasts about 10 min in the Peanut, 5 in the Coupe, 2 in the Berlinetta', () => {
  for (const id of ['peanut-600', 'rs-coupe', 'tt-berlinetta', 'apex-f1', 'talus-4x4']) {
    const c = CARS.find((x) => x.id === id);
    const normal = tankMinutes(c, 'normal'), flat = tankMinutes(c, 'flat');
    const mixed = (normal + flat) / 2;
    assert.ok(Math.abs(mixed - c.fuelMins) / c.fuelMins < 0.12, `${c.name}: ${mixed.toFixed(2)} min vs ${c.fuelMins}`);
    assert.ok(flat < normal && flat > c.fuelMins * 0.6, `${c.name}: flat out ${flat.toFixed(2)} min, cruising ${normal.toFixed(2)} min`);
  }
  assert.equal(fuelFlow(CARS[0], 0, 0), 0, 'a stopped engine burns nothing');
  assert.ok(fuelFlow(CARS[0], CARS[0].idle, 0) < fuelFlow(CARS[0], 6000, 1) / 10, 'idling sips fuel');
});

test('the APEX F1 has double the power of the fastest car', () => {
  const f1 = CARS.find((c) => c.id === 'apex-f1'), tt = CARS.find((c) => c.id === 'tt-berlinetta');
  assert.equal(f1.hp, tt.hp * 2);
  const peak = (c) => Math.max(...Array.from({ length: 400 }, (_, i) => {
    const rpm = c.idle + ((c.limiter - c.idle) * i) / 400;
    return c.accel * torqueCurve(c, rpm) * rpm / c.redline; // thrust x speed in the gear = power
  }));
  const ratio = peak(f1) / peak(tt);
  assert.ok(ratio > 1.9 && ratio < 2.15, `power ratio ${ratio.toFixed(2)}`);
  const r = run(30, (mph, g) => autoShift(f1, mph, g), f1), b = run(30, (mph, g) => autoShift(tt, mph, g), tt);
  assert.ok(r.mph > b.mph, `F1 ${r.mph.toFixed(0)} mph vs ${b.mph.toFixed(0)} mph after 30 s`);
  assert.ok(r.zeroTo60 < 3.2 && r.zeroTo60 < b.zeroTo60, `F1 0-60 mph ${r.zeroTo60.toFixed(2)} s`);
  assert.ok(f1.open && f1.eye < 1, 'open cockpit, sitting low');
});

test('the pump fills the tank, stops when full and charges for it', () => {
  const c = CARS[0], game = { fuel: 10, spent: 0 };
  const sounds = [];
  const sound = new Proxy({}, { get: (_, k) => (...a) => { if (k !== 'pump') sounds.push(k); } });
  const pump = new Pump({ car: c, game, sound, name: 'TEST GAS', priceAdj: 0.1 });
  for (let i = 0; i < 100 && pump.phase === 'out'; i++) pump.update(0.05, true); // stepping out of the car: nothing flows yet
  assert.equal(pump.phase, 'pump');
  assert.equal(game.fuel, 10);
  for (let t = 0; t < 20; t += 0.05) pump.update(0.05, true);
  assert.equal(game.fuel, c.tank);
  assert.ok(pump.full && sounds.includes('clunk') && sounds.filter((s) => s === 'tick').length >= 60);
  assert.ok(Math.abs(pump.litres - (c.tank - 10)) < 1e-6);
  pump.pay();
  assert.equal(pump.phase, 'paid');
  assert.ok(Math.abs(game.spent - (c.tank - 10) * pump.price) < 0.01 && sounds.includes('kaching'));
  pump.pay();
  for (let t = 0; t < 1; t += 0.05) pump.update(0.05, false);
  assert.ok(pump.done);
  // running dry: warnings, then roadside assistance brings a quarter of a tank
  const g2 = { fuel: c.tank * 0.21, spent: 0 }, events = [];
  for (let i = 0; i < 20000 && g2.fuel > 0; i++) { const e = useFuel(g2, c, 6500, 1, 0.05); if (e) events.push(e); }
  assert.deepEqual(events, ['low', 'critical', 'empty']);
  const help = roadside(g2, c);
  assert.equal(g2.fuel, c.tank / 4);
  assert.ok(help.fee > 0 && g2.spent === help.fee);
});

test('the TALUS 4X4 drives over rough ground that bogs the road cars (and the police) down', () => {
  const t4 = CARS.find((c) => c.id === 'talus-4x4'), coupe = CARS.find((c) => c.id === 'rs-coupe'), f1 = CARS.find((c) => c.id === 'apex-f1');
  const across = (car, rough, secs = 40) => {
    let mph = 0, gear = 1;
    for (let t = 0; t < secs; t += 1 / 30) { gear = autoShift(car, mph, gear); mph = stepSpeed(car, mph, gear, 1, 0, 1 / 30, rough); }
    return mph * KMH_PER_MPH;
  };
  const field = { t4: across(t4, 1), coupe: across(coupe, 1), f1: across(f1, 1) };
  const rocks = { t4: across(t4, 2.6), coupe: across(coupe, 2.6), f1: across(f1, 2.6) };
  assert.ok(field.t4 > 100, `4x4 across a field: ${field.t4.toFixed(0)} km/h`);
  assert.ok(rocks.t4 > 60, `4x4 over rocky slopes: ${rocks.t4.toFixed(0)} km/h`);
  assert.ok(rocks.coupe < 35 && rocks.f1 < rocks.t4 / 2, `road cars on rocks: coupe ${rocks.coupe.toFixed(0)}, F1 ${rocks.f1.toFixed(0)} km/h`);
  assert.ok(stepSpeed(coupe, 30, 2, 1, 0, 0.1, true) === stepSpeed(coupe, 30, 2, 1, 0, 0.1, 1), 'offroad = true means a plain field');
  assert.ok(climbLimit(t4) > 1.5 && climbLimit(coupe) === 0.8, 'the 4x4 climbs what would crash a road car');
  assert.ok(offroadGrip(t4) > offroadGrip(coupe) + 0.3, 'knobbly tyres keep their grip in the dirt');
  assert.ok(policeOffroadMph(1) * KMH_PER_MPH < field.t4 * 0.7 && policeOffroadMph(2.6) * KMH_PER_MPH < rocks.t4 / 2, 'a cruiser cannot follow it cross-country');
  assert.ok(policeOffroadMph(1) < POLICE_MAX_MPH / 2, 'off road the police crawl');
});
