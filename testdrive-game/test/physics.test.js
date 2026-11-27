import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, stepSpeed, rpmFor, autoShift } from '../public/js/physics.js';
import { Track } from '../public/js/track.js';

const car = CARS[0];

function run(seconds, gearFn) {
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
