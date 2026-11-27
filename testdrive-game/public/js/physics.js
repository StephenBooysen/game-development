// Pure vehicle physics (no DOM / Three.js) so it can be unit tested in Node.
export const MPH = 0.44704; // metres per second in one mph (physics runs in mph internally)
export const KMH_PER_MPH = 1.609344; // everything shown to the player is km/h
export const SPEED_LIMIT_KMH = 90;

export const CARS = [
  {
    id: 'rs-coupe',
    name: 'RS COUPE',
    engine: '3.3L TURBO FLAT-SIX',
    blurb: 'Rear-engined classic. Smooth power and forgiving grip - the sensible way up the canyon.',
    color: '#c41e1e',
    specs: { power: '300 HP', zeroTo100: '≈ 6.8 SEC', top: '≈ 249 KM/H', gearbox: '5-SPEED MANUAL' },
    bars: { power: 5, speed: 6, accel: 5, grip: 8 },
    gearTop: [45, 72, 102, 132, 162], // mph at redline in each gear
    idle: 900,
    redline: 7000,
    limiter: 7300,
    torquePeak: 5000,
    torqueWidth: 3500,
    accel: 600,      // overall thrust scale
    traction: 16,    // max drive acceleration before wheelspin (mph/s)
    drag: 1.15e-4,   // aero drag (mph/s per mph^2)
    roll: 0.35,      // rolling resistance (mph/s)
    brake: 28,       // full braking (mph/s)
    grip: 20,        // max lateral acceleration (m/s^2)
    assist: 1.6,     // how quickly the car straightens itself up
    voice: 1.5,      // engine note: firing pulses per crank revolution
    cockpit: {
      tachMax: 8, speedMax: 260, speedLabel: 40,
      grain: [54, 12], face: ['#1c1c1c', '#040404'], numerals: '#f4f0e6', needle: '#ff5a1a',
      stitch: 'rgba(150,150,150,0.55)', rimAccent: '#7a1d1d',
      glove: ['#7a5638', '#6b4a30', '#4a3020', '#2a1a10'], sleeve: ['#16202c', '#2e4258', '#121a24'],
      race: false,
    },
  },
  {
    id: 'tt-berlinetta',
    name: 'TT BERLINETTA',
    engine: '3.0L TWIN-TURBO V8',
    blurb: 'Mid-engined wedge with a towering wing. Brutal boost, easy wheelspin and a tail that loves to step out.',
    color: '#d10a0a',
    specs: { power: '470 HP', zeroTo100: '≈ 5.1 SEC', top: '≈ 315 KM/H', gearbox: '5-SPEED MANUAL' },
    bars: { power: 10, speed: 10, accel: 9, grip: 4 },
    gearTop: [56, 88, 122, 160, 201],
    idle: 1000,
    redline: 7750,
    limiter: 8000,
    torquePeak: 6000,
    torqueWidth: 4000,
    accel: 1050,
    traction: 15,
    drag: 1.1e-4,
    roll: 0.35,
    brake: 30,
    grip: 14,
    assist: 0.9,
    voice: 2,
    cockpit: {
      tachMax: 10, speedMax: 320, speedLabel: 40,
      grain: [72, 8], face: ['#202020', '#060606'], numerals: '#ffd23a', needle: '#ff2a1a',
      stitch: 'rgba(210,40,30,0.7)', rimAccent: '#c81414',
      glove: ['#d23a2a', '#b02418', '#7a140c', '#3a0a06'], sleeve: ['#1a1a1a', '#3a3a3a', '#101010'],
      race: true,
    },
  },
  {
    id: 'peanut-600',
    name: 'PEANUT 600',
    engine: '0.6L FOUR-CYLINDER (ALLEGEDLY)',
    blurb: 'Tiny, cheerful and flat out at 60 km/h. Corners like a go-kart and the radar traps just laugh at it.',
    color: '#1f6b45',
    specs: { power: '28 HP', zeroTo100: 'NEVER (0-60 IN 19 SEC)', top: '60 KM/H', gearbox: '4-SPEED MANUAL' },
    bars: { power: 1, speed: 1, accel: 1, grip: 9 },
    gearTop: [12, 21, 30, 37.2], // 37.2 mph = 59.9 km/h, hard limited in 4th
    idle: 800,
    redline: 6000,
    limiter: 6000,   // limiter at redline: it simply will not go faster
    torquePeak: 3500,
    torqueWidth: 3000,
    accel: 75,
    traction: 20,
    drag: 1.5e-4,
    roll: 0.35,
    brake: 22,
    grip: 22,
    assist: 1.8,
    voice: 2,
    cockpit: {
      tachMax: 7, speedMax: 80, speedLabel: 20,
      grain: [84, 10], face: ['#efe8d4', '#cbbf9f'], numerals: '#1a1a1a', needle: '#c81010',
      stitch: 'rgba(230,220,190,0.55)', rimAccent: '#e8e0c8',
      glove: ['#d8b07a', '#c49a62', '#9a7444', '#5a4224'], sleeve: ['#1e3d2a', '#3f6e4c', '#16301f'],
      race: false,
    },
  },
];

export function rpmFor(car, mph, gear) {
  return Math.max(car.idle, (mph / car.gearTop[gear - 1]) * car.redline);
}

// Normalised torque curve peaking at car.torquePeak.
export function torque(car, rpm) {
  if (rpm >= car.limiter) return 0;
  const t = (rpm - car.torquePeak) / car.torqueWidth;
  return Math.min(1, Math.max(0.3, 0.95 - 0.5 * t * t));
}

// Drive force from the engine before the tyres limit it.
function rawDrive(car, mph, gear, throttle) {
  const rpm = rpmFor(car, mph, gear);
  // Clutch slip keeps the engine in its torque band when pulling away.
  const effRpm = rpm < car.limiter ? Math.max(rpm, 2500) : rpm;
  return throttle * torque(car, effRpm) * car.accel / car.gearTop[gear - 1];
}

export function wheelspin(car, mph, gear, throttle) {
  return rawDrive(car, mph, gear, throttle) > car.traction;
}

export function stepSpeed(car, mph, gear, throttle, brake, dt, offroad = false) {
  const rpm = rpmFor(car, mph, gear);
  let a = Math.min(car.traction, rawDrive(car, mph, gear, throttle));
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
  if (gear > 1 && rpm < car.redline * 0.45) return gear - 1;
  return gear;
}
