// Cockpit overlay drawn on a 640x400 canvas, scaled up with pixelated rendering.
export const W = 640, H = 400;
export const MIRROR = { x: 460, y: 24, w: 140, h: 38 }; // top-left origin, canvas pixels

const WHEEL = { x: 300, y: 520, r: 290 };
const G = {
  oilGas: { x: 100, y: 348, r: 26 },
  oilP: { x: 165, y: 342, r: 30 },
  tach: { x: 250, y: 336, r: 44 },
  speedo: { x: 355, y: 336, r: 44 },
  clock: { x: 448, y: 342, r: 30 },
};
const A0 = 0.75 * Math.PI, SWEEP = 1.5 * Math.PI;
const FONT = (px, bold = true) => `${bold ? 'bold ' : ''}${px}px monospace`;

export class Dashboard {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.base = document.createElement('canvas');
    this.base.width = W; this.base.height = H;
    this.drawStatic(this.base.getContext('2d'));
    this.cracks = null;
  }

  crack() {
    const cx = 200 + Math.random() * 240, cy = 60 + Math.random() * 130;
    const lines = [];
    for (let i = 0; i < 14; i++) {
      let a = (i / 14) * Math.PI * 2 + Math.random() * 0.3, x = cx, y = cy;
      const pts = [[x, y]];
      const len = 60 + Math.random() * 200;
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

  drawStatic(c) {
    c.imageSmoothingEnabled = false;
    // roof and A-pillars
    c.fillStyle = '#161616';
    c.fillRect(0, 0, W, 14);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(30, 0); c.lineTo(10, 290); c.lineTo(0, 290); c.fill();
    c.beginPath(); c.moveTo(W, 0); c.lineTo(W - 30, 0); c.lineTo(W - 10, 290); c.lineTo(W, 290); c.fill();

    // radar detector housing
    c.fillStyle = '#0d0d0d'; c.fillRect(66, 3, 96, 18);
    c.strokeStyle = '#3c3c3c'; c.lineWidth = 1; c.strokeRect(66.5, 3.5, 95, 17);

    // mirror frame + stalk
    c.fillStyle = '#161616'; c.fillRect(527, 10, 6, 14);
    c.strokeStyle = '#1a1a1a'; c.lineWidth = 5;
    c.strokeRect(MIRROR.x - 2.5, MIRROR.y - 2.5, MIRROR.w + 5, MIRROR.h + 5);

    // dashboard body with a dithered texture
    const pat = document.createElement('canvas');
    pat.width = pat.height = 2;
    const pc = pat.getContext('2d');
    pc.fillStyle = '#3c3c3c'; pc.fillRect(0, 0, 2, 2);
    pc.fillStyle = '#353535'; pc.fillRect(0, 0, 1, 1); pc.fillRect(1, 1, 1, 1);
    c.beginPath();
    c.moveTo(0, 282); c.quadraticCurveTo(320, 222, W, 282); c.lineTo(W, H); c.lineTo(0, H); c.closePath();
    c.fillStyle = c.createPattern(pat, 'repeat'); c.fill();
    c.strokeStyle = '#5a5a5a'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, 282); c.quadraticCurveTo(320, 222, W, 282); c.stroke();

    // instrument binnacle
    c.save();
    c.beginPath(); c.ellipse(275, 352, 225, 78, 0, 0, Math.PI * 2); c.fillStyle = '#1e1e1e'; c.fill();
    c.strokeStyle = '#4a4a4a'; c.lineWidth = 2; c.stroke();
    c.restore();

    // gauges
    face(c, G.tach, 0, 8, 1, 0.5, (v) => String(v), 7, 'x1000');
    face(c, G.speedo, 0, 180, 20, 10, (v) => (v ? String(v) : ''), null, 'mph');
    face(c, G.oilP, 0, 5, 1, 0.5, (v) => String(v), null, 'OIL P');
    clockFace(c, G.clock);
    // oil temp / gas combo gauge
    const g = G.oilGas;
    disc(c, g);
    c.fillStyle = '#eee'; c.font = FONT(7); c.textAlign = 'center';
    c.fillText('OIL', g.x, g.y - 9); c.fillText('GAS', g.x, g.y + 14);
    c.strokeStyle = '#eee'; c.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      tick(c, g, Math.PI * (1.15 + i * 0.175), g.r - 5, g.r - 1);
      tick(c, g, Math.PI * (0.85 - i * 0.175), g.r - 5, g.r - 1);
    }

    // air vents
    c.fillStyle = '#1b1b1b'; c.fillRect(508, 266, 120, 34);
    c.strokeStyle = '#4c4c4c'; c.lineWidth = 2;
    for (let y = 271; y < 298; y += 6) { c.beginPath(); c.moveTo(512, y); c.lineTo(624, y); c.stroke(); }
    // shifter gate
    c.fillStyle = '#262626'; c.fillRect(560, 316, 70, 74);
    c.strokeStyle = '#777'; c.lineWidth = 2;
    c.beginPath();
    for (const x of [575, 595, 615]) { c.moveTo(x, 332); c.lineTo(x, 372); }
    c.moveTo(575, 352); c.lineTo(615, 352); c.stroke();
    c.fillStyle = '#ccc'; c.font = FONT(8); c.textAlign = 'center';
    [['1', 575, 329], ['3', 595, 329], ['5', 615, 329], ['2', 575, 383], ['4', 595, 383]].forEach(([t, x, y]) => c.fillText(t, x, y));

    // LCD trip computer
    c.fillStyle = '#0f1f0b'; c.fillRect(196, 382, 216, 16);
    c.strokeStyle = '#555'; c.lineWidth = 1; c.strokeRect(196.5, 382.5, 215, 15);
  }

  draw(s) {
    const c = this.ctx;
    c.clearRect(0, 0, W, H);
    if (s.mode === 'title') return;

    // windshield cracks behind the dash
    if (this.cracks) {
      c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1.5;
      for (const pts of this.cracks.lines) {
        c.beginPath(); c.moveTo(...pts[0]); pts.slice(1).forEach((p) => c.lineTo(...p)); c.stroke();
      }
      c.beginPath(); c.arc(this.cracks.cx, this.cracks.cy, 18, 0, Math.PI * 2); c.stroke();
    }

    c.drawImage(this.base, 0, 0);

    // radar detector LEDs
    const colors = ['#2f2', '#2f2', '#2f2', '#ff2', '#ff2', '#fa2', '#f22', '#f22'];
    for (let i = 0; i < 8; i++) {
      const lit = i < s.radar && (!s.radarFlash || Math.floor(s.time * 8) % 2 === 0);
      c.fillStyle = lit ? colors[i] : '#232323';
      c.fillRect(74 + i * 10, 9, 7, 6);
    }

    // needles
    needle(c, G.tach, Math.min(s.rpm, 8200) / 8000, 0.85, '#ff3030', 2);
    needle(c, G.speedo, Math.min(s.mph, 185) / 180, 0.85, '#ff3030', 2);
    needle(c, G.oilP, Math.min(1, s.rpm / 7000) * 0.7 + 0.15, 0.75, '#ff3030', 2);
    const g = G.oilGas;
    pointer(c, g, Math.PI * (1.15 + 0.7 * s.oilTemp), g.r * 0.75, '#ff3030');
    pointer(c, g, Math.PI * (0.85 - 0.7 * s.fuel), g.r * 0.75, '#ff3030');
    const d = new Date();
    const cl = G.clock;
    pointer(c, cl, ((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2 - Math.PI / 2, cl.r * 0.5, '#fff');
    pointer(c, cl, (d.getMinutes() / 60) * Math.PI * 2 - Math.PI / 2, cl.r * 0.75, '#fff');

    // steering wheel rim with a top-dead-centre marker that turns with the wheel
    const rot = s.steer * 0.55;
    c.lineWidth = 28; c.strokeStyle = '#242424';
    c.beginPath(); c.arc(WHEEL.x, WHEEL.y, WHEEL.r, Math.PI, Math.PI * 2); c.stroke();
    c.lineWidth = 3; c.strokeStyle = '#444';
    c.beginPath(); c.arc(WHEEL.x, WHEEL.y, WHEEL.r + 11, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
    c.lineWidth = 28; c.strokeStyle = '#585858';
    c.beginPath(); c.arc(WHEEL.x, WHEEL.y, WHEEL.r, -Math.PI / 2 + rot - 0.025, -Math.PI / 2 + rot + 0.025); c.stroke();

    // shifter knob
    const gp = { 1: [575, 332], 2: [575, 372], 3: [595, 332], 4: [595, 372], 5: [615, 332] }[s.gear];
    c.fillStyle = '#111'; c.beginPath(); c.arc(gp[0], gp[1], 6, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ddd'; c.font = FONT(8); c.textAlign = 'center';
    c.fillText(String(s.gear), gp[0], gp[1] + 3);
    c.fillStyle = s.auto ? '#7cff5a' : '#ffb340'; c.font = FONT(8);
    c.fillText(s.auto ? 'AUTO' : 'MANUAL', 595, 312);

    // left panel: cars + tickets
    c.textAlign = 'left'; c.font = FONT(9); c.fillStyle = '#ddd';
    c.fillText('CARS', 14, 300);
    for (let i = 0; i < s.lives; i++) { c.fillStyle = '#c41e1e'; c.fillRect(14 + i * 11, 304, 8, 5); }
    c.fillStyle = '#ddd'; c.fillText(`TIX ${s.tickets}`, 14, 324);
    if (s.fines) { c.fillStyle = '#ffb340'; c.fillText(`$${s.fines}`, 14, 336); }

    // LCD
    c.fillStyle = '#7cff5a'; c.font = FONT(10); c.textAlign = 'center';
    const miles = Math.max(0, s.distLeft / 1609.34).toFixed(2);
    c.fillText(`STG ${s.stage}  GAS ${miles}MI  ${fmtTime(s.stageTime)}`, 304, 394);

    if (s.ticket) drawTicket(c, s.ticket);

    if (s.message) {
      c.textAlign = 'center';
      c.font = FONT(24); c.fillStyle = '#000'; c.fillText(s.message, 322, 112);
      c.fillStyle = '#ffd400'; c.fillText(s.message, 320, 110);
      if (s.sub) {
        c.font = FONT(13); c.fillStyle = '#000'; c.fillText(s.sub, 321, 135);
        c.fillStyle = '#fff'; c.fillText(s.sub, 320, 134);
      }
    }
    if (s.mode === 'paused') {
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(0, 0, W, H);
      c.font = FONT(24); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText('PAUSED', 320, 160);
    }
  }
}

export function fmtTime(t) {
  const m = Math.floor(t / 60), sec = t - m * 60;
  return `${String(m).padStart(2, '0')}:${sec.toFixed(1).padStart(4, '0')}`;
}

function disc(c, g) {
  c.fillStyle = '#7a7a7a'; c.beginPath(); c.arc(g.x, g.y, g.r + 3, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#0b0b0b'; c.beginPath(); c.arc(g.x, g.y, g.r, 0, Math.PI * 2); c.fill();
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
    c.strokeStyle = '#d02020'; c.lineWidth = 4;
    c.beginPath(); c.arc(g.x, g.y, g.r - 3, A0 + ((red - min) / (max - min)) * SWEEP, A0 + SWEEP); c.stroke();
  }
  c.strokeStyle = '#f2f2f2';
  for (let v = min; v <= max + 1e-6; v += minor) {
    const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
    c.lineWidth = isMajor ? 2 : 1;
    tick(c, g, A0 + ((v - min) / (max - min)) * SWEEP, g.r - (isMajor ? 7 : 4), g.r - 1);
  }
  c.fillStyle = '#f2f2f2'; c.textAlign = 'center';
  c.font = FONT(g.r > 35 ? 8 : 7);
  for (let v = min; v <= max; v += major) {
    const a = A0 + ((v - min) / (max - min)) * SWEEP, rr = g.r - (g.r > 35 ? 15 : 12);
    c.fillText(label(v), g.x + Math.cos(a) * rr, g.y + Math.sin(a) * rr + 3);
  }
  c.font = FONT(7); c.fillStyle = '#aaa';
  c.fillText(unit, g.x, g.y + g.r * 0.55);
}
function clockFace(c, g) {
  disc(c, g);
  c.strokeStyle = '#eee';
  for (let i = 0; i < 12; i++) { c.lineWidth = i % 3 ? 1 : 2; tick(c, g, (i / 12) * Math.PI * 2, g.r - (i % 3 ? 4 : 7), g.r - 1); }
}
function needle(c, g, frac, len, color, w) {
  pointer(c, g, A0 + Math.max(0, frac) * SWEEP, g.r * len, color, w);
}
function pointer(c, g, a, len, color, w = 2) {
  c.strokeStyle = color; c.lineWidth = w;
  c.beginPath(); c.moveTo(g.x, g.y); c.lineTo(g.x + Math.cos(a) * len, g.y + Math.sin(a) * len); c.stroke();
  c.fillStyle = '#333'; c.beginPath(); c.arc(g.x, g.y, 3, 0, Math.PI * 2); c.fill();
}

function drawTicket(c, t) {
  const x = 70, y = 34, w = 210, h = 222;
  c.fillStyle = '#5f9cf5'; c.fillRect(x, y, w, h);
  c.strokeStyle = '#1f3f8a'; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2);
  c.fillStyle = '#0d1f55'; c.textAlign = 'center'; c.font = FONT(14);
  c.fillText('SPEEDING TICKET', x + w / 2, y + 20);
  c.fillRect(x + 6, y + 26, w - 12, 2);
  c.textAlign = 'left'; c.font = FONT(9);
  const rows = [
    ['NAME', t.name], ['PLATE', t.plate], ['VEHICLE', t.vehicle],
    ['SPEED', `${t.speed} MPH`], ['ZONE', '55 MPH'], ['FINE', `$${t.fine}`],
  ];
  rows.forEach(([k, v], i) => {
    const ry = y + 44 + i * 19;
    c.fillStyle = '#1f3f8a'; c.fillText(k, x + 10, ry);
    c.fillStyle = '#081440'; c.fillText(v, x + 72, ry);
    c.fillStyle = '#3d6fd0'; c.fillRect(x + 70, ry + 3, w - 82, 1);
  });
  // officer signature scribble
  c.strokeStyle = '#081440'; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(x + 72, y + 176);
  for (let i = 0; i < 9; i++) c.quadraticCurveTo(x + 78 + i * 12, y + 166 + (i % 2) * 16, x + 84 + i * 12, y + 176);
  c.stroke();
  c.fillStyle = '#1f3f8a'; c.fillText('OFFICER', x + 10, y + 178);
  c.fillStyle = '#081440'; c.textAlign = 'center'; c.font = FONT(9);
  c.fillText('PRESS ENTER TO SIGN', x + w / 2, y + h - 12);
}
