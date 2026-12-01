// Rain on the windscreen and the wipers that clear it. Logical 640x400 coordinates, like the dashboard.
// Drops land faster the quicker you drive, creep up the glass in the airflow at speed and run down it
// when you slow down. Each wiper blade wipes away whatever drops it sweeps over.

export const WIPER_MODES = ['auto', 'off', 'int', 'slow', 'fast'];
export const WIPER_LABEL = { auto: 'AUTO', off: 'OFF', int: 'INTERMITTENT', slow: 'SLOW', fast: 'FAST' };
const PERIOD = [0, 1.25, 1.25, 0.8];   // seconds per wipe (there and back) for off / int / slow / fast
const PAUSE_INT = 2.6;                  // rest between intermittent wipes
const MAX_DROPS = 520;

const dashEdgeY = (x) => { const t = x / 640; return 282 - 120 * t * (1 - t); };

// Tandem wipers: each pivots at the base of the glass, parks pointing right and sweeps up and over to the left.
const BLADES = [
  { px: 62, py: 264, r0: 34, r1: 250, park: -0.071, sweep: 1.68, w: 3.4 },   // driver's side, the long one
  { px: 302, py: 245.5, r0: 24, r1: 219, park: 0.065, sweep: 1.865, w: 3.1 },
];

function dropSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  // a bead of water: it shows the bright sky above (top), darkened ground below, with a hard glint
  let gr = g.createRadialGradient(16, 19, 2, 16, 16, 15);
  gr.addColorStop(0, 'rgba(225,235,245,0.35)');
  gr.addColorStop(0.65, 'rgba(160,175,190,0.28)');
  gr.addColorStop(0.9, 'rgba(25,32,40,0.55)');
  gr.addColorStop(1, 'rgba(25,32,40,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
  gr = g.createLinearGradient(0, 20, 0, 31);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.35)');
  g.fillStyle = gr; g.beginPath(); g.arc(16, 16, 13, 0.15 * Math.PI, 0.85 * Math.PI); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.beginPath(); g.ellipse(11.5, 10.5, 3, 2, -0.6, 0, Math.PI * 2); g.fill();
  return c;
}

export class Windscreen {
  constructor() {
    this.drops = [];
    this.sprite = dropSprite();
    this.mode = 'auto';
    try { const m = localStorage.getItem('canyonrun.wipers'); if (WIPER_MODES.includes(m)) this.mode = m; } catch { /* storage unavailable */ }
    this.phase = 0;     // 0..1 through the current wipe, 0 = parked
    this.rest = 0;      // intermittent pause remaining
    this.speed = 0;     // 0 off .. 3 fast, what the wipers are actually doing
    this.angles = BLADES.map((b) => b.park);
    this.film = 0;      // the general wet haze over the glass
    this.wiped = 0;     // a moment of clarity right after a wipe
  }

  cycle() {
    this.mode = WIPER_MODES[(WIPER_MODES.indexOf(this.mode) + 1) % WIPER_MODES.length];
    try { localStorage.setItem('canyonrun.wipers', this.mode); } catch { /* ignore */ }
    return this.mode;
  }

  clear() { this.drops.length = 0; this.film = 0; this.phase = 0; this.angles = BLADES.map((b) => b.park); }

  // rain 0..1, speed in m/s, sensor = the speed an auto rain sensor would choose, open = no windscreen (visor only)
  update(dt, rain, speed, sensor, open, onWipe) {
    // ---- new drops: more of them, and smaller, at speed
    const rate = rain * (open ? 30 : 26 + speed * 2.2);
    let n = rate * dt;
    while (n > 0 && this.drops.length < MAX_DROPS) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      const big = Math.random() < 0.18 && speed < 20;
      this.drops.push({
        x: 30 + Math.random() * 580, y: 18 + Math.random() * 250,
        r: big ? 2.6 + Math.random() * 2 : 0.8 + Math.random() * 1.8 * (1 - Math.min(0.5, speed / 80)),
        vx: 0, vy: 0, age: 0, hold: Math.random(),
      });
    }

    // ---- drops move: the airflow drags them up and outward at speed, gravity runs the big ones down
    const air = Math.max(0, speed - 12) / 30;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      let vx = 0, vy = 0;
      if (air > d.hold * 0.8) { vy = -air * 70 * (0.4 + d.r / 3); vx = (d.x - 320) * air * 0.25; }
      else if (d.r > 2.4 && d.hold < 0.5) vy = 9 + d.r * 5;
      d.vx += (vx - d.vx) * Math.min(1, dt * 4);
      d.vy += (vy - d.vy) * Math.min(1, dt * 4);
      d.x += d.vx * dt; d.y += d.vy * dt;
      const life = open ? 3 + d.hold * 4 : 40;
      if (d.y < 14 || d.y > dashEdgeY(d.x) || d.x < 0 || d.x > 640 || d.age > life) this.drops.splice(i, 1);
    }
    this.film += ((open ? 0.4 : 1) * Math.min(1, this.drops.length / 260) - this.film) * Math.min(1, dt * 1.5);
    this.wiped = Math.max(0, this.wiped - dt * 1.2);

    if (open) { this.speed = 0; return; }

    // ---- wipers
    const want = { auto: sensor, off: 0, int: 1, slow: 2, fast: 3 }[this.mode];
    if (this.phase === 0) {
      // parked: start a new wipe if switched on (intermittent rests between wipes)
      if (want > 0 && (want > 1 || (this.rest -= dt) <= 0)) { this.speed = want; this.phase = 1e-6; }
    }
    if (this.phase > 0) {
      const prev = this.angles.slice();
      const before = this.phase;
      this.phase += dt / PERIOD[Math.max(1, this.speed)];
      if (before < 0.5 && this.phase >= 0.5) onWipe?.('turn');
      if (this.phase >= 1) {
        this.phase = 0;
        this.rest = PAUSE_INT;
        this.wiped = 1;
        onWipe?.('park');
        this.speed = want; // pick up a change of speed at the end of each wipe
        if (want > 1) this.phase = 1e-6; // continuous: straight into the next wipe
      }
      const ease = 0.5 - 0.5 * Math.cos(this.phase * Math.PI * 2);
      BLADES.forEach((b, k) => { this.angles[k] = b.park - b.sweep * ease; });
      // clear every drop a blade swept across this frame
      BLADES.forEach((b, k) => {
        const lo = Math.min(prev[k], this.angles[k]) - 0.02, hi = Math.max(prev[k], this.angles[k]) + 0.02;
        for (let i = this.drops.length - 1; i >= 0; i--) {
          const d = this.drops[i], dx = d.x - b.px, dy = d.y - b.py;
          const r = Math.hypot(dx, dy);
          if (r < b.r0 - 3 || r > b.r1 + 3) continue;
          const a = Math.atan2(dy, dx);
          if (a >= lo && a <= hi) this.drops.splice(i, 1);
        }
      });
    }
  }

  // Drawn under the cockpit layer, so the pillars, mirror and dash sit in front of the glass.
  draw(c, open, mirror) {
    if (this.film > 0.01) {
      // grey wet haze, thinner just after a wipe
      c.fillStyle = `rgba(150,160,172,${(0.16 * this.film * (1 - 0.6 * this.wiped)).toFixed(3)})`;
      c.fillRect(0, 14, 640, 270);
    }
    for (const d of this.drops) {
      const s = d.r * 2;
      const stretch = Math.min(3, 1 + Math.hypot(d.vx, d.vy) / 40);
      if (stretch > 1.15) {
        // a running drop leaves a short wet trail behind it
        c.strokeStyle = 'rgba(200,210,222,0.22)'; c.lineWidth = d.r * 0.9;
        c.beginPath(); c.moveTo(d.x, d.y); c.lineTo(d.x - d.vx * 0.12, d.y - d.vy * 0.12); c.stroke();
      }
      c.drawImage(this.sprite, d.x - d.r, d.y - d.r * stretch, s, s * stretch);
    }
    if (!open) this.drawWipers(c);
    // the mirror hangs inside the car: no rain on it
    if (mirror) {
      c.save();
      c.beginPath(); c.roundRect(mirror.x, mirror.y, mirror.w, mirror.h, 4);
      c.globalCompositeOperation = 'destination-out'; c.fill();
      c.restore();
    }
  }

  drawWipers(c) {
    c.lineCap = 'round';
    BLADES.forEach((b, k) => {
      const a = this.angles[k], ca = Math.cos(a), sa = Math.sin(a);
      const at = (r, off = 0) => [b.px + ca * r - sa * off, b.py + sa * r + ca * off];
      // arm: from the spindle to the blade's centre clip, sitting slightly in front of the blade
      const mid = (b.r0 + b.r1) / 2;
      c.strokeStyle = '#151515'; c.lineWidth = 3.2;
      c.beginPath(); c.moveTo(...at(0)); c.lineTo(...at(mid, -4)); c.stroke();
      c.strokeStyle = '#3c3c3c'; c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(...at(4, -1)); c.lineTo(...at(mid, -5)); c.stroke();
      // blade: rubber edge on a metal frame
      c.strokeStyle = '#0c0c0c'; c.lineWidth = b.w;
      c.beginPath(); c.moveTo(...at(b.r0)); c.lineTo(...at(b.r1)); c.stroke();
      c.strokeStyle = '#3a3a3a'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(...at(b.r0 + 4, -1.5)); c.lineTo(...at(b.r1 - 4, -1.5)); c.stroke();
      // spindle nut
      c.fillStyle = '#101010'; c.beginPath(); c.arc(b.px, b.py, 4, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#444'; c.beginPath(); c.arc(b.px - 1, b.py - 1, 1.3, 0, Math.PI * 2); c.fill();
      // a smear of water pushed along the blade's leading edge while it moves
      if (this.phase > 0) {
        const lead = this.phase < 0.5 ? -1 : 1;
        c.strokeStyle = 'rgba(200,212,225,0.25)'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(...at(b.r0, lead * 3.2)); c.lineTo(...at(b.r1, lead * 3.2)); c.stroke();
      }
    });
  }
}
