// Cockpit overlay. Logical coordinates are 640x400; the canvas is drawn at 2x for crisp detail.
import { KMH_PER_MPH, SPEED_LIMIT_KMH } from './physics.js';
import { MENU } from './food.js';

export const W = 640, H = 400, SCALE = 2;
export const MIRROR = { x: 460, y: 24, w: 140, h: 38 }; // top-left origin, logical pixels
const MIRROR_OPEN = { x: 492, y: 236, w: 118, h: 32 };  // open-wheel car: a wing mirror on the right sidepod
const MINI = { x: 100, y: 100, r: 58, range: 2000 };     // always-on mini map: centre, radius, metres to the rim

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

  // Each car has its own instrument scales and trim colours.
  setCar(car) {
    this.car = car;
    T = car.cockpit;
    this.mirror = T.open ? MIRROR_OPEN : MIRROR;
    this.radar = T.open ? { x: 12, y: 296 } : { x: 64, y: 2 };
    this.plaque = T.open ? { x: 8, y: 340 } : { x: 8, y: 288 };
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
    if (T.open) { this.drawStaticOpen(c); return; }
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

    this.drawRadarUnit(c);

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

    this.drawPlaque(c);

    // trip computer LCD
    roundRect(c, 194, 381, 220, 17, 3);
    c.fillStyle = '#0c1c09'; c.fill(); c.strokeStyle = '#5a5a5a'; c.stroke();
  }

  drawRadarUnit(c) {
    const { x, y } = this.radar;
    roundRect(c, x, y, 100, 21, 4);
    const gr = c.createLinearGradient(0, y, 0, y + 21);
    gr.addColorStop(0, '#2b2b2b'); gr.addColorStop(1, '#090909');
    c.fillStyle = gr; c.fill();
    c.strokeStyle = '#4a4a4a'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#050505'; c.fillRect(x + 7, y + 5, 82, 10);
    c.fillStyle = '#8a8a8a'; c.font = FONT(4.5); c.textAlign = 'left'; c.fillText('RADAR', x + 80, y + 19);
  }

  // left instrument plaque (cars / tickets)
  drawPlaque(c) {
    const { x, y } = this.plaque;
    roundRect(c, x, y, 74, 50, 4);
    c.fillStyle = '#0d0d0d'; c.fill(); c.strokeStyle = '#4a4a4a'; c.lineWidth = 1; c.stroke();
  }

  // Open-wheel single-seater: no roof, glass or dashboard - just the cockpit sides, a wing mirror,
  // and (drawn per frame) a small racing wheel. The nose and front wheels in view are real 3D.
  drawStaticOpen(c) {
    const weave = document.createElement('canvas');
    weave.width = weave.height = 8;
    const wc = weave.getContext('2d');
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      wc.fillStyle = (i + j) % 2 ? '#1c1d20' : '#2a2c31';
      wc.fillRect(i * 2, j * 2, 2, 2);
    }
    const carbon = c.createPattern(weave, 'repeat');
    for (const side of [0, 1]) {
      c.save();
      if (side) { c.translate(W, 0); c.scale(-1, 1); }
      // cockpit side: rises from the bottom corner, with a padded rim in the team colour
      const wall = () => { c.beginPath(); c.moveTo(0, 256); c.quadraticCurveTo(118, 284, 186, H); c.lineTo(0, H); c.closePath(); };
      wall(); c.fillStyle = carbon; c.fill();
      let gr = c.createLinearGradient(0, 236, 120, 400);
      gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(0.35, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
      wall(); c.fillStyle = gr; c.fill();
      c.strokeStyle = T.sleeve[2]; c.lineWidth = 6; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-4, 258); c.quadraticCurveTo(116, 286, 182, H + 4); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.2)'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(-4, 255.5); c.quadraticCurveTo(116, 283.5, 182, H + 1); c.stroke();
      c.restore();
    }
    // wing mirror on a stalk from the right sidepod
    const m = this.mirror;
    c.strokeStyle = '#141414'; c.lineWidth = 6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(m.x + m.w * 0.55, m.y + m.h + 2); c.lineTo(m.x + m.w * 0.45, 286); c.stroke();
    roundRect(c, m.x - 5, m.y - 5, m.w + 10, m.h + 10, 9);
    c.fillStyle = carbon; c.fill();
    c.strokeStyle = T.sleeve[0]; c.lineWidth = 1.5; c.stroke();
    c.save();
    roundRect(c, m.x, m.y, m.w, m.h, 5);
    c.globalCompositeOperation = 'destination-out'; c.fill();
    c.restore();
    this.drawRadarUnit(c);
    this.drawPlaque(c);
  }

  // ------------------------------------------------------------ per frame
  draw(s) {
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W * SCALE, H * SCALE);
    if (s.mode === 'title') return;
    c.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    if (s.pump?.outside) {
      drawPump(c, s.pump, s.time);
      this.drawMessage(c, s);
      fadeOver(c, s.pump.fade);
      return;
    }
    if (s.diner?.outside) {
      drawDiner(c, s.diner, s.time);
      this.drawMessage(c, s);
      fadeOver(c, s.diner.fade);
      return;
    }
    // hunger darkens the edges of your vision
    if (s.hunger?.vignette > 0) {
      const v = s.hunger.vignette * (0.85 + 0.15 * Math.sin(s.time * 2.2));
      const gr = c.createRadialGradient(320, 170, 120, 320, 170, 420);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(10,0,0,${0.7 * v})`);
      c.fillStyle = gr; c.fillRect(0, 0, W, H);
    }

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
      roundRect(c, this.radar.x + 9 + i * 10, this.radar.y + 7, 7, 6, 1.5); c.fill();
      c.shadowBlur = 0;
    }
    const lowFuel = s.fuel < 0.2, blink = Math.floor(s.time * (s.fuel < 0.08 ? 5 : 2)) % 2 === 0;
    if (T.open) this.drawOpenInstruments(c, s, lowFuel && blink);
    else this.drawGauges(c, s, lowFuel && blink);
    this.drawPlaqueText(c, s);
    if (s.mini && !s.map) drawMini(c, s.mini, s.time);
    if (s.limit && !s.map) this.drawLimit(c, s);
    if (s.map) drawMap(c, s.map, s.time);
    if (s.ticket) drawTicket(c, s.ticket);
    if (s.hunger?.faint > 0) fadeOver(c, s.hunger.faint); // fainting with hunger
    this.drawMessage(c, s);
    if (s.mode === 'paused') {
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(0, 0, W, H);
      c.font = FONT(26); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText('PAUSED', 320, 160);
    }
    if (s.pump) fadeOver(c, s.pump.fade);
    if (s.diner) fadeOver(c, s.diner.fade);
  }

  drawGauges(c, s, fuelLamp) {

    // warning lamps & odometer inside the dials
    const tg = G.tach, sg = G.speedo;
    lamp(c, G.oilGas.x, G.oilGas.y + 36, 'FUEL', '#ffb000', fuelLamp);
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

    // LCD (the open road supplies its own text plus a direction arrow to the destination)
    c.fillStyle = '#7cff5a'; c.textAlign = 'center';
    c.shadowColor = '#7cff5a'; c.shadowBlur = 3;
    if (s.lcd) {
      c.font = MONO(8);
      c.fillText(s.lcd, s.nav != null ? 312 : 304, 392.5);
    } else {
      c.font = MONO(10);
      const km = Math.max(0, s.distLeft / 1000).toFixed(2);
      c.fillText(`STG ${s.stage}  GAS ${km}KM  ${fmtTime(s.stageTime)}`, 304, 393);
    }
    if (s.nav != null) {
      c.save();
      c.translate(204, 389.5); c.rotate(s.nav);
      c.beginPath(); c.moveTo(0, -6); c.lineTo(4.5, 4.5); c.lineTo(0, 2); c.lineTo(-4.5, 4.5); c.closePath();
      c.fill();
      c.restore();
    }
    c.shadowBlur = 0;
  }

  // The posted limit as a little road sign under the mini map. It pulses when the limit changes
  // and its border flashes red while you're over it.
  drawLimit(c, s) {
    if (s.limit !== this.limitShown) { if (this.limitShown) this.limitAt = s.time; this.limitShown = s.limit; }
    const age = s.time - (this.limitAt ?? -9), pulse = age < 1.6 ? 1 + 0.35 * Math.sin(Math.min(1, age / 1.6) * Math.PI) : 1;
    const over = s.mph * KMH_PER_MPH > s.limit + 2, flash = over && Math.floor(s.time * 4) % 2 === 0;
    const w = 28, h = 36, x = 176, y = 152;
    c.save();
    c.translate(x, y); c.scale(pulse, pulse);
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 4; c.shadowOffsetY = 1;
    roundRect(c, -w / 2, -h / 2, w, h, 3); c.fillStyle = '#fafafa'; c.fill();
    c.shadowColor = 'transparent';
    roundRect(c, -w / 2 + 2, -h / 2 + 2, w - 4, h - 4, 2);
    c.strokeStyle = flash ? '#e0201a' : '#111'; c.lineWidth = flash ? 2.4 : 1.2; c.stroke();
    c.fillStyle = '#111'; c.textAlign = 'center';
    c.font = FONT(4.6); c.fillText('SPEED', 0, -h / 2 + 8.5); c.fillText('LIMIT', 0, -h / 2 + 13.5);
    c.font = FONT(s.limit > 99 ? 11 : 13); c.fillText(String(s.limit), 0, 7.5);
    c.font = FONT(4); c.fillText('km/h', 0, h / 2 - 4);
    c.restore();
  }

  drawPlaqueText(c, s) {
    const { x, y } = this.plaque;
    c.textAlign = 'left'; c.font = FONT(8); c.fillStyle = '#bbb';
    c.fillText('CARS', x + 6, y + 11);
    for (let i = 0; i < 5; i++) { c.fillStyle = i < s.lives ? '#e0302a' : '#3a1515'; roundRect(c, x + 31 + i * 8, y + 5.5, 6, 5, 1.5); c.fill(); }
    c.fillStyle = '#bbb'; c.fillText(`TICKETS ${s.tickets}`, x + 6, y + 23);
    c.fillStyle = s.fines ? '#ffb340' : '#666'; c.fillText(`FINES $${s.fines}`, x + 6, y + 34);
    // how full you are: green, then amber when hungry, flashing red when starving
    const f = Math.max(0, Math.min(1, s.food ?? 1)), flash = f < 0.1 && Math.floor(s.time * 3) % 2 === 0;
    c.fillStyle = f < 0.3 ? '#ffb340' : '#bbb'; c.fillText('FOOD', x + 6, y + 45);
    roundRect(c, x + 31, y + 39, 37, 6, 2); c.fillStyle = '#1e1e1e'; c.fill();
    c.fillStyle = flash ? '#5a1010' : f < 0.1 ? '#ff3030' : f < 0.3 ? '#ffb000' : '#3fbf4a';
    c.fillRect(x + 32, y + 40, 35 * f, 4);
  }

  // Racing wheel: shift lights, a display with gear, speed, fuel and the trip computer line.
  drawOpenInstruments(c, s, fuelLamp) {
    const kmh = Math.round(s.mph * KMH_PER_MPH), rot = s.steer * 0.5;
    const cx = 320, cy = 368;
    // steering column rising out of the footwell
    c.beginPath(); c.moveTo(cx - 13, H + 2); c.lineTo(cx - 8, cy); c.lineTo(cx + 8, cy); c.lineTo(cx + 13, H + 2); c.closePath();
    const col = c.createLinearGradient(cx - 13, 0, cx + 13, 0);
    col.addColorStop(0, '#0c0c0c'); col.addColorStop(0.5, '#33363b'); col.addColorStop(1, '#0c0c0c');
    c.fillStyle = col; c.fill();
    c.save();
    c.translate(cx, cy); c.rotate(rot);
    // paddles behind, grips, carbon face plate
    c.fillStyle = '#111';
    for (const sd of [-1, 1]) { roundRect(c, sd > 0 ? 60 : -96, -50, 36, 16, 5); c.fill(); }
    let gr = c.createLinearGradient(0, -40, 0, 40);
    gr.addColorStop(0, '#2a2a2a'); gr.addColorStop(1, '#0c0c0c');
    for (const sd of [-1, 1]) { roundRect(c, sd > 0 ? 86 : -130, -34, 44, 80, 18); c.fillStyle = gr; c.fill(); }
    roundRect(c, -92, -40, 184, 78, 16);
    gr = c.createLinearGradient(0, -40, 0, 38);
    gr.addColorStop(0, '#2c2e33'); gr.addColorStop(1, '#101114');
    c.fillStyle = gr; c.fill();
    c.strokeStyle = T.rimAccent; c.lineWidth = 1.2; c.stroke();
    // shift lights: green, red, then blue at the limiter
    const frac = Math.max(0, (s.rpm - this.car.redline * 0.55) / (this.car.redline * 0.45));
    const lit = Math.round(Math.min(1, frac) * 15), flash = s.rpm > this.car.redline - 150 && Math.floor(s.time * 12) % 2 === 0;
    for (let i = 0; i < 15; i++) {
      const col = i < 5 ? '#3f3' : i < 10 ? '#f33' : '#39f';
      const on = flash || i < lit;
      if (on) { c.shadowColor = col; c.shadowBlur = 5; }
      c.fillStyle = on ? col : '#202226';
      c.beginPath(); c.arc(-56 + i * 8, -32, 2.6, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;
    }
    // display
    roundRect(c, -58, -25, 116, 50, 4);
    c.fillStyle = '#05080a'; c.fill(); c.strokeStyle = '#3a3a3a'; c.lineWidth = 1; c.stroke();
    c.textAlign = 'center';
    c.fillStyle = '#fff'; c.font = FONT(26); c.fillText(String(s.gear), 0, 8);
    if (s.auto) { c.font = FONT(6); c.fillStyle = '#7cff5a'; c.fillText('AUTO', 0, 15); }
    c.font = MONO(11); c.fillStyle = '#ffd400'; c.fillText(String(kmh), -36, -4);
    c.font = FONT(5); c.fillStyle = '#999'; c.fillText('KM/H', -36, 3);
    c.fillText('FUEL', 36, 3);
    roundRect(c, 22, -14, 28, 7, 2); c.fillStyle = '#1a1a1a'; c.fill();
    c.fillStyle = s.fuel < 0.08 ? '#ff3030' : s.fuel < 0.2 ? '#ffb000' : '#3f3';
    c.fillRect(23, -13, 26 * Math.max(0, Math.min(1, s.fuel)), 5);
    if (fuelLamp) { c.fillStyle = '#ffb000'; c.shadowColor = '#ffb000'; c.shadowBlur = 6; c.beginPath(); c.arc(36, -20, 2.2, 0, Math.PI * 2); c.fill(); c.shadowBlur = 0; }
    c.fillStyle = '#7cff5a'; c.font = MONO(5.6);
    const lcd = s.lcd || `STG ${s.stage}  GAS ${Math.max(0, s.distLeft / 1000).toFixed(2)}KM  ${fmtTime(s.stageTime)}`;
    c.fillText(lcd.replace(/  +/g, ' '), s.nav != null ? 5 : 0, 21);
    if (s.nav != null) {
      c.save(); c.translate(-51, 18.5); c.rotate(s.nav);
      c.beginPath(); c.moveTo(0, -3.5); c.lineTo(2.8, 2.8); c.lineTo(0, 1.2); c.lineTo(-2.8, 2.8); c.closePath(); c.fill();
      c.restore();
    }
    // rotary switches and buttons
    for (const [x, y, col] of [[-74, -14, '#888'], [-74, 12, '#888'], [74, -14, '#888'], [74, 12, '#888'], [-34, 31, '#e53935'], [-12, 31, '#fdd835'], [12, 31, '#43a047'], [34, 31, '#1e88e5']]) {
      gr = c.createRadialGradient(x - 1, y - 1, 0.5, x, y, 5);
      gr.addColorStop(0, '#fff'); gr.addColorStop(0.3, col); gr.addColorStop(1, '#111');
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, col === '#888' ? 5.5 : 3.6, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  drawMessage(c, s) {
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
  c.fillText(t.title || 'SPEEDING TICKET', x + w / 2, y + 24);
  c.fillRect(x + 10, y + 30, w - 20, 2);
  c.textAlign = 'left'; c.font = FONT(9);
  const rows = [
    ['NAME', t.name], ['PLATE', t.plate], ['VEHICLE', t.vehicle],
    ...(t.offence ? [['OFFENCE', t.offence]] : []),
    ['SPEED', `${t.speed} KM/H`], ['ZONE', `${t.zone ?? SPEED_LIMIT_KMH} KM/H`], ['FINE', `$${t.fine}`],
  ];
  const gap = rows.length > 6 ? 17 : 19;
  rows.forEach(([k, v], i) => {
    const ry = y + 48 + i * gap;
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

// North-up road map of the surroundings (open road, N key).
const MAP = { x: 150, y: 22, w: 340, h: 238 };
const ROAD_STYLE = { highway: ['#ffcf3a', 2.2], country: ['#e9e4d6', 1.1], mountain: ['#ff9a4a', 1.1] };
function drawMap(c, m, time) {
  const { x, y, w, h } = MAP, cx = x + w / 2, cy = y + h / 2, k = (h / 2 - 8) / 4000; // 4 km to the top edge
  const sx = (wx) => cx + (wx - m.x) * k, sy = (wz) => cy + (wz - m.z) * k;
  c.save();
  roundRect(c, x, y, w, h, 6);
  c.fillStyle = 'rgba(12,28,18,0.9)'; c.fill();
  c.strokeStyle = '#ffd400'; c.lineWidth = 2; c.stroke();
  roundRect(c, x + 2, y + 2, w - 4, h - 4, 5); c.clip();
  c.strokeStyle = 'rgba(255,255,255,0.06)'; c.lineWidth = 1;
  for (let gx = Math.ceil((m.x - 6000) / 1000) * 1000; gx < m.x + 6000; gx += 1000) { c.beginPath(); c.moveTo(sx(gx), y); c.lineTo(sx(gx), y + h); c.stroke(); }
  for (let gz = Math.ceil((m.z - 5000) / 1000) * 1000; gz < m.z + 5000; gz += 1000) { c.beginPath(); c.moveTo(x, sy(gz)); c.lineTo(x + w, sy(gz)); c.stroke(); }
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const type of ['mountain', 'country', 'highway']) {
    const [col, lw] = ROAD_STYLE[type];
    c.strokeStyle = col; c.lineWidth = lw;
    c.beginPath();
    for (const r of m.roads) {
      if (r.type !== type) continue;
      const p = r.pts;
      c.moveTo(sx(p[0]), sy(p[1]));
      for (let i = 2; i < p.length; i += 2) c.lineTo(sx(p[i]), sy(p[i + 1]));
    }
    c.stroke();
  }
  for (const t of m.towns || []) townMark(c, sx(t.x), sy(t.z), t.name, 7);
  for (const g of m.gas || []) gasIcon(c, sx(g.x), sy(g.z), 4.5);
  for (const cop of m.cops) {
    c.fillStyle = cop.chase ? (Math.floor(time * 6) % 2 ? '#ff3030' : '#3060ff') : '#4a7dff';
    c.beginPath(); c.arc(sx(cop.x), sy(cop.z), cop.chase ? 3.5 : 2.5, 0, Math.PI * 2); c.fill();
  }
  // destination (pinned to the border when it is off the map)
  let dx = sx(m.dest.x) - cx, dy = sy(m.dest.z) - cy;
  const f = Math.max(Math.abs(dx) / (w / 2 - 12), Math.abs(dy) / (h / 2 - 12), 1);
  dx /= f; dy /= f;
  const pulse = 4 + Math.sin(time * 5) * 1.5;
  c.fillStyle = '#59ff7a'; c.strokeStyle = '#0a2a10'; c.lineWidth = 1.5;
  c.beginPath(); c.arc(cx + dx, cy + dy, pulse, 0, Math.PI * 2); c.fill(); c.stroke();
  c.font = FONT(8); c.textAlign = dx > w / 4 ? 'right' : 'left';
  c.fillStyle = '#59ff7a'; c.fillText(m.dest.name, cx + dx + (dx > w / 4 ? -8 : 8), cy + dy + 3);
  // the player
  c.save();
  c.translate(cx, cy); c.rotate(m.yaw);
  c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2.5); c.lineTo(-5, 5); c.closePath(); c.fill(); c.stroke();
  c.restore();
  c.restore();
  c.font = FONT(9); c.textAlign = 'center'; c.fillStyle = '#ffd400';
  c.fillText('N', cx, y + 12);
  c.font = FONT(6); c.textAlign = 'left'; c.fillStyle = '#ccc';
  c.fillText('HIGHWAY', x + 18, y + h - 7); c.fillText('ROAD', x + 76, y + h - 7); c.fillText('PASS', x + 118, y + h - 7);
  for (const [i, t] of [[0, 'highway'], [1, 'country'], [2, 'mountain']]) {
    c.fillStyle = ROAD_STYLE[t][0]; c.fillRect(x + 8 + [0, 58, 100][i], y + h - 10, 8, 3);
  }
  gasIcon(c, x + 156, y + h - 8.5, 3.5);
  c.fillStyle = '#ccc'; c.fillText('GAS', x + 162, y + h - 7);
  c.textAlign = 'right'; c.fillStyle = '#999'; c.fillText('1 KM GRID   N = CLOSE', x + w - 8, y + h - 7);
}

// A little yellow fuel-pump sign.
function gasIcon(c, x, y, r) {
  c.fillStyle = '#ffd400'; c.strokeStyle = '#3a2a00'; c.lineWidth = 0.8;
  roundRect(c, x - r, y - r, r * 2, r * 2, r * 0.35); c.fill(); c.stroke();
  c.fillStyle = '#1a1a1a';
  c.fillRect(x - r * 0.55, y - r * 0.6, r * 0.7, r * 1.25);           // pump body
  c.fillStyle = '#ffd400'; c.fillRect(x - r * 0.42, y - r * 0.45, r * 0.44, r * 0.3); // its window
  c.strokeStyle = '#1a1a1a'; c.lineWidth = Math.max(0.6, r * 0.18);
  c.beginPath(); c.moveTo(x + r * 0.15, y - r * 0.2); c.lineTo(x + r * 0.55, y - r * 0.05); c.lineTo(x + r * 0.55, y + r * 0.45); c.stroke(); // hose
}

function townMark(c, x, y, name, px) {
  c.fillStyle = 'rgba(230,220,200,0.85)';
  for (const [dx, dy] of [[-2.5, -1.5], [1.5, -2], [-0.5, 1.5], [2.5, 1.2]]) c.fillRect(x + dx - 1.2, y + dy - 1.2, 2.4, 2.4);
  c.font = FONT(px); c.textAlign = 'center'; c.lineWidth = 2.5; c.strokeStyle = 'rgba(0,0,0,0.8)'; c.lineJoin = 'round';
  c.strokeText(name, x, y - 5); c.fillStyle = '#f2ead8'; c.fillText(name, x, y - 5);
}

// Always-on round mini map, turning with the car (straight ahead is up). Things beyond the rim
// that matter - the destination and the nearest gas station - are pinned to it.
function drawMini(c, m, time) {
  const { x: cx, y: cy, r, range } = MINI, k = (r - 3) / range;
  const ca = Math.cos(-m.yaw), sa = Math.sin(-m.yaw);
  const map = (wx, wz) => { const dx = (wx - m.x) * k, dz = (wz - m.z) * k; return [cx + dx * ca - dz * sa, cy + dx * sa + dz * ca]; };
  c.save();
  c.beginPath(); c.arc(cx, cy, r + 3, 0, Math.PI * 2);
  c.fillStyle = 'rgba(0,0,0,0.6)'; c.fill();
  c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fillStyle = 'rgba(14,32,20,0.82)'; c.fill();
  c.save();
  c.clip();
  c.lineCap = 'round'; c.lineJoin = 'round';
  const reach = range * 1.5;
  for (const type of ['mountain', 'country', 'highway']) {
    const [col, lw] = ROAD_STYLE[type];
    c.strokeStyle = col; c.lineWidth = lw * 1.1;
    c.beginPath();
    for (const rd of m.roads) {
      if (rd.type !== type) continue;
      const p = rd.pts;
      let drawing = false;
      for (let i = 0; i < p.length; i += 2) {
        const near = Math.abs(p[i] - m.x) < reach && Math.abs(p[i + 1] - m.z) < reach;
        if (!near) { drawing = false; continue; }
        const [px, py] = map(p[i], p[i + 1]);
        if (drawing) c.lineTo(px, py); else { c.moveTo(px, py); drawing = true; }
      }
    }
    c.stroke();
  }
  for (const t of m.towns || []) { const [tx, ty] = map(t.x, t.z); townMark(c, tx, ty, t.name, 5.5); }
  for (const g of m.gas || []) { const [gx, gy] = map(g.x, g.z); gasIcon(c, gx, gy, 3.6); }
  for (const cop of m.cops) {
    const [px, py] = map(cop.x, cop.z);
    c.fillStyle = cop.chase ? (Math.floor(time * 6) % 2 ? '#ff3030' : '#3060ff') : '#4a7dff';
    c.beginPath(); c.arc(px, py, cop.chase ? 3 : 2.2, 0, Math.PI * 2); c.fill();
  }
  c.restore();
  // pinned to the rim when off the map: the nearest gas (when fuel is low) and the destination
  const pin = (wx, wz, draw) => {
    let [px, py] = map(wx, wz);
    const dx = px - cx, dy = py - cy, d = Math.hypot(dx, dy);
    if (d > r - 5) { px = cx + (dx / d) * (r - 5); py = cy + (dy / d) * (r - 5); }
    draw(px, py, d > r - 5);
  };
  if (m.nearGas && m.low) pin(m.nearGas.x, m.nearGas.z, (px, py, out) => { if (out) gasIcon(c, px, py, 4 + Math.sin(time * 6)); });
  if (m.dest) pin(m.dest.x, m.dest.z, (px, py) => {
    c.fillStyle = '#59ff7a'; c.strokeStyle = '#0a2a10'; c.lineWidth = 1.2;
    c.beginPath(); c.arc(px, py, 3.5 + Math.sin(time * 5) * 1.2, 0, Math.PI * 2); c.fill(); c.stroke();
  });
  // the car, and a north marker that travels round the rim
  c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(cx, cy - 6); c.lineTo(cx + 4.2, cy + 4.5); c.lineTo(cx, cy + 2.2); c.lineTo(cx - 4.2, cy + 4.5); c.closePath(); c.fill(); c.stroke();
  const [nx, ny] = [cx + Math.sin(-m.yaw) * (r - 1), cy - Math.cos(-m.yaw) * (r - 1)];
  c.beginPath(); c.arc(nx, ny, 5, 0, Math.PI * 2); c.fillStyle = '#111'; c.fill();
  c.strokeStyle = '#ffd400'; c.lineWidth = 1; c.stroke();
  c.fillStyle = '#ffd400'; c.font = FONT(6); c.textAlign = 'center'; c.fillText('N', nx, ny + 2.2);
  c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2);
  c.strokeStyle = '#ffd400'; c.lineWidth = 1.5; c.stroke();
  c.restore();
}

function fadeOver(c, a) {
  if (a <= 0) return;
  c.fillStyle = `rgba(0,0,0,${Math.min(1, a)})`;
  c.fillRect(0, 0, W, H);
}

// Mechanical rolling-digit counter: the last wheel turns smoothly, the others flip over as it carries.
function roller(c, x, y, w, h, value, nInt, nDec) {
  const n = nInt + nDec, cw = w / n, v = Math.max(0, value) * 10 ** nDec;
  c.save();
  roundRect(c, x - 3, y - 3, w + 6, h + 6, 4); c.fillStyle = '#0c0c0c'; c.fill();
  c.font = MONO(h * 0.8); c.textAlign = 'center';
  for (let k = 0; k < n; k++) {
    const p10 = 10 ** k, base = Math.floor(v / p10) % 10, lower = v % p10;
    const pos = k === 0 ? v % 10 : base + Math.max(0, lower - (p10 - 1));
    const d = Math.floor(pos) % 10, f = pos - Math.floor(pos);
    const dx = x + (n - 1 - k) * cw;
    c.save();
    c.beginPath(); c.rect(dx + 1, y, cw - 2, h); c.clip();
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#9a9a9a'); g.addColorStop(0.2, '#f4f4f4'); g.addColorStop(0.8, '#f4f4f4'); g.addColorStop(1, '#8a8a8a');
    c.fillStyle = g; c.fillRect(dx + 1, y, cw - 2, h);
    c.fillStyle = '#141414';
    c.fillText(String(d), dx + cw / 2, y + h * 0.8 - f * h);
    c.fillText(String((d + 1) % 10), dx + cw / 2, y + h * 1.8 - f * h);
    c.restore();
  }
  c.fillStyle = '#c62828';
  c.beginPath(); c.arc(x + nInt * cw, y + h - 3, 2, 0, Math.PI * 2); c.fill(); // decimal point
  c.restore();
}

const GRADE_COL = { 'REGULAR 91': '#2e8b3a', 'PREMIUM 95': '#1b5fb8', 'SUPER 98': '#c62828', 'RACE FUEL 102': '#7b2fbf', DIESEL: '#1f1f1f' };

// The pump you're standing at: rolling SALE and LITRES counters, price, tank gauge, the nozzle,
// and the receipt once you've paid.
function drawPump(c, P, time) {
  const x = 360, y = 12, w = 268, h = 380;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 14; c.shadowOffsetY = 5;
  roundRect(c, x, y, w, h, 18);
  let gr = c.createLinearGradient(x, 0, x + w, 0);
  gr.addColorStop(0, '#d63a32'); gr.addColorStop(0.5, '#c62828'); gr.addColorStop(1, '#8e1b1b');
  c.fillStyle = gr; c.fill();
  c.shadowColor = 'transparent';
  // crown
  roundRect(c, x + 12, y + 10, w - 24, 46, 10); c.fillStyle = '#1b3f9c'; c.fill();
  c.strokeStyle = '#ffd400'; c.lineWidth = 2; c.stroke();
  c.fillStyle = '#ffd400'; c.font = FONT(22); c.textAlign = 'center'; c.fillText('★ GAS ★', x + w / 2, y + 36);
  c.font = FONT(7.5); c.fillStyle = '#fff'; c.fillText(P.name, x + w / 2, y + 50);
  // face
  const fx = x + 14, fy = y + 64, fw = w - 28;
  roundRect(c, fx, fy, fw, 200, 8); c.fillStyle = '#f1ede2'; c.fill();
  c.textAlign = 'left'; c.fillStyle = '#333'; c.font = FONT(8);
  c.fillText('TOTAL SALE', fx + 10, fy + 14);
  c.font = FONT(18); c.fillText('$', fx + 56, fy + 40);
  roller(c, fx + 76, fy + 20, 150, 30, P.sale, 3, 2);
  c.font = FONT(8); c.fillText('LITRES', fx + 10, fy + 70);
  roller(c, fx + 76, fy + 76, 150, 30, P.litres, 3, 2);
  c.font = FONT(8); c.fillText('PRICE PER LITRE', fx + 10, fy + 128);
  roundRect(c, fx + 150, fy + 116, 76, 20, 3); c.fillStyle = '#0c0c0c'; c.fill();
  c.fillStyle = '#ff5a3a'; c.font = MONO(15); c.textAlign = 'center';
  c.fillText(`$${P.price.toFixed(2)}`, fx + 188, fy + 131);
  roundRect(c, fx + 10, fy + 134, 108, 16, 4); c.fillStyle = GRADE_COL[P.grade] || '#555'; c.fill();
  c.fillStyle = '#fff'; c.font = FONT(8); c.fillText(P.grade, fx + 64, fy + 145.5);
  // tank gauge
  c.textAlign = 'left'; c.fillStyle = '#333'; c.font = FONT(7);
  c.fillText(`TANK - ${P.car} (${P.tank} L)`, fx + 10, fy + 166);
  const bx = fx + 18, by = fy + 172, bw = fw - 36, bh = 14;
  roundRect(c, bx, by, bw, bh, 3); c.fillStyle = '#222'; c.fill();
  c.fillStyle = P.fill < 0.2 ? '#ffb000' : '#3fbf4a';
  c.fillRect(bx + 2, by + 2, (bw - 4) * Math.min(1, P.fill), bh - 4);
  c.fillStyle = '#fff'; c.fillRect(bx + 2 + (bw - 4) * P.startFill - 0.5, by - 2, 1.5, bh + 4);
  c.font = FONT(7); c.fillStyle = '#333'; c.fillText('E', fx + 8, by + 10); c.textAlign = 'right'; c.fillText('F', fx + fw - 8, by + 10);
  if (P.full) {
    c.save(); c.translate(fx + fw / 2, by + 7); c.rotate(-0.08);
    c.strokeStyle = '#1f8a2e'; c.lineWidth = 2; roundRect(c, -38, -9, 76, 18, 3); c.stroke();
    c.fillStyle = '#1f8a2e'; c.font = FONT(10); c.textAlign = 'center'; c.fillText('TANK FULL', 0, 4);
    c.restore();
  }
  // nozzle: the hose runs from the pump, the trigger squeezes and fuel flows while you hold SPACE
  const nx = x + 70, ny = y + 318;
  c.strokeStyle = '#151515'; c.lineWidth = 7; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x + 34, y + 270); c.bezierCurveTo(x + 10, y + 340, nx - 50, ny + 40, nx - 6, ny + 12); c.stroke();
  if (P.pumping) {
    c.strokeStyle = '#ffcf3a'; c.lineWidth = 2.5; c.setLineDash([4, 6]); c.lineDashOffset = -time * 60;
    c.beginPath(); c.moveTo(x + 34, y + 270); c.bezierCurveTo(x + 10, y + 340, nx - 50, ny + 40, nx - 6, ny + 12); c.stroke();
    c.setLineDash([]);
  }
  c.save(); c.translate(nx, ny); c.rotate(-0.25);
  gr = c.createLinearGradient(0, -14, 0, 14); gr.addColorStop(0, '#3a3a3a'); gr.addColorStop(1, '#0a0a0a');
  c.fillStyle = gr; roundRect(c, -8, -10, 46, 20, 6); c.fill();            // handle
  c.fillStyle = '#9a9a9a'; c.fillRect(36, -4, 34, 7);                       // spout
  c.fillStyle = '#c62828'; roundRect(c, 4, 10, 26, P.pumping ? 6 : 10, 3); c.fill(); // trigger
  c.strokeStyle = '#222'; c.lineWidth = 2; c.beginPath(); c.arc(17, 12, 15, 0.2, Math.PI - 0.2); c.stroke(); // guard
  if (P.pumping) { c.fillStyle = 'rgba(255,207,58,0.8)'; for (let i = 0; i < 3; i++) c.fillRect(72 + ((time * 90 + i * 9) % 26), -2, 5, 3); }
  c.restore();
  // what to do
  c.textAlign = 'center';
  const hx = x + 196, blink = Math.floor(time * 2.5) % 2 === 0;
  if (P.phase === 'pump') {
    if (!P.full) {
      c.fillStyle = P.litres < 0.05 && !blink ? '#ffd9a0' : '#fff';
      c.font = FONT(11); c.fillText('HOLD SPACE', hx, y + 302); c.font = FONT(8); c.fillText('TO PUMP', hx, y + 314);
    }
    c.fillStyle = '#ffd400'; c.font = FONT(11); c.fillText(P.litres > 0.05 ? 'ENTER TO PAY' : 'ENTER TO LEAVE', hx, y + (P.full ? 316 : 340));
    c.font = FONT(7); c.fillStyle = 'rgba(255,255,255,0.75)'; c.fillText(`TRIP FUEL SPEND $${P.spent.toFixed(2)}`, x + w / 2, y + h - 10);
  }
  // receipt sliding out of the slot
  if (P.phase === 'paid' || (P.phase === 'in' && P.cost > 0)) {
    const t = P.phase === 'paid' ? Math.min(1, P.t / 0.7) : 1, rh = 150 * t, rx = x + 52, ry = y + 284 - rh;
    c.fillStyle = '#1a1a1a'; c.fillRect(rx - 6, y + 282, 176, 5);
    c.save(); c.beginPath(); c.rect(rx - 4, ry - 2, 172, rh + 2); c.clip();
    c.shadowColor = 'rgba(0,0,0,0.4)'; c.shadowBlur = 6;
    c.fillStyle = '#fbfaf4'; c.fillRect(rx, y + 284 - 150, 164, 150);
    c.shadowColor = 'transparent';
    const ty = y + 284 - 150;
    c.fillStyle = '#222'; c.textAlign = 'center'; c.font = MONO(8.5);
    const L = [
      ['★ GAS ★', 1], [P.name.slice(0, 24), 1], ['------------------------', 1],
      [P.grade, 0], [`${P.litres.toFixed(2)} L @ $${P.price.toFixed(2)}`, 0], ['', 0],
      [`TOTAL       $${P.cost.toFixed(2)}`, 2], ['------------------------', 1],
      [`TRIP FUEL   $${P.spent.toFixed(2)}`, 0], ['THANK YOU - DRIVE SAFELY', 1],
    ];
    L.forEach(([txt, style], i) => {
      c.font = style === 2 ? MONO(10) : MONO(8);
      c.textAlign = style === 0 ? 'left' : 'center';
      c.fillText(txt, style === 0 ? rx + 10 : rx + 82, ty + 16 + i * 13);
    });
    c.restore();
    if (P.phase === 'paid' && t >= 1) {
      c.fillStyle = blink ? '#ffd400' : '#fff'; c.font = FONT(11); c.textAlign = 'center';
      c.fillText('ENTER TO DRIVE ON', x + w / 2, y + h - 30);
    }
  }
  c.restore();
}

// ---------------------------------------------------------------- the diner
let dishCan = null;

// One dish on a 120 x 80 canvas (drawn at 2x). f: how much of it has been eaten, 0..1.
function drawDish(id, f) {
  if (!dishCan) { dishCan = document.createElement('canvas'); dishCan.width = 240; dishCan.height = 160; }
  const d = dishCan.getContext('2d');
  d.setTransform(1, 0, 0, 1, 0, 0); d.clearRect(0, 0, 240, 160); d.setTransform(2, 0, 0, 2, 0, 0);
  const ell = (x, y, rx, ry, col, a0 = 0, a1 = Math.PI * 2) => { d.beginPath(); d.ellipse(x, y, rx, ry, 0, a0, a1); d.fillStyle = col; d.fill(); };
  if (id === 'coffee') {
    // a diner mug; sips lower the coffee instead of taking bites
    d.fillStyle = '#f4f1ea'; roundRect(d, 40, 22, 38, 46, 6); d.fill();
    d.strokeStyle = '#f4f1ea'; d.lineWidth = 6; d.beginPath(); d.arc(80, 44, 11, -1.2, 1.2); d.stroke();
    d.fillStyle = '#c0392b'; d.fillRect(40, 34, 38, 5);
    ell(59, 23, 19, 5, '#e2ddd2');
    if (f < 0.97) ell(59, 24 + f * 6, 16.5 * (1 - f * 0.1), 3.6, '#5a3214');
    if (f < 0.6) {
      d.strokeStyle = 'rgba(255,255,255,0.55)'; d.lineWidth = 1.5;
      for (const sx of [52, 60, 68]) { d.beginPath(); d.moveTo(sx, 16); d.bezierCurveTo(sx - 5, 10, sx + 5, 6, sx, 0); d.stroke(); }
    }
    return dishCan;
  }
  if (id === 'donut') {
    ell(60, 44, 32, 25, '#d9a35a');
    d.beginPath();
    for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI * 2, r = 27 + Math.sin(i * 2.7) * 2.5; d.lineTo(60 + Math.cos(a) * r, 42 + Math.sin(a) * r * 0.76); }
    d.fillStyle = '#f48fb1'; d.fill();
    const cols = ['#fff', '#ffd400', '#4fc3f7', '#81c784', '#ba68c8'];
    for (let i = 0; i < 26; i++) {
      const a = i * 2.39, r = 14 + (i * 7) % 11;
      d.fillStyle = cols[i % cols.length]; d.save(); d.translate(60 + Math.cos(a) * r, 42 + Math.sin(a) * r * 0.76); d.rotate(a * 3); d.fillRect(-2, -0.7, 4, 1.4); d.restore();
    }
    d.globalCompositeOperation = 'destination-out'; ell(60, 42, 10, 7.5, '#000'); d.globalCompositeOperation = 'source-over';
  } else if (id === 'pie') {
    d.beginPath(); d.moveTo(18, 62); d.lineTo(100, 50); d.lineTo(92, 20); d.closePath();
    d.fillStyle = '#e8c46a'; d.fill();
    d.strokeStyle = '#c98a3a'; d.lineWidth = 7; d.beginPath(); d.moveTo(100, 52); d.lineTo(92, 18); d.stroke();
    d.strokeStyle = '#d8a054'; d.lineWidth = 3;
    for (let k = 1; k < 4; k++) { d.beginPath(); d.moveTo(18 + k * 19, 62 - k * 3); d.lineTo(18 + k * 18, 58 - k * 9); d.stroke(); }
    d.fillStyle = '#b8742c'; d.beginPath(); d.moveTo(18, 62); d.lineTo(100, 50); d.lineTo(100, 56); d.lineTo(18, 66); d.closePath(); d.fill();
  } else if (id === 'hotdog') {
    ell(60, 46, 50, 15, '#e0a75e');
    d.fillStyle = '#a3412a'; roundRect(d, 6, 33, 108, 13, 6.5); d.fill();
    d.fillStyle = 'rgba(255,255,255,0.25)'; roundRect(d, 12, 35, 96, 3, 1.5); d.fill();
    d.strokeStyle = '#ffd21f'; d.lineWidth = 2.5; d.beginPath();
    for (let x = 14; x <= 106; x += 6) d.lineTo(x, x % 12 ? 36 : 42);
    d.stroke();
    ell(60, 50, 48, 10, '#d4954a', 0, Math.PI);
  } else if (id === 'burger') {
    // fries in a carton on the right (they go first), the burger on the left
    d.fillStyle = '#ffcf3a';
    for (let i = 0; i < 7; i++) { d.save(); d.translate(96 + (i - 3) * 3.4, 30); d.rotate((i - 3) * 0.08); d.fillRect(-1.6, -16, 3.2, 26); d.restore(); }
    d.fillStyle = '#d32f2f'; d.beginPath(); d.moveTo(82, 30); d.lineTo(110, 30); d.lineTo(106, 62); d.lineTo(86, 62); d.closePath(); d.fill();
    d.fillStyle = '#ffd400'; d.beginPath(); d.arc(96, 46, 5, 0, Math.PI * 2); d.fill();
    ell(42, 60, 32, 8, '#d9963f');
    d.fillStyle = '#5a3218'; roundRect(d, 10, 46, 64, 11, 5); d.fill();
    d.fillStyle = '#ffc928'; d.beginPath(); d.moveTo(10, 46); d.lineTo(74, 46); d.lineTo(64, 54); d.lineTo(52, 47); d.lineTo(36, 55); d.lineTo(22, 47); d.closePath(); d.fill();
    d.fillStyle = '#4caf50'; d.beginPath(); d.moveTo(8, 44);
    for (let x = 8; x <= 76; x += 6) d.lineTo(x, x % 12 ? 41 : 46);
    d.lineTo(76, 44); d.closePath(); d.fill();
    d.fillStyle = '#e53935'; d.fillRect(14, 38, 56, 4);
    ell(42, 38, 33, 20, '#e0a050', Math.PI, Math.PI * 2);
    d.fillStyle = '#fff6dc';
    for (let i = 0; i < 9; i++) { d.beginPath(); d.ellipse(22 + i * 5, 26 + (i % 3) * 3, 1.4, 0.8, 0.4, 0, Math.PI * 2); d.fill(); }
  } else if (id === 'breakfast') {
    d.fillStyle = '#d9a35a'; roundRect(d, 76, 18, 34, 30, 5); d.fill();         // toast
    d.fillStyle = '#f2d39a'; roundRect(d, 80, 22, 26, 22, 3); d.fill();
    d.strokeStyle = '#8e3b26'; d.lineWidth = 5; d.lineCap = 'round';             // bacon
    for (const by of [56, 64]) { d.beginPath(); d.moveTo(70, by); for (let x = 70; x <= 112; x += 7) d.lineTo(x, by + (x % 14 ? -3 : 3)); d.stroke(); }
    d.strokeStyle = '#d98a6a'; d.lineWidth = 1.5;
    for (const by of [56, 64]) { d.beginPath(); d.moveTo(70, by); for (let x = 70; x <= 112; x += 7) d.lineTo(x, by + (x % 14 ? -3 : 3)); d.stroke(); }
    for (const [ex, ey] of [[26, 34], [48, 54]]) {                               // two fried eggs
      d.fillStyle = '#fbfbf6'; d.beginPath();
      for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2, r = 17 + Math.sin(i * 1.9) * 3; d.lineTo(ex + Math.cos(a) * r, ey + Math.sin(a) * r * 0.7); }
      d.fill();
      ell(ex + 2, ey - 1, 7, 6, '#ffb300'); ell(ex, ey - 3, 2.5, 1.6, 'rgba(255,255,255,0.6)');
    }
  }
  // bites out of the right-hand side, working left
  const nb = Math.floor(Math.min(1, f) * 7 + 0.0001);
  d.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < nb; k++) {
    d.beginPath(); d.arc(124 - k * 18, 40 + (k % 2 ? 14 : -12), 22, 0, Math.PI * 2); d.fill();
  }
  d.globalCompositeOperation = 'source-over';
  if (f >= 0.999) {
    d.clearRect(0, 0, 120, 80);
    d.fillStyle = '#c8954a';
    for (let i = 0; i < 9; i++) d.fillRect(30 + ((i * 37) % 60), 46 + ((i * 13) % 14), 2.2, 1.6); // crumbs
  }
  return dishCan;
}

function pips(c, x, y, n, on) {
  for (let i = 0; i < 5; i++) {
    c.fillStyle = i < n ? on : 'rgba(255,255,255,0.15)';
    c.beginPath(); c.arc(x + i * 6, y, 2, 0, Math.PI * 2); c.fill();
  }
}

// The diner counter: a menu board (UP / DOWN, ENTER to order), the plate you're eating from,
// how full you are, the bill, and the receipt once you've paid.
function drawDiner(c, D, time) {
  const x = 352, y = 12, w = 276, h = 380, blink = Math.floor(time * 2.5) % 2 === 0;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 14; c.shadowOffsetY = 5;
  roundRect(c, x, y, w, h, 16);
  let gr = c.createLinearGradient(x, 0, x + w, 0);
  gr.addColorStop(0, '#d9dde0'); gr.addColorStop(0.5, '#f4f6f7'); gr.addColorStop(1, '#a9b0b5');
  c.fillStyle = gr; c.fill();
  c.shadowColor = 'transparent';
  roundRect(c, x + 6, y + 6, w - 12, h - 12, 12); c.fillStyle = '#1d2a33'; c.fill();
  // neon sign
  c.textAlign = 'center';
  c.shadowColor = '#ff4fa3'; c.shadowBlur = 10; c.fillStyle = '#ff7cc0'; c.font = FONT(22);
  c.fillText('★ DINER ★', x + w / 2, y + 36);
  c.shadowBlur = 0; c.font = FONT(7.5); c.fillStyle = '#9fe8ff'; c.fillText(D.name, x + w / 2, y + 50);
  // menu board
  const mx = x + 16, my = y + 60, mw = w - 32, rh = 19;
  roundRect(c, mx, my, mw, rh * (MENU.length + 1) + 10, 6); c.fillStyle = '#0d1418'; c.fill();
  c.strokeStyle = '#3a4a55'; c.lineWidth = 1; c.stroke();
  const active = D.phase === 'menu' && !D.eating;
  for (let i = 0; i <= MENU.length; i++) {
    const ry = my + 5 + i * rh, sel = D.sel === i && D.phase === 'menu';
    if (sel) { roundRect(c, mx + 4, ry, mw - 8, rh - 2, 4); c.fillStyle = active ? '#ffd400' : 'rgba(255,212,0,0.35)'; c.fill(); }
    c.textAlign = 'left'; c.font = FONT(9);
    if (i < MENU.length) {
      const it = MENU[i];
      c.fillStyle = sel && active ? '#111' : '#f1ede2'; c.fillText(it.name, mx + 12, ry + 12);
      pips(c, mx + 142, ry + 8.5, Math.max(1, Math.round(it.food * 6)), sel && active ? '#c0392b' : '#ff7cc0'); // how filling
      c.textAlign = 'right'; c.fillStyle = sel && active ? '#111' : '#ffd400'; c.fillText(`$${it.price.toFixed(2)}`, mx + mw - 12, ry + 12);
    } else {
      c.fillStyle = sel && active ? '#111' : '#7cff5a';
      c.textAlign = 'center'; c.fillText(D.bill > 0 ? 'PAY & DRIVE ON' : 'NO THANKS - DRIVE ON', mx + mw / 2, ry + 12);
    }
  }
  // the plate
  const py = my + rh * (MENU.length + 1) + 18;
  c.fillStyle = 'rgba(255,255,255,0.08)'; roundRect(c, mx, py, mw, 92, 6); c.fill();
  const id = D.eating ? D.eating.id : null;
  if (id !== 'coffee') {
    c.fillStyle = '#e9eef0'; c.beginPath(); c.ellipse(mx + 74, py + 62, 58, 20, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#b8c4ca'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(mx + 74, py + 62, 44, 14, 0, 0, Math.PI * 2); c.stroke();
  }
  if (id) c.drawImage(drawDish(id, D.eating.f), mx + 14, py + 4, 120, 80);
  c.textAlign = 'center'; c.font = FONT(8); c.fillStyle = '#f1ede2';
  const tx = mx + 196;
  if (D.eating) { c.fillText('EATING...', tx, py + 26); c.font = FONT(7); c.fillStyle = '#ffd400'; c.fillText(D.eating.name, tx, py + 38); }
  else if (D.phase === 'menu') { c.fillStyle = blink && !D.lines.length ? '#ffd400' : '#f1ede2'; c.fillText(D.lines.length ? 'ANYTHING ELSE?' : 'WHAT CAN I GET YOU?', tx, py + 30); }
  // how full you are
  c.textAlign = 'left'; c.font = FONT(7); c.fillStyle = '#9fb0ba'; c.fillText('HUNGER', tx - 46, py + 58);
  const bx = tx - 46, by = py + 62, bw = 92;
  roundRect(c, bx, by, bw, 9, 3); c.fillStyle = '#0d1418'; c.fill();
  c.fillStyle = D.food < 0.1 ? '#ff3030' : D.food < 0.3 ? '#ffb000' : '#3fbf4a';
  c.fillRect(bx + 1.5, by + 1.5, (bw - 3) * Math.max(0, Math.min(1, D.food)), 6);
  c.fillStyle = '#fff'; c.fillRect(bx + 1.5 + (bw - 3) * D.startFood - 0.5, by - 2, 1.5, 13);
  c.font = FONT(6); c.fillStyle = '#9fb0ba'; c.fillText('EMPTY', bx, by + 18); c.textAlign = 'right'; c.fillText('FULL', bx + bw, by + 18);
  if (D.note) {
    c.save(); c.translate(mx + 74, py + 44); c.rotate(-0.1);
    c.strokeStyle = '#e53935'; c.lineWidth = 2; roundRect(c, -48, -11, 96, 22, 3); c.stroke();
    c.fillStyle = '#e53935'; c.font = FONT(12); c.textAlign = 'center'; c.fillText(D.note, 0, 5);
    c.restore();
  }
  // bill and what to do
  c.textAlign = 'left'; c.font = FONT(9); c.fillStyle = '#9fb0ba'; c.fillText('BILL', mx, y + h - 40);
  c.font = MONO(15); c.fillStyle = '#ffd400'; c.fillText(`$${D.bill.toFixed(2)}`, mx + 30, y + h - 39);
  if (D.phase === 'menu') {
    c.textAlign = 'right'; c.font = FONT(8); c.fillStyle = '#f1ede2';
    c.fillText('↑ ↓ CHOOSE', x + w - 18, y + h - 46); c.fillText('ENTER ORDER', x + w - 18, y + h - 34);
    c.textAlign = 'center'; c.font = FONT(7); c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillText(`TRIP FOOD SPEND $${D.spent.toFixed(2)}`, x + w / 2, y + h - 16);
  }
  // receipt
  if (D.phase === 'paid' || (D.phase === 'in' && D.cost > 0)) {
    const lines = D.lines.slice(0, 6), rhT = 104 + lines.length * 12;
    const t = D.phase === 'paid' ? Math.min(1, D.t / 0.7) : 1, rx = x + 56, top = y + 300 - rhT;
    c.save(); c.beginPath(); c.rect(rx - 4, y + 300 - rhT * t, 172, rhT * t + 2); c.clip();
    c.shadowColor = 'rgba(0,0,0,0.4)'; c.shadowBlur = 6;
    c.fillStyle = '#fbfaf4'; c.fillRect(rx, top, 164, rhT);
    c.shadowColor = 'transparent'; c.fillStyle = '#222';
    const row = (txt, i, style = 0) => {
      c.font = style === 2 ? MONO(10) : MONO(8); c.textAlign = style === 1 ? 'center' : 'left';
      c.fillText(txt, style === 1 ? rx + 82 : rx + 8, top + 16 + i * 12);
    };
    row('★ DINER ★', 0, 1); row(D.name.slice(0, 24), 1, 1); row('------------------------', 2, 1);
    lines.forEach((l, i) => row(`${l.n > 1 ? l.n + 'x ' : ''}${l.name}`.slice(0, 17).padEnd(17) + `$${l.price.toFixed(2)}`.padStart(7), 3 + i));
    const k = 3 + lines.length;
    row('------------------------', k, 1);
    row(`TOTAL      $${D.cost.toFixed(2)}`, k + 1.2, 2);
    row(`TRIP FOOD  $${D.spent.toFixed(2)}`, k + 2.6);
    row('COME BACK HUNGRY!', k + 4, 1);
    c.restore();
    if (D.phase === 'paid' && t >= 1) {
      c.fillStyle = blink ? '#ffd400' : '#fff'; c.font = FONT(11); c.textAlign = 'center';
      c.fillText('ENTER TO DRIVE ON', x + w / 2, y + h - 16);
    }
  }
  c.restore();
}
