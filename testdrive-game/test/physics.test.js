import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, stepSpeed, rpmFor, autoShift, wheelspin } from '../public/js/physics.js';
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
