// Procedural canyon road: curvature + elevation profile sampled every STEP metres.
export const STEP = 3;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Track {
  constructor(seed, length = 7000) {
    this.seed = seed;
    this.length = length;          // finish line (gas station) distance
    this.total = length + 600;     // road continues past the finish
    const n = (this.n = Math.ceil(this.total / STEP) + 2);
    const rnd = mulberry32(seed);

    // --- curvature profile from segments ---
    const raw = new Float32Array(n);
    let s = 0;
    let lastK = 0;
    const put = (len, k) => {
      const i0 = Math.floor(s / STEP), i1 = Math.min(n, Math.floor((s + len) / STEP));
      for (let i = i0; i < i1; i++) raw[i] = k;
      s += len; lastK = k;
    };
    put(300, 0);
    while (s < this.total + 100) {
      if (lastK !== 0 && rnd() < 0.55) put(120 + rnd() * 380, 0);
      else {
        const R = 140 + rnd() * 420;
        const dir = lastK !== 0 ? -Math.sign(lastK) : rnd() < 0.5 ? -1 : 1; // S-bends
        put(120 + rnd() * 300, dir / R);
      }
    }
    // Box-filter twice to ease in/out of curves.
    const k = (this.k = boxFilter(boxFilter(raw, 10), 10));

    // --- elevation ---
    const p1 = rnd() * 6.28, p2 = rnd() * 6.28;
    this.y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const d = i * STEP;
      const ramp = Math.min(1, d / 400);
      this.y[i] = ramp * (14 * Math.sin(d / 430 + p1) + 7 * Math.sin(d / 180 + p2));
    }

    // --- integrate heading & position (theta=0 means heading along -Z) ---
    this.th = new Float32Array(n);
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    for (let i = 1; i < n; i++) {
      this.th[i] = this.th[i - 1] + k[i] * STEP;
      this.x[i] = this.x[i - 1] + Math.sin(this.th[i]) * STEP;
      this.z[i] = this.z[i - 1] - Math.cos(this.th[i]) * STEP;
    }
    this.minY = Math.min(...this.y);

    // --- gas stations: one about halfway, on the straightest bit of road there, and one at the finish ---
    let best = length / 2, bestK = Infinity;
    for (let c = length * 0.4; c <= length * 0.6; c += 10) {
      let mk = 0;
      for (let d = -45; d <= 45; d += STEP) mk = Math.max(mk, Math.abs(k[Math.round((c + d) / STEP)]));
      if (mk < bestK) { bestK = mk; best = c; }
    }
    this.fuelStop = Math.round(best);
    this.stations = [this.fuelStop, length + 45];

    // --- radar traps and signs ---
    this.traps = [];
    for (let t = 900 + rnd() * 500; t < length - 500; t += 1400 + rnd() * 1100) this.traps.push(Math.round(t));
    this.signs = [];
    for (let t = 150; t < length - 100; t += 500) this.signs.push(t);
  }

  sample(s, out = {}) {
    const f0 = Math.min(Math.max(s / STEP, 0), this.n - 1.001);
    const i = Math.floor(f0), f = f0 - i, g = 1 - f;
    out.x = this.x[i] * g + this.x[i + 1] * f;
    out.y = this.y[i] * g + this.y[i + 1] * f;
    out.z = this.z[i] * g + this.z[i + 1] * f;
    out.theta = this.th[i] * g + this.th[i + 1] * f;
    out.curv = this.k[i] * g + this.k[i + 1] * f;
    out.grade = (this.y[i + 1] - this.y[i]) / STEP;
    return out;
  }
}

function boxFilter(a, r) {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    let sum = 0, c = 0;
    for (let j = i - r; j <= i + r; j++) if (j >= 0 && j < a.length) { sum += a[j]; c++; }
    out[i] = sum / c;
  }
  return out;
}
