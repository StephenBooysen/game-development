// Cockpit overlay. Logical coordinates are 640x400; the canvas is drawn at 2x for crisp detail.
import { KMH_PER_MPH, SPEED_LIMIT_KMH } from './physics.js';

export const W = 640, H = 400, SCALE = 2;
export const MIRROR = { x: 460, y: 24, w: 140, h: 38 }; // top-left origin, logical pixels

const WHEEL = { x: 300, y: 520, r: 290 };
const G = {
  oilGas: { x: 100, y: 348, r: 26 },
  oilP: { x: 165, y: 342, r: 30 },
  tach: { x: 250, y: 336, r: 44 },
  speedo: { x: 355, y: 336, r: 44 },
  clock: { x: 448, y: 342, r: 30 },
};
const GEAR_POS = { 1: [590, 334], 2: [590, 372], 3: [608, 334], 4: [608, 372], 5: [626, 334] };
const A0 = 0.75 * Math.PI, SWEEP = 1.5 * Math.PI;
const FONT = (px, bold = true) => `${bold ? 'bold ' : ''}${px}px "Trebuchet MS", Verdana, sans-serif`;
const MONO = (px) => `bold ${px}px "Courier New", monospace`;
const dashEdgeY = (x) => { const t = x / W; return 282 - 120 * t * (1 - t); };
let T = null; // cockpit theme of the selected car

export class Dashboard {
  constructor(canvas, car) {
    canvas.width = W * SCALE; canvas.height = H * SCALE;
    this.ctx = canvas.getContext('2d');
    this.base = document.createElement('canvas');
    this.base.width = W * SCALE; this.base.height = H * SCALE;
    this.cracks = null;
    this.knob = [...GEAR_POS[1]];
    this.setCar(car);
  }

  // Each car has its own instrument scales, trim colours and gloves.
  setCar(car) {
    this.car = car;
    T = car.cockpit;
    const b = this.base.getContext('2d');
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, this.base.width, this.base.height);
    b.scale(SCALE, SCALE);
    this.drawStatic(b);
  }

  crack() {
    const cx = 200 + Math.random() * 240, cy = 60 + Math.random() * 130;
    const lines = [];
    for (let i = 0; i < 16; i++) {
      let a = (i / 16) * Math.PI * 2 + Math.random() * 0.3, x = cx, y = cy;
      const pts = [[x, y]];
      const len = 60 + Math.random() * 220;
      for (let d = 0; d < len; d += 15 + Math.random() * 20) {
        a += (Math.random() - 0.5) * 0.5;
        x += Math.cos(a) * 20; y += Math.sin(a) * 20;
        pts.push([x, y]);
      }
      lines.push(pts);
    }
    this.cracks = { cx, cy, lines };
  }
  clearCrack() { this.cracks = null; }

  // ------------------------------------------------------------ static layer
  drawStatic(c) {
    // tinted sun strip across the top of the windshield + a few bug specks
    let gr = c.createLinearGradient(0, 14, 0, 62);
    gr.addColorStop(0, 'rgba(10,40,90,0.55)'); gr.addColorStop(1, 'rgba(10,40,90,0)');
    c.fillStyle = gr; c.fillRect(0, 14, W, 48);
    c.fillStyle = 'rgba(40,35,25,0.55)';
    for (const [x, y, r] of [[402, 118, 0.9], [188, 92, 0.7], [520, 180, 1.1], [270, 205, 0.6], [140, 160, 0.8], [365, 70, 0.6]]) {
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
    // faint reflection of the dash in the bottom of the glass
    gr = c.createLinearGradient(0, 200, 0, 262);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.07)');
    c.fillStyle = gr; c.fillRect(0, 200, W, 62);

    // headliner + dome light
    gr = c.createLinearGradient(0, 0, 0, 16);
    gr.addColorStop(0, '#3c3a37'); gr.addColorStop(1, '#1d1c1a');
    c.fillStyle = gr; c.fillRect(0, 0, W, 16);
    c.fillStyle = '#0b0b0b'; c.fillRect(0, 15, W, 2);
    roundRect(c, 296, 3, 48, 9, 3);
    gr = c.createLinearGradient(0, 3, 0, 12);
    gr.addColorStop(0, '#e8e2d2'); gr.addColorStop(1, '#9d978a');
    c.fillStyle = gr; c.fill();
    c.strokeStyle = '#222'; c.lineWidth = 1; c.stroke();

    // A-pillars with door seals
    for (const side of [0, 1]) {
      c.save();
      if (side) { c.translate(W, 0); c.scale(-1, 1); }
      c.beginPath(); c.moveTo(0, 0); c.lineTo(36, 0); c.lineTo(12, 294); c.lineTo(0, 294); c.closePath();
      gr = c.createLinearGradient(0, 0, 36, 0);
      gr.addColorStop(0, '#121212'); gr.addColorStop(0.7, '#2a2927'); gr.addColorStop(1, '#353431');
      c.fillStyle = gr; c.fill();
      c.strokeStyle = '#070707'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(37, 0); c.lineTo(13, 294); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(31, 0); c.lineTo(9, 294); c.stroke();
      c.restore();
    }

    // radar detector
    roundRect(c, 64, 2, 100, 21, 4);
    gr = c.createLinearGradient(0, 2, 0, 23);
    gr.addColorStop(0, '#2b2b2b'); gr.addColorStop(1, '#090909');
    c.fillStyle = gr; c.fill();
    c.strokeStyle = '#4a4a4a'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#050505'; c.fillRect(71, 7, 82, 10);
    c.fillStyle = '#8a8a8a'; c.font = FONT(4.5); c.textAlign = 'left'; c.fillText('RADAR', 154 - 10, 21);

    // rear-view mirror housing, stalk and a glass highlight streak
    c.fillStyle = '#1b1b1b'; c.fillRect(526, 8, 8, 14);
    c.fillStyle = '#2a2a2a'; roundRect(c, 520, 5, 20, 6, 2); c.fill();
    roundRect(c, MIRROR.x - 5, MIRROR.y - 5, MIRROR.w + 10, MIRROR.h + 10, 8);
    gr = c.createLinearGradient(0, MIRROR.y - 5, 0, MIRROR.y + MIRROR.h + 5);
    gr.addColorStop(0, '#3a3a3a'); gr.addColorStop(1, '#0e0e0e');
    c.fillStyle = gr; c.fill();
    c.save();
    roundRect(c, MIRROR.x, MIRROR.y, MIRROR.w, MIRROR.h, 4);
    c.globalCompositeOperation = 'destination-out'; c.fill(); // punch the mirror window out
    c.restore();
    c.save();
    roundRect(c, MIRROR.x, MIRROR.y, MIRROR.w, MIRROR.h, 4); c.clip();
    c.fillStyle = 'rgba(255,255,255,0.10)';
    c.beginPath(); c.moveTo(MIRROR.x + 20, MIRROR.y); c.lineTo(MIRROR.x + 44, MIRROR.y); c.lineTo(MIRROR.x + 18, MIRROR.y + MIRROR.h); c.lineTo(MIRROR.x - 6, MIRROR.y + MIRROR.h); c.fill();
    c.restore();

    // wiper blades parked at the base of the glass
    for (const [x0, x1] of [[96, 300], [326, 520]]) {
      const y0 = dashEdgeY(x0) - 5, y1 = dashEdgeY(x1) - 5;
      c.strokeStyle = '#0c0c0c'; c.lineWidth = 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      c.strokeStyle = '#3a3a3a'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x0 + 4, y0 - 1.5); c.lineTo(x1 - 4, y1 - 1.5); c.stroke();
    }

    // dashboard body: grained vinyl with shading and stitching
    const grain = document.createElement('canvas');
    grain.width = grain.height = 64;
    const gc = grain.getContext('2d');
    const img = gc.createImageData(64, 64);
    for (let i = 0; i < 64 * 64; i++) {
      const v = T.grain[0] + Math.random() * T.grain[1];
      img.data.set([v, v, v * 0.98, 255], i * 4);
    }
    gc.putImageData(img, 0, 0);
    const dashPath = () => {
      c.beginPath();
      c.moveTo(0, 282); c.quadraticCurveTo(320, 222, W, 282); c.lineTo(W, H); c.lineTo(0, H); c.closePath();
    };
    dashPath();
    c.fillStyle = c.createPattern(grain, 'repeat'); c.fill();
    gr = c.createLinearGradient(0, 222, 0, H);
    gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.12, 'rgba(0,0,0,0.05)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
    dashPath(); c.fillStyle = gr; c.fill();
    c.strokeStyle = '#777'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(0, 282); c.quadraticCurveTo(320, 222, W, 282); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, 285); c.quadraticCurveTo(320, 225, W, 285); c.stroke();
    c.setLineDash([2.5, 2.5]); c.strokeStyle = T.stitch; c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(0, 290); c.quadraticCurveTo(320, 230, W, 290); c.stroke();
    c.setLineDash([]);
    // defroster slots
    c.fillStyle = '#121212';
    for (let x = 180; x < 460; x += 11) { roundRect(c, x, dashEdgeY(x) + 3, 7, 2, 1); c.fill(); }

    // instrument binnacle: recessed pod under a stitched cowl
    c.save();
    c.beginPath(); c.ellipse(275, 352, 232, 82, 0, 0, Math.PI * 2);
    gr = c.createLinearGradient(0, 270, 0, 434);
    gr.addColorStop(0, '#454545'); gr.addColorStop(0.25, '#2a2a2a'); gr.addColorStop(1, '#202020');
    c.fillStyle = gr; c.fill();
    c.beginPath(); c.ellipse(275, 356, 222, 72, 0, 0, Math.PI * 2);
    gr = c.createRadialGradient(275, 360, 20, 275, 360, 230);
    gr.addColorStop(0, '#161616'); gr.addColorStop(1, '#0a0a0a');
    c.fillStyle = gr; c.fill();
    c.setLineDash([2, 2.5]); c.strokeStyle = T.stitch; c.lineWidth = 0.8;
    c.beginPath(); c.ellipse(275, 352, 227, 77, 0, Math.PI * 1.04, Math.PI * 1.96); c.stroke();
    c.setLineDash([]);
    c.restore();

    // gauges
    face(c, G.tach, 0, T.tachMax, 1, 0.5, (v) => String(v), this.car.redline / 1000, 'RPM x1000');
    face(c, G.speedo, 0, T.speedMax, T.speedMax <= 100 ? 10 : 20, T.speedMax <= 100 ? 5 : 10, (v) => (v && v % T.speedLabel === 0 ? String(v) : ''), null, 'KM/H');
    face(c, G.oilP, 0, 5, 1, 0.5, (v) => String(v), null, 'OIL BAR');
    clockFace(c, G.clock);
    const g = G.oilGas;
    disc(c, g);
    c.fillStyle = T.numerals; c.font = FONT(6); c.textAlign = 'center';
    c.fillText('OIL °', g.x, g.y - 8); c.fillText('FUEL', g.x, g.y + 13);
    c.strokeStyle = T.numerals; c.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      tick(c, g, Math.PI * (1.15 + i * 0.175), g.r - 5, g.r - 1);
      tick(c, g, Math.PI * (0.85 - i * 0.175), g.r - 5, g.r - 1);
    }
    c.strokeStyle = '#d02020'; c.lineWidth = 2;
    c.beginPath(); c.arc(g.x, g.y, g.r - 2, Math.PI * 0.85 - 0.12, Math.PI * 0.85); c.stroke();
    // shadow the cowl casts across the top of the dials
    c.save();
    c.beginPath(); c.ellipse(275, 356, 222, 72, 0, 0, Math.PI * 2); c.clip();
    gr = c.createLinearGradient(0, 284, 0, 330);
    gr.addColorStop(0, 'rgba(0,0,0,0.65)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gr; c.fillRect(40, 280, 480, 50);
    c.restore();

    // centre console: vents, radio, shifter plate
    roundRect(c, 504, 262, 128, 40, 5);
    gr = c.createLinearGradient(0, 262, 0, 302);
    gr.addColorStop(0, '#9a9a9a'); gr.addColorStop(0.5, '#4a4a4a'); gr.addColorStop(1, '#2a2a2a');
    c.fillStyle = gr; c.fill();
    for (const vx of [508, 570]) {
      roundRect(c, vx, 266, 58, 32, 3); c.fillStyle = '#0c0c0c'; c.fill();
      for (let y = 270; y < 296; y += 5) {
        gr = c.createLinearGradient(0, y, 0, y + 3);
        gr.addColorStop(0, '#6a6a6a'); gr.addColorStop(1, '#262626');
        c.fillStyle = gr; c.fillRect(vx + 3, y, 52, 2.5);
      }
      c.fillStyle = '#888'; roundRect(c, vx + 25, 279, 8, 6, 2); c.fill();
    }
    roundRect(c, 524, 306, 110, 18, 3);
    c.fillStyle = '#111'; c.fill(); c.strokeStyle = '#666'; c.lineWidth = 1; c.stroke();
    if (T.race) {
      // stripped-out race car: a row of toggle switches instead of a radio
      ['IGN', 'FUEL', 'FAN', 'LTS', 'AUX'].forEach((lbl, i) => {
        const sx = 534 + i * 21;
        c.fillStyle = '#444'; c.beginPath(); c.arc(sx, 312, 3, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#ccc'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(sx, 312); c.lineTo(sx + 1, 307.5); c.stroke();
        c.fillStyle = '#999'; c.font = FONT(4); c.textAlign = 'center'; c.fillText(lbl, sx, 321.5);
      });
    } else {
      c.fillStyle = '#0d1f0a'; c.fillRect(546, 310, 54, 10);
      c.fillStyle = '#7cff5a'; c.font = MONO(8); c.textAlign = 'center'; c.fillText('FM 98.6', 573, 318);
      for (const kx of [535, 616]) {
        gr = c.createRadialGradient(kx - 1, 313, 0, kx, 315, 6);
        gr.addColorStop(0, '#bbb'); gr.addColorStop(1, '#333');
        c.fillStyle = gr; c.beginPath(); c.arc(kx, 315, 5, 0, Math.PI * 2); c.fill();
      }
    }
    roundRect(c, 574, 326, 64, 72, 6);
    gr = c.createLinearGradient(0, 326, 0, 398);
    gr.addColorStop(0, '#2c2c2c'); gr.addColorStop(1, '#141414');
    c.fillStyle = gr; c.fill(); c.strokeStyle = '#555'; c.stroke();
    c.strokeStyle = 'rgba(200,200,200,0.35)'; c.lineWidth = 1.5;
    c.beginPath();
    for (const x of [590, 608, 626]) { c.moveTo(x, 334); c.lineTo(x, x === 626 ? 353 : 372); }
    c.moveTo(590, 353); c.lineTo(626, 353); c.stroke();
    c.fillStyle = '#aaa'; c.font = FONT(7); c.textAlign = 'center';
    for (const [k, [x, y]] of Object.entries(GEAR_POS)) c.fillText(k, x, y < 350 ? y - 3 : y + 10);

    // left instrument plaque (cars / tickets)
    roundRect(c, 8, 288, 74, 50, 4);
    c.fillStyle = '#0d0d0d'; c.fill(); c.strokeStyle = '#4a4a4a'; c.lineWidth = 1; c.stroke();

    // trip computer LCD
    roundRect(c, 194, 381, 220, 17, 3);
    c.fillStyle = '#0c1c09'; c.fill(); c.strokeStyle = '#5a5a5a'; c.stroke();
  }

  // ------------------------------------------------------------ per frame
  draw(s) {
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W * SCALE, H * SCALE);
    if (s.mode === 'title') return;
    c.setTransform(SCALE, 0, 0, SCALE, 0, 0);

    if (this.cracks) {
      c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1;
      for (const pts of this.cracks.lines) {
        c.beginPath(); c.moveTo(...pts[0]); pts.slice(1).forEach((p) => c.lineTo(...p)); c.stroke();
      }
      c.lineWidth = 1.5;
      for (const r of [10, 22]) { c.beginPath(); c.arc(this.cracks.cx, this.cracks.cy, r, 0, Math.PI * 2); c.stroke(); }
    }

    c.drawImage(this.base, 0, 0, W, H);

    // radar detector LEDs with glow
    const colors = ['#3f3', '#3f3', '#3f3', '#ff3', '#ff3', '#fb3', '#f33', '#f33'];
    for (let i = 0; i < 8; i++) {
      const lit = i < s.radar && (!s.radarFlash || Math.floor(s.time * 8) % 2 === 0);
      if (lit) { c.shadowColor = colors[i]; c.shadowBlur = 6; }
      c.fillStyle = lit ? colors[i] : '#1e1e1e';
      roundRect(c, 73 + i * 10, 9, 7, 6, 1.5); c.fill();
      c.shadowBlur = 0;
    }

    // warning lamps & odometer inside the dials
    const tg = G.tach, sg = G.speedo;
    lamp(c, tg.x - 15, tg.y + 21, 'SHIFT', '#ffb000', !s.auto && s.rpm > this.car.redline - 300);
    lamp(c, tg.x + 15, tg.y + 21, 'BOOST', '#40ff60', s.throttle && s.rpm > 3500);
    lamp(c, sg.x - 15, sg.y + 31, 'OIL', '#ff3030', s.mode === 'crash');
    lamp(c, sg.x + 15, sg.y + 31, 'BRAKE', '#ff3030', s.brake);
    c.fillStyle = '#000'; c.fillRect(sg.x - 19, sg.y + 14, 38, 9);
    c.fillStyle = '#e8e8e8'; c.font = MONO(8); c.textAlign = 'center';
    c.fillText(String(Math.floor(s.odo * 10)).padStart(6, '0'), sg.x, sg.y + 21.5);

    // needles
    needle(c, G.tach, Math.min(s.rpm / 1000, T.tachMax + 0.2) / T.tachMax, 0.88);
    needle(c, G.speedo, Math.min(s.mph * KMH_PER_MPH, T.speedMax + 5) / T.speedMax, 0.88);
    needle(c, G.oilP, Math.min(1, s.rpm / 7000) * 0.7 + 0.15, 0.78);
    const g = G.oilGas;
    pointer(c, g, Math.PI * (1.15 + 0.7 * s.oilTemp), g.r * 0.75, '#ff5a1a');
    pointer(c, g, Math.PI * (0.85 - 0.7 * s.fuel), g.r * 0.75, '#ff5a1a');
    const d = new Date(), cl = G.clock;
    pointer(c, cl, ((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2 - Math.PI / 2, cl.r * 0.5, T.numerals, 2);
    pointer(c, cl, (d.getMinutes() / 60) * Math.PI * 2 - Math.PI / 2, cl.r * 0.75, T.numerals, 1.5);
    pointer(c, cl, (d.getSeconds() / 60) * Math.PI * 2 - Math.PI / 2, cl.r * 0.8, '#ff5a1a', 0.8);
    for (const k of Object.values(G)) glint(c, k);

    // gear knob in its leather boot, eased between gates
    const tgt = GEAR_POS[s.gear];
    this.knob[0] += (tgt[0] - this.knob[0]) * 0.35;
    this.knob[1] += (tgt[1] - this.knob[1]) * 0.35;
    const [kx, ky] = this.knob;
    let gr = c.createRadialGradient(606, 360, 4, 606, 360, 34);
    gr.addColorStop(0, '#2a2622'); gr.addColorStop(1, 'rgba(10,10,10,0)');
    c.fillStyle = gr; c.beginPath(); c.ellipse(606, 360, 30, 30, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#1a1714'; c.lineWidth = 5; c.beginPath(); c.moveTo(606, 375); c.lineTo(kx, ky + 4); c.stroke();
    gr = c.createRadialGradient(kx - 3, ky - 3, 1, kx, ky, 9);
    gr.addColorStop(0, '#9a9a9a'); gr.addColorStop(0.5, '#2c2c2c'); gr.addColorStop(1, '#080808');
    c.fillStyle = gr; c.beginPath(); c.arc(kx, ky, 8, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ddd'; c.font = FONT(7); c.textAlign = 'center'; c.fillText(String(s.gear), kx, ky + 2.5);
    c.fillStyle = s.auto ? '#7cff5a' : '#ffb340'; c.font = FONT(7);
    c.fillText(s.auto ? 'AUTO' : 'MANUAL', 606, 396);

    this.drawWheel(c, s.steer * 0.55);

    // left plaque
    c.textAlign = 'left'; c.font = FONT(8); c.fillStyle = '#bbb';
    c.fillText('CARS', 14, 300);
    for (let i = 0; i < 5; i++) { c.fillStyle = i < s.lives ? '#e0302a' : '#3a1515'; roundRect(c, 14 + i * 12, 304, 9, 5, 1.5); c.fill(); }
    c.fillStyle = '#bbb'; c.fillText(`TICKETS ${s.tickets}`, 14, 322);
    c.fillStyle = s.fines ? '#ffb340' : '#666'; c.fillText(`FINES $${s.fines}`, 14, 333);

    // LCD
    c.fillStyle = '#7cff5a'; c.font = MONO(10); c.textAlign = 'center';
    c.shadowColor = '#7cff5a'; c.shadowBlur = 3;
    const km = Math.max(0, s.distLeft / 1000).toFixed(2);
    c.fillText(`STG ${s.stage}  GAS ${km}KM  ${fmtTime(s.stageTime)}`, 304, 393);
    c.shadowBlur = 0;

    if (s.ticket) drawTicket(c, s.ticket);

    if (s.message) {
      c.textAlign = 'center';
      c.font = FONT(26); c.lineWidth = 4; c.strokeStyle = '#000'; c.lineJoin = 'round';
      c.strokeText(s.message, 320, 112);
      c.fillStyle = '#ffd400'; c.fillText(s.message, 320, 112);
      if (s.sub) {
        c.font = FONT(13); c.lineWidth = 3;
        c.strokeText(s.sub, 320, 134);
        c.fillStyle = '#fff'; c.fillText(s.sub, 320, 134);
      }
    }
    if (s.mode === 'paused') {
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(0, 0, W, H);
      c.font = FONT(26); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText('PAUSED', 320, 160);
    }
  }

  drawWheel(c, rot) {
    const { x, y, r } = WHEEL;
    // spokes become visible as the wheel turns
    for (const base of [Math.PI, 0]) {
      const a = base + rot;
      const ex = x + Math.cos(a) * r, ey = y + Math.sin(a) * r;
      if (ey > H + 20) continue;
      const nx = -Math.sin(a), ny = Math.cos(a);
      c.beginPath();
      c.moveTo(x + nx * 26, y + ny * 26); c.lineTo(ex + nx * 18, ey + ny * 18);
      c.lineTo(ex - nx * 18, ey - ny * 18); c.lineTo(x - nx * 26, y - ny * 26); c.closePath();
      const gr = c.createLinearGradient(x + nx * 26, y + ny * 26, x - nx * 26, y - ny * 26);
      gr.addColorStop(0, '#1a1a1a'); gr.addColorStop(0.5, '#3a3a3a'); gr.addColorStop(1, '#141414');
      c.fillStyle = gr; c.fill();
    }
    // rim as a shaded tube
    const arc = (rr, w, col, a0 = Math.PI, a1 = Math.PI * 2) => {
      c.lineWidth = w; c.strokeStyle = col; c.beginPath(); c.arc(x, y, rr, a0, a1); c.stroke();
    };
    arc(r, 30, '#0d0d0d');
    arc(r, 26, '#1f1f1f');
    arc(r + 4, 14, '#2b2b2b');
    arc(r + 7, 6, '#3a3a3a');
    arc(r + 9, 1.5, '#545454');
    // thumb grips at ten and two
    for (const off of [-1.0, 1.0]) {
      const a = -Math.PI / 2 + rot + off;
      arc(r, 34, '#151515', a - 0.09, a + 0.09);
      arc(r + 5, 12, '#2e2e2e', a - 0.085, a + 0.085);
    }
    // stitching
    c.setLineDash([2, 3]); c.lineDashOffset = -rot * r;
    arc(r - 8, 0.8, T.stitch);
    c.setLineDash([]);
    // centre marker
    const top = -Math.PI / 2 + rot;
    arc(r, 26, T.rimAccent, top - 0.018, top + 0.018);
    // gloved hands
    this.drawHand(c, -Math.PI / 2 + rot - 1.0, -1);
    this.drawHand(c, -Math.PI / 2 + rot + 1.0, 1);
  }

  drawHand(c, a, side) {
    const { x, y, r } = WHEEL;
    const hx = x + Math.cos(a) * r, hy = y + Math.sin(a) * r;
    // forearm in a dark jacket sleeve, running off the bottom of the screen
    const ax = x + side * 230, ay = H + 40;
    const dx = ax - hx, dy = ay - hy, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
    c.beginPath();
    c.moveTo(hx + nx * 13, hy + ny * 13); c.lineTo(ax + nx * 30, ay + ny * 30);
    c.lineTo(ax - nx * 30, ay - ny * 30); c.lineTo(hx - nx * 13, hy - ny * 13); c.closePath();
    let gr = c.createLinearGradient(hx + nx * 20, hy + ny * 20, hx - nx * 20, hy - ny * 20);
    gr.addColorStop(0, T.sleeve[0]); gr.addColorStop(0.45, T.sleeve[1]); gr.addColorStop(1, T.sleeve[2]);
    c.fillStyle = gr; c.fill();
    // cuff
    const cx = hx + (dx / len) * 22, cy = hy + (dy / len) * 22;
    c.save(); c.translate(cx, cy); c.rotate(Math.atan2(dy, dx));
    c.fillStyle = '#0f0f0f'; roundRect(c, -5, -14, 10, 28, 3); c.fill();
    c.restore();

    // glove gripping the rim
    c.save();
    c.translate(hx, hy);
    c.rotate(a + Math.PI / 2); // x axis runs along the rim, -y points away from the wheel centre
    gr = c.createLinearGradient(0, -16, 0, 16);
    gr.addColorStop(0, T.glove[1]); gr.addColorStop(0.5, T.glove[2]); gr.addColorStop(1, T.glove[3]);
    c.fillStyle = gr;
    c.beginPath(); c.ellipse(0, 4, 19, 15, 0, 0, Math.PI * 2); c.fill();
    // knuckles / fingers wrapped over the top of the rim
    for (let i = 0; i < 4; i++) {
      const fx = -12 + i * 8;
      gr = c.createLinearGradient(0, -14, 0, -2);
      gr.addColorStop(0, T.glove[0]); gr.addColorStop(1, T.glove[2]);
      c.fillStyle = gr;
      roundRect(c, fx - 3.6, -14, 7.2, 13, 3.5); c.fill();
      c.strokeStyle = 'rgba(20,10,5,0.6)'; c.lineWidth = 0.8; c.stroke();
    }
    // thumb along the rim
    c.fillStyle = T.glove[2];
    c.beginPath(); c.ellipse(side * -15, 10, 10, 5, side * -0.5, 0, Math.PI * 2); c.fill();
    // seam & vent holes on the back of the glove
    c.strokeStyle = 'rgba(25,12,5,0.7)'; c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(-12, 3); c.quadraticCurveTo(0, 8, 12, 3); c.stroke();
    c.fillStyle = 'rgba(20,10,5,0.8)';
    for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(-4 + i * 4, 11, 1, 0, Math.PI * 2); c.fill(); }
    c.restore();
  }
}

export function fmtTime(t) {
  const m = Math.floor(t / 60), sec = t - m * 60;
  return `${String(m).padStart(2, '0')}:${sec.toFixed(1).padStart(4, '0')}`;
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function disc(c, g) {
  // chrome bezel
  let gr = c.createLinearGradient(g.x - g.r, g.y - g.r, g.x + g.r, g.y + g.r);
  gr.addColorStop(0, '#f4f4f4'); gr.addColorStop(0.35, '#9a9a9a'); gr.addColorStop(0.6, '#555'); gr.addColorStop(1, '#bbb');
  c.fillStyle = gr; c.beginPath(); c.arc(g.x, g.y, g.r + 4, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#111'; c.beginPath(); c.arc(g.x, g.y, g.r + 1.5, 0, Math.PI * 2); c.fill();
  gr = c.createRadialGradient(g.x, g.y - g.r * 0.2, g.r * 0.1, g.x, g.y, g.r);
  gr.addColorStop(0, T.face[0]); gr.addColorStop(1, T.face[1]);
  c.fillStyle = gr; c.beginPath(); c.arc(g.x, g.y, g.r, 0, Math.PI * 2); c.fill();
}
function tick(c, g, a, r0, r1) {
  c.beginPath();
  c.moveTo(g.x + Math.cos(a) * r0, g.y + Math.sin(a) * r0);
  c.lineTo(g.x + Math.cos(a) * r1, g.y + Math.sin(a) * r1);
  c.stroke();
}
function face(c, g, min, max, major, minor, label, red, unit) {
  disc(c, g);
  if (red != null) {
    c.strokeStyle = '#d42020'; c.lineWidth = 4;
    c.beginPath(); c.arc(g.x, g.y, g.r - 3, A0 + ((red - min) / (max - min)) * SWEEP, A0 + SWEEP); c.stroke();
  }
  c.strokeStyle = T.numerals;
  for (let v = min; v <= max + 1e-6; v += minor) {
    const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
    c.lineWidth = isMajor ? 1.8 : 0.8;
    tick(c, g, A0 + ((v - min) / (max - min)) * SWEEP, g.r - (isMajor ? 7 : 4), g.r - 1);
  }
  c.fillStyle = T.numerals; c.textAlign = 'center';
  c.font = FONT(g.r > 35 ? 8 : 6.5);
  for (let v = min; v <= max; v += major) {
    const a = A0 + ((v - min) / (max - min)) * SWEEP, rr = g.r - (g.r > 35 ? 15 : 12);
    c.fillText(label(v), g.x + Math.cos(a) * rr, g.y + Math.sin(a) * rr + 3);
  }
  c.font = FONT(5); c.fillStyle = '#9a9a9a';
  c.fillText(unit, g.x, g.y - g.r * 0.32);
}
function clockFace(c, g) {
  disc(c, g);
  c.strokeStyle = T.numerals;
  for (let i = 0; i < 60; i++) {
    const big = i % 5 === 0;
    c.lineWidth = big ? 1.5 : 0.5;
    tick(c, g, (i / 60) * Math.PI * 2, g.r - (big ? 6 : 3), g.r - 1);
  }
  c.fillStyle = '#9a9a9a'; c.font = FONT(5); c.textAlign = 'center'; c.fillText('QUARTZ', g.x, g.y + 12);
}
function needle(c, g, frac, len) {
  pointer(c, g, A0 + Math.max(0, frac) * SWEEP, g.r * len, T.needle, 2.2);
}
function pointer(c, g, a, len, color, w = 2) {
  const ex = g.x + Math.cos(a) * len, ey = g.y + Math.sin(a) * len;
  c.lineCap = 'round';
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = w + 0.5;
  c.beginPath(); c.moveTo(g.x + 1.5, g.y + 2); c.lineTo(ex + 1.5, ey + 2); c.stroke();
  c.strokeStyle = color; c.lineWidth = w;
  c.beginPath(); c.moveTo(g.x - Math.cos(a) * 5, g.y - Math.sin(a) * 5); c.lineTo(ex, ey); c.stroke();
  const gr = c.createRadialGradient(g.x - 1, g.y - 1, 0, g.x, g.y, 4);
  gr.addColorStop(0, '#ddd'); gr.addColorStop(1, '#222');
  c.fillStyle = gr; c.beginPath(); c.arc(g.x, g.y, 3.5, 0, Math.PI * 2); c.fill();
  c.lineCap = 'butt';
}
function glint(c, g) {
  c.save();
  c.beginPath(); c.arc(g.x, g.y, g.r, 0, Math.PI * 2); c.clip();
  const gr = c.createLinearGradient(g.x - g.r, g.y - g.r, g.x, g.y);
  gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gr;
  c.beginPath(); c.arc(g.x - g.r * 0.25, g.y - g.r * 0.35, g.r * 0.85, Math.PI * 0.9, Math.PI * 1.9); c.fill();
  c.restore();
}
function lamp(c, x, y, label, color, on) {
  c.fillStyle = on ? color : '#1a1a1a';
  if (on) { c.shadowColor = color; c.shadowBlur = 6; }
  roundRect(c, x - 10, y - 4, 20, 8, 2); c.fill();
  c.shadowBlur = 0;
  c.fillStyle = on ? '#000' : '#3a3a3a'; c.font = FONT(4.5); c.textAlign = 'center';
  c.fillText(label, x, y + 1.7);
}

function drawTicket(c, t) {
  const x = 70, y = 34, w = 210, h = 222;
  c.save();
  c.translate(x + w / 2, y + h / 2); c.rotate(-0.025); c.translate(-(x + w / 2), -(y + h / 2));
  c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 10; c.shadowOffsetY = 4;
  c.fillStyle = '#6aa4f7'; c.fillRect(x, y, w, h);
  c.shadowColor = 'transparent';
  c.strokeStyle = '#1f3f8a'; c.lineWidth = 2; c.strokeRect(x + 4, y + 4, w - 8, h - 8);
  c.fillStyle = '#0d1f55'; c.textAlign = 'center'; c.font = FONT(15);
  c.fillText('SPEEDING TICKET', x + w / 2, y + 24);
  c.fillRect(x + 10, y + 30, w - 20, 2);
  c.textAlign = 'left'; c.font = FONT(9);
  const rows = [
    ['NAME', t.name], ['PLATE', t.plate], ['VEHICLE', t.vehicle],
    ['SPEED', `${t.speed} KM/H`], ['ZONE', `${SPEED_LIMIT_KMH} KM/H`], ['FINE', `$${t.fine}`],
  ];
  rows.forEach(([k, v], i) => {
    const ry = y + 48 + i * 19;
    c.fillStyle = '#1f3f8a'; c.font = FONT(8); c.fillText(k, x + 12, ry);
    c.fillStyle = '#081440'; c.font = MONO(10); c.fillText(v, x + 72, ry);
    c.fillStyle = '#3d6fd0'; c.fillRect(x + 70, ry + 3, w - 82, 1);
  });
  c.strokeStyle = '#081440'; c.lineWidth = 1.3;
  c.beginPath(); c.moveTo(x + 72, y + 178);
  for (let i = 0; i < 9; i++) c.quadraticCurveTo(x + 78 + i * 12, y + 168 + (i % 2) * 16, x + 84 + i * 12, y + 178);
  c.stroke();
  c.fillStyle = '#1f3f8a'; c.font = FONT(8); c.fillText('OFFICER', x + 12, y + 180);
  c.fillStyle = '#081440'; c.textAlign = 'center'; c.font = FONT(9);
  c.fillText('PRESS ENTER TO SIGN', x + w / 2, y + h - 14);
  c.restore();
}
