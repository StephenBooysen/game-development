// Pure vehicle physics (no DOM / Three.js) so it can be unit tested in Node.
export const MPH = 0.44704; // metres per second in one mph (physics runs in mph internally)
export const KMH_PER_MPH = 1.609344; // everything shown to the player is km/h
export const SPEED_LIMIT_KMH = 90;
export const POLICE_MAX_MPH = 140 / KMH_PER_MPH; // cruisers top out at 140 km/h: a faster car can outrun them
export const POLICE_CONTACT = 4.6;                // centre-to-centre gap (m) when a cruiser's bumper meets yours
export const POLICE_LOST = 700;                   // metres of lead at which the police give up
export const POLICE_BUMPS = 3;                    // the third ram forces you to a stop

export const CARS = [
  {
    id: 'rs-coupe',
    name: 'RS COUPE',
    engine: '3.3L TURBO FLAT-SIX',
    blurb: 'Rear-engined classic. Smooth power and forgiving grip - the sensible way up the canyon.',
    color: '#c41e1e',
    specs: { power: '300 HP', zeroTo100: '≈ 6.8 SEC', top: '≈ 249 KM/H', gearbox: '5-SPEED MANUAL' },
    bars: { power: 3, speed: 7, accel: 4, grip: 8 },
    hp: 300,
    tank: 80, fuelMins: 5, grade: 'PREMIUM 95', burn: 0.3848, // litres; minutes of normal driving per tank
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
      sleeve: ['#16202c', '#2e4258', '#121a24'],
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
    bars: { power: 5, speed: 9, accel: 7, grip: 4 },
    hp: 470,
    tank: 120, fuelMins: 2, grade: 'SUPER 98', burn: 1.395,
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
      sleeve: ['#1a1a1a', '#3a3a3a', '#101010'],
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
    hp: 28,
    tank: 25, fuelMins: 10, grade: 'REGULAR 91', burn: 0.0737,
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
      sleeve: ['#1e3d2a', '#3f6e4c', '#16301f'],
      race: false,
    },
  },
  {
    id: 'apex-f1',
    name: 'APEX F1',
    engine: '3.5L V12 - 13,000 RPM',
    blurb: 'An open-wheel single-seater with twice the Berlinetta\'s power. Monster grip and brakes, savage wheelspin - and a thirst for fuel like nothing else.',
    color: '#1d4ed8',
    specs: { power: '940 HP', zeroTo100: '≈ 2.7 SEC', top: '≈ 340 KM/H', gearbox: '7-SPEED PADDLE SHIFT' },
    bars: { power: 10, speed: 10, accel: 10, grip: 10 },
    hp: 940,
    tank: 110, fuelMins: 1.5, grade: 'RACE FUEL 102', burn: 1.706,
    gearTop: [62, 90, 115, 138, 160, 183, 212],
    idle: 3000,
    redline: 12500,
    limiter: 13000,
    torquePeak: 10000,
    torqueWidth: 6500,
    launch: 8500,    // clutch slip holds the revs this high when pulling away
    accel: 2100,     // double the Berlinetta's thrust at the same relative gearing = double the power
    traction: 26,
    drag: 1.85e-4,   // wings: lots of downforce, lots of drag
    roll: 0.3,
    brake: 46,
    grip: 32,
    assist: 1.7,
    voice: 3,        // V12 scream
    eye: 0.86,       // you sit low in an open cockpit
    open: true,      // open wheels: the 3D nose and front wheels are in view, no roof or windscreen
    offroad: -1.2,   // scrapes its floor on anything rougher than a kerb
    cockpit: {
      tachMax: 13, speedMax: 360, speedLabel: 40,
      grain: [22, 10], face: ['#151515', '#050505'], numerals: '#ffffff', needle: '#ff2a1a',
      stitch: 'rgba(80,140,255,0.6)', rimAccent: '#2f6bff',
      sleeve: ['#1d4ed8', '#3b74ff', '#12348f'],
      race: true, open: true,
    },
  },
  {
    id: 'talus-4x4',
    name: 'TALUS 4X4',
    engine: '4.2L TURBO DIESEL STRAIGHT-SIX',
    blurb: 'Body-on-frame off-roader on long-travel springs and knobbly tyres. Leave the road and drive straight over the mountains - anything else that tries to follow you will bog down.',
    color: '#c9a24c',
    specs: { power: '250 HP', zeroTo100: '≈ 9.5 SEC', top: '≈ 170 KM/H', gearbox: '6-SPEED, FULL-TIME 4WD' },
    bars: { power: 3, speed: 4, accel: 3, grip: 5 },
    hp: 250,
    tank: 90, fuelMins: 6, grade: 'DIESEL', burn: 0.4205,
    gearTop: [20, 34, 52, 70, 90, 112],
    idle: 750,
    redline: 4400,
    limiter: 4600,
    torquePeak: 2200,
    torqueWidth: 2600,
    launch: 1800,
    accel: 440,
    traction: 18,    // four driven wheels
    drag: 2.0e-4,    // shaped like a brick
    roll: 0.5,
    brake: 24,
    grip: 15,
    assist: 1.5,
    voice: 3,        // straight six
    eye: 1.55,       // you sit up high
    offroad: 1,      // 0 = a road car that bogs down off the tarmac, 1 = made for it
    climb: 1.7,      // the steepest slope (rise over run) it can drive up or down without crashing
    cockpit: {
      tachMax: 5, speedMax: 200, speedLabel: 20,
      grain: [70, 14], face: ['#262a1e', '#0c0e08'], numerals: '#efe4c4', needle: '#ff8a1a',
      stitch: 'rgba(200,170,90,0.55)', rimAccent: '#b8902f',
      sleeve: ['#3a3f2a', '#5a6340', '#262a1a'],
      race: false,
    },
  },
];

// Fuel: the engine burns in proportion to the power it makes, plus a little to keep it turning.
// Each car's burn rate is set so a tank lasts about car.fuelMins minutes of normal driving
// (flat out empties it sooner, gentle cruising stretches it). Returns litres per second.
export function fuelFlow(car, rpm, throttle) {
  if (rpm <= 0) return 0;
  const r = Math.min(rpm, car.limiter) / car.redline;
  return car.burn * r * (0.16 + 0.84 * throttle * torque(car, Math.min(Math.max(rpm, car.launch ?? 2500), car.limiter - 1)));
}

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
  const effRpm = rpm < car.limiter ? Math.max(rpm, car.launch ?? 2500) : rpm;
  return throttle * torque(car, effRpm) * car.accel / car.gearTop[gear - 1];
}

export function wheelspin(car, mph, gear, throttle) {
  return rawDrive(car, mph, gear, throttle) > car.traction;
}

// Off the tarmac. rough: 0 on a road, 1 on a level field, more on steep or rocky ground. A road car
// (car.offroad 0) bogs down; a 4x4 (car.offroad 1) barely notices. Returns the slowdown in mph/s.
export function offroadDrag(car, mph, rough) {
  if (!rough) return 0;
  const k = 1 - (car.offroad ?? 0);
  return rough * (k * (5 + mph * 0.09) + (1 - k) * (0.8 + mph * 0.03));
}

// How much of its cornering grip a car keeps on loose ground.
export const offroadGrip = (car) => Math.max(0.4, 0.55 + 0.4 * (car.offroad ?? 0));

// The steepest ground (rise over run) a car can drive up without crashing into it.
export const climbLimit = (car) => car.climb ?? 0.8;

// Police cruisers are road cars too: their top speed when following you across rough ground.
export const policeOffroadMph = (rough) => 38 / (0.4 + 0.6 * rough);

// offroad: false/0 on the road, true (= 1) or a roughness off it (see offroadDrag).
export function stepSpeed(car, mph, gear, throttle, brake, dt, offroad = false) {
  const rpm = rpmFor(car, mph, gear);
  let a = Math.min(car.traction, rawDrive(car, mph, gear, throttle));
  a -= car.drag * mph * mph + (mph > 0 ? car.roll : 0);
  if (!throttle) a -= 1.5 * Math.min(rpm, car.redline) / car.redline; // engine braking
  if (rpm > car.limiter) a -= 6;   // over-revved after a downshift
  a -= brake * car.brake;
  if (offroad) a -= offroadDrag(car, mph, offroad === true ? 1 : offroad);
  return Math.max(0, mph + a * dt);
}

export function autoShift(car, mph, gear) {
  const rpm = rpmFor(car, mph, gear);
  if (rpm > car.redline - 200 && gear < car.gearTop.length) return gear + 1;
  if (gear > 1 && rpm < car.redline * 0.45) return gear - 1;
  return gear;
}
