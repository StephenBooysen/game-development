// Pure vehicle physics (no DOM / Three.js) so it can be unit tested in Node.
export const MPH = 0.44704; // metres per second in one mph

export const CARS = [
  {
    id: 'rs-coupe',
    name: 'RS COUPE',
    engine: '3.3L TURBO FLAT-SIX',
    color: '#c41e1e',
    gearTop: [45, 72, 102, 132, 162], // mph at redline in each gear
    idle: 900,
    redline: 7000,
    limiter: 7300,
    accel: 600,      // overall thrust scale
    drag: 1.15e-4,   // aero drag (mph/s per mph^2)
    roll: 0.35,      // rolling resistance (mph/s)
    brake: 28,       // full braking (mph/s)
    grip: 20,        // max lateral acceleration (m/s^2)
  },
];

export function rpmFor(car, mph, gear) {
  return Math.max(car.idle, (mph / car.gearTop[gear - 1]) * car.redline);
}

// Normalised torque curve, peaks around 5000 rpm.
export function torque(car, rpm) {
  if (rpm >= car.limiter) return 0;
  const t = (rpm - 5000) / 3500;
  return Math.min(1, Math.max(0.3, 0.95 - 0.5 * t * t));
}

export function stepSpeed(car, mph, gear, throttle, brake, dt, offroad = false) {
  const rpm = rpmFor(car, mph, gear);
  // Clutch slip keeps the engine in its torque band when pulling away.
  const effRpm = rpm < car.limiter ? Math.max(rpm, 2500) : rpm;
  let a = throttle * torque(car, effRpm) * car.accel / car.gearTop[gear - 1];
  a -= car.drag * mph * mph + (mph > 0 ? car.roll : 0);
  if (!throttle) a -= 1.5 * Math.min(rpm, car.redline) / car.redline; // engine braking
  if (rpm > car.limiter) a -= 6;   // over-revved after a downshift
  a -= brake * car.brake;
  if (offroad) a -= 6 + mph * 0.06;
  return Math.max(0, mph + a * dt);
}

export function autoShift(car, mph, gear) {
  const rpm = rpmFor(car, mph, gear);
  if (rpm > car.redline - 200 && gear < car.gearTop.length) return gear + 1;
  if (gear > 1 && rpm < 3200) return gear - 1;
  return gear;
}
