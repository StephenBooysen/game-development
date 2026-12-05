// The one renderer used by both the Runtime and the Designer (WYSIWYG).
// Draws vector shapes at the 320x200 logical resolution (with textures,
// gradients, lights, soft shadows and particles), procedural pixel sprites for
// actors, and composites a scene with layers, depth sorting and lighting.

import { SHAPES } from './schema.js';
import { paintSprite, SPRITE_W, SPRITE_H } from './sprites.js';

export { SPRITE_W, SPRITE_H };
export const SCREEN_W = 320;
export const SCREEN_H = 200;

const FONT_FAMILY = {
  mono: '"Courier New", Courier, monospace',
  sans: 'Verdana, Tahoma, Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
};

// ------------------------------------------------------------------ pixel font
// A 3x5 bitmap font so small labels stay crisp at 320x200. Each glyph is five
// rows of three bits (MSB = left column). Lowercase renders as uppercase.

const GLYPHS = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
  I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100',
  Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010',
  8: '111101111101111', 9: '111101111001110',
  ' ': '000000000000000', '.': '000000000000010', ',': '000000000010100', '!': '010010010000010',
  '?': '110001010000010', "'": '010010000000000', '"': '101101000000000', '-': '000000111000000',
  '/': '001001010100100', ':': '000010000010000', ';': '000010000010100', '(': '001010010010001',
  ')': '100010010010100', '+': '000010111010000', '=': '000111000111000', '<': '001010100010001',
  '>': '100010001010100', '%': '101001010100101', '$': '011110010011110', '#': '101111101111101',
  '_': '000000000000111', '*': '101010101000000', '&': '010101010101011', '@': '010101111100011',
  '|': '010010010010010', '[': '011010010010011', ']': '110010010010110',
};

export function pixelTextScale(size) {
  return Math.max(1, Math.round((Number(size) || 5) / 6));
}

export function pixelTextWidth(text, size) {
  const s = pixelTextScale(size);
  const n = String(text ?? '').length;
  return n ? n * 4 * s - s : 0;
}

function drawPixelText(ctx, text, x, y, size, align) {
  const s = pixelTextScale(size);
  const str = String(text ?? '').toUpperCase();
  let cx = Math.round(x - (align === 'center' ? pixelTextWidth(str, size) / 2 : align === 'right' ? pixelTextWidth(str, size) : 0));
  const cy = Math.round(y);
  for (const ch of str) {
    const g = GLYPHS[ch] || GLYPHS['?'];
    for (let i = 0; i < 15; i++) if (g[i] === '1') ctx.fillRect(cx + (i % 3) * s, cy + Math.floor(i / 3) * s, s, s);
    cx += 4 * s;
  }
}

// ------------------------------------------------------------------ shapes

export function shapeVisible(s, time) {
  const period = Number(s.blink) || 0;
  if (period <= 0) return true;
  const t = (time / period + (Number(s.phase) || 0)) % 1;
  return t < 0.5;
}

const num = (v, d) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

/** Fill style for a shape: flat colour, or a gradient in the shape's bounds. */
function paint(ctx, s, b) {
  if (!(s.fill2 && s.fill)) return s.fill;
  let g;
  if (s.grad === 'horizontal') g = ctx.createLinearGradient(b.x, 0, b.x + b.w, 0);
  else if (s.grad === 'radial') {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(b.w, b.h) / 2 || 1);
  } else g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
  g.addColorStop(0, s.fill);
  g.addColorStop(1, s.fill2);
  return g;
}

function tracePoints(ctx, pts, ox, oy) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(ox + x, oy + y) : ctx.moveTo(ox + x, oy + y)));
}

// ------------------------------------------------------------------ noise helpers

/** Deterministic hash -> [0, 1). Particles and flicker are pure functions of time. */
function rand01(seed, i = 0, k = 0) {
  let h = (seed ^ Math.imul(i + 1, 374761393) ^ Math.imul(k + 1, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function seedOf(s) {
  const b = shapeBounds(s);
  return (Math.round(b.x) * 73856093) ^ (Math.round(b.y) * 19349663) ^ (Math.round(b.w) * 83492791) ^ Math.round(b.h * 7);
}

function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

const mod = (a, n) => ((a % n) + n) % n;

// ------------------------------------------------------------------ textures
// Small tiles painted in one colour with varying alpha, repeated with
// createPattern and laid over a shape's fill at `texAlpha`.

const textureTiles = new Map();
const patternsByCtx = new WeakMap();

function textureTile(type) {
  if (textureTiles.has(type)) return textureTiles.get(type);
  const dims = { noise: [32, 32], wood: [64, 16], carpet: [8, 8], brick: [16, 16], tiles: [16, 16], metal: [12, 12], panel: [24, 24], stripes: [6, 6], dither: [2, 2], scanlines: [1, 2] }[type];
  if (!dims) return null;
  const [w, h] = dims;
  const c = makeCanvas(w, h);
  if (!c) return null;
  const g = c.getContext('2d');
  let seed = 0;
  for (const ch of type) seed = Math.imul(seed ^ ch.charCodeAt(0), 2654435761) >>> 0;
  let n = 0;
  const r = () => rand01(seed, n++);
  const dot = (x, y, a = 1, ww = 1, hh = 1) => { g.globalAlpha = a; g.fillRect(x, y, ww, hh); };
  g.fillStyle = '#ffffff';
  switch (type) {
    case 'noise':
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (r() < 0.38) dot(x, y, 0.2 + r() * 0.8);
      break;
    case 'wood':
      for (let y = 0; y < h; y++) {
        const dark = y % 4 === 0 ? 0.9 : 0.35;
        for (let x = 0; x < w;) {
          const len = 4 + Math.floor(r() * 22);
          if (r() < 0.7) dot(x, y, dark * (0.5 + r() * 0.5), len, 1);
          x += len + Math.floor(r() * 6);
        }
      }
      g.globalAlpha = 0.9;
      g.strokeStyle = '#ffffff';
      g.beginPath(); g.ellipse(40.5, 7.5, 3, 1.5, 0, 0, Math.PI * 2); g.stroke();
      break;
    case 'carpet':
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if ((x + y * 2) % 3 === 0) dot(x, y, 0.55);
        else if (r() < 0.18) dot(x, y, 0.3 + r() * 0.5);
      }
      break;
    case 'brick':
      dot(0, 7, 1, 16, 1); dot(0, 15, 1, 16, 1);
      dot(0, 0, 1, 1, 7); dot(8, 8, 1, 1, 7);
      for (let i = 0; i < 18; i++) dot(Math.floor(r() * 16), Math.floor(r() * 16), 0.25);
      break;
    case 'tiles':
      dot(0, 15, 1, 16, 1); dot(15, 0, 1, 15, 1);
      dot(0, 0, 0.35, 15, 1);
      for (let i = 0; i < 10; i++) dot(Math.floor(r() * 15), 1 + Math.floor(r() * 14), 0.15);
      break;
    case 'metal':
      dot(2, 3, 1); dot(3, 2, 1); dot(8, 8, 1); dot(9, 9, 1);
      for (let i = 0; i < 16; i++) dot(Math.floor(r() * 12), Math.floor(r() * 12), 0.18);
      break;
    case 'panel':
      dot(0, 23, 1, 24, 1); dot(23, 0, 1, 23, 1);
      for (let y = 1; y < 23; y++) for (let x = 1; x < 23; x++) if (r() < 0.1) dot(x, y, 0.55);
      break;
    case 'stripes':
      dot(0, 0, 0.9, 1, 6); dot(1, 0, 0.4, 1, 6);
      break;
    case 'dither':
      dot(0, 0); dot(1, 1);
      break;
    case 'scanlines':
      dot(0, 1);
      break;
    default:
  }
  textureTiles.set(type, c);
  return c;
}

/** A tinted, repeatable pattern for a texture (cached per context and colour). */
function texturePattern(ctx, type, colour) {
  let map = patternsByCtx.get(ctx);
  if (!map) { map = new Map(); patternsByCtx.set(ctx, map); }
  const key = `${type}|${colour}`;
  if (map.has(key)) return map.get(key);
  const tile = textureTile(type);
  let pat = null;
  if (tile && typeof ctx.createPattern === 'function') {
    const tinted = makeCanvas(tile.width, tile.height);
    const g = tinted.getContext('2d');
    g.drawImage(tile, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = colour;
    g.fillRect(0, 0, tile.width, tile.height);
    pat = ctx.createPattern(tinted, 'repeat');
  }
  map.set(key, pat);
  return pat;
}

/** Overlay the shape's texture on the current path. */
function applyTexture(ctx, s, ox, oy) {
  if (!s.texture || !s.fill) return;
  const pat = texturePattern(ctx, s.texture, s.texColor || shade(s.fill, -0.45));
  if (!pat) return;
  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, num(s.texAlpha, 0.25)));
  // anchor to the owner (scene or object) so textures move with their object
  if (pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix([1, 0, 0, 1, ox, oy]));
  ctx.fillStyle = pat;
  ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------------ lights & particles

const BLEND_OP = { screen: 'screen', add: 'lighter', multiply: 'multiply' };

/** Light and beam shapes that brighten are drawn in a lighting pass after everything else. */
export function isDeferredLight(s) {
  return !!(s && SHAPES[s.type]?.light && s.blend !== 'multiply');
}

function lightIntensity(s, time) {
  let i = num(s.intensity, 0.6);
  const pulse = num(s.pulse, 0);
  if (pulse > 0) i *= 0.6 + 0.4 * Math.sin(((time / pulse) + num(s.phase, 0)) * Math.PI * 2);
  const flicker = num(s.flicker, 0);
  if (flicker > 0) i *= 1 - flicker * rand01(seedOf(s), Math.floor(time / 70));
  return Math.max(0, i);
}

function drawLight(ctx, s, ox, oy, time) {
  const rx = Math.abs(s.w) / 2, ry = Math.abs(s.h) / 2;
  if (!(rx > 0 && ry > 0)) return;
  const i = lightIntensity(s, time);
  const c = s.color || '#ffffff';
  ctx.globalCompositeOperation = BLEND_OP[s.blend] || 'screen';
  ctx.translate(ox + s.x + s.w / 2, oy + s.y + s.h / 2);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, rgba(c, i));
  g.addColorStop(0.35, rgba(c, i * 0.55));
  g.addColorStop(0.7, rgba(c, i * 0.16));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
}

function drawBeam(ctx, s, ox, oy, time) {
  if (!Array.isArray(s.points) || s.points.length < 3) return;
  const b = shapeBounds(s);
  const x0 = ox + b.x, y0 = oy + b.y, x1 = x0 + b.w, y1 = y0 + b.h;
  const fade = s.fade || 'down';
  const g = fade === 'up' ? ctx.createLinearGradient(0, y1, 0, y0)
    : fade === 'left' ? ctx.createLinearGradient(x1, 0, x0, 0)
      : fade === 'right' ? ctx.createLinearGradient(x0, 0, x1, 0)
        : ctx.createLinearGradient(0, y0, 0, y1);
  const c = s.color || '#ffffff';
  const i = lightIntensity(s, time);
  g.addColorStop(0, rgba(c, i));
  g.addColorStop(0.6, rgba(c, i * 0.4));
  g.addColorStop(1, rgba(c, 0));
  ctx.globalCompositeOperation = BLEND_OP[s.blend] || 'screen';
  tracePoints(ctx, s.points, ox, oy);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
}

function drawSoftShadow(ctx, s, ox, oy) {
  const rx = Math.abs(s.w) / 2, ry = Math.abs(s.h) / 2;
  if (!(rx > 0 && ry > 0)) return;
  const c = s.color || '#000000';
  const i = num(s.intensity, 0.45);
  ctx.translate(ox + s.x + s.w / 2, oy + s.y + s.h / 2);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, rgba(c, i));
  g.addColorStop(0.55, rgba(c, i * 0.7));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
}

/** Particles are stateless: each one's position is a function of its index and the clock. */
function drawParticles(ctx, s, ox, oy, time) {
  const count = Math.max(0, Math.min(400, Math.round(num(s.count, 20))));
  const x0 = ox + s.x, y0 = oy + s.y, w = Math.abs(s.w) || 1, h = Math.abs(s.h) || 1;
  const t = (time / 1000) * num(s.speed, 1);
  const size = Math.max(1, Math.round(num(s.size, 1)));
  const seed = seedOf(s);
  const base = ctx.globalAlpha;
  const colour = s.color || '#ffffff';
  ctx.fillStyle = colour;
  const dot = (x, y, a, sz = size) => {
    if (a <= 0.01) return;
    ctx.globalAlpha = base * Math.min(1, a);
    ctx.fillRect(Math.round(x), Math.round(y), sz, sz);
  };
  for (let i = 0; i < count; i++) {
    const a = (k) => rand01(seed, i, k);
    switch (s.kind) {
      case 'steam': {
        const life = 1.4 + a(0);
        const ph = mod(t / life + a(1), 1);
        const x = x0 + w / 2 + (a(2) - 0.5) * w * ph + Math.sin(ph * 7 + a(3) * 6) * 1.5;
        const fadeIn = ph < 0.15 ? ph / 0.15 : 1;
        dot(x, y0 + h - ph * h, (1 - ph) * fadeIn * 0.7, size + (ph > 0.55 ? 1 : 0));
        break;
      }
      case 'bubbles': {
        const y = y0 + h - mod(t * (5 + a(0) * 9) + a(1) * h, h);
        dot(x0 + a(2) * w + Math.sin(t * 4 + a(3) * 6) * 0.8, y, 0.85);
        break;
      }
      case 'twinkle': {
        const period = 0.25 + a(2) * 2.4;
        const on = mod(t / period + a(3), 1) < 0.35 + a(4) * 0.5;
        if (!on) break;
        if (a(5) < 0.18) ctx.fillStyle = shade(colour, 0.55);
        dot(x0 + Math.floor(a(0) * w), y0 + Math.floor(a(1) * h / 2) * 2, 1);
        ctx.fillStyle = colour;
        break;
      }
      case 'sparks': {
        const life = 0.5 + a(0) * 0.5;
        const ph = mod(t / life + a(1), 1);
        dot(x0 + w / 2 + (a(2) - 0.5) * w * ph * 1.4, y0 + a(3) * h * 0.2 + ph * ph * h, 1 - ph);
        break;
      }
      case 'mist': {
        const rx = 6 + a(4) * 12, ry = 1.5 + a(5) * 3;
        const x = x0 + mod(a(0) * (w + 2 * rx) + t * (3 + a(1) * 5), w + 2 * rx) - rx;
        const y = y0 + a(2) * h + Math.sin(t * 0.6 + a(3) * 6) * 2;
        ctx.globalAlpha = base * 0.07;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'rain':
        dot(x0 + mod(a(0) * w - t * 25, w), y0 + mod(a(1) * h + t * (140 + a(2) * 50), h), 0.55, 1);
        ctx.globalAlpha = base * 0.35;
        ctx.fillRect(Math.round(x0 + mod(a(0) * w - t * 25, w)), Math.round(y0 + mod(a(1) * h + t * (140 + a(2) * 50), h)) + 1, 1, 2);
        break;
      case 'snow':
        dot(x0 + mod(a(0) * w + Math.sin(t * 0.8 + a(1) * 6) * 4, w), y0 + mod(a(2) * h + t * (9 + a(3) * 12), h), 0.9);
        break;
      default: { // dust: slow drifting motes that catch the light
        const x = x0 + mod(a(0) * w + Math.sin(t * 0.35 + a(1) * 6.28) * 4 + t * (a(2) - 0.5) * 2, w);
        const y = y0 + mod(a(3) * h + t * (0.6 + a(4) * 1.6) * (a(5) > 0.5 ? 1 : -1), h);
        dot(x, y, 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(t * (1 + a(4) * 2) + a(1) * 10)));
      }
    }
  }
  ctx.globalAlpha = base;
}

/** Draw one shape offset by (ox, oy). `getImage(src)` returns a loaded image or null. */
export function drawShape(ctx, s, ox = 0, oy = 0, time = 0, getImage = null) {
  if (!s || !shapeVisible(s, time)) return;
  ctx.save();
  const alpha = s.alpha === undefined || s.alpha === null || s.alpha === '' ? 1 : Number(s.alpha);
  if (alpha < 1) ctx.globalAlpha *= Math.max(0, alpha);
  const lw = Number(s.lw) || 1;
  switch (s.type) {
    case 'rect': {
      const x = ox + s.x, y = oy + s.y;
      if (s.fill) {
        ctx.beginPath();
        ctx.rect(x, y, s.w, s.h);
        ctx.fillStyle = paint(ctx, s, { x, y, w: s.w, h: s.h });
        ctx.fill();
        applyTexture(ctx, s, ox, oy);
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = lw;
        ctx.strokeRect(x + lw / 2, y + lw / 2, Math.max(0, s.w - lw), Math.max(0, s.h - lw));
      }
      break;
    }
    case 'ellipse': {
      const rx = Math.abs(s.w) / 2, ry = Math.abs(s.h) / 2;
      const cx = ox + s.x + s.w / 2, cy = oy + s.y + s.h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      if (s.fill) {
        ctx.fillStyle = paint(ctx, s, { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 });
        ctx.fill();
        applyTexture(ctx, s, ox, oy);
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = lw;
        ctx.stroke();
      }
      break;
    }
    case 'poly': {
      if (!Array.isArray(s.points) || s.points.length < 2) break;
      tracePoints(ctx, s.points, ox, oy);
      ctx.closePath();
      if (s.fill) {
        const b = shapeBounds(s);
        ctx.fillStyle = paint(ctx, s, { x: ox + b.x, y: oy + b.y, w: b.w, h: b.h });
        ctx.fill();
        applyTexture(ctx, s, ox, oy);
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = lw;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      break;
    }
    case 'line': {
      if (!Array.isArray(s.points) || s.points.length < 2) break;
      tracePoints(ctx, s.points, ox, oy);
      ctx.strokeStyle = s.stroke || '#fff';
      ctx.lineWidth = lw;
      ctx.lineCap = 'square';
      ctx.lineJoin = 'round';
      ctx.stroke();
      break;
    }
    case 'text': {
      const size = Number(s.size) || 8;
      if (!s.font || s.font === 'pixel') {
        ctx.fillStyle = s.fill || '#fff';
        drawPixelText(ctx, s.text, ox + s.x, oy + s.y, size, s.align);
        break;
      }
      ctx.font = `bold ${size}px ${FONT_FAMILY[s.font] || FONT_FAMILY.mono}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = s.align || 'left';
      ctx.fillStyle = s.fill || '#fff';
      ctx.fillText(String(s.text ?? ''), ox + s.x, oy + s.y);
      break;
    }
    case 'grid': {
      const cols = Math.max(1, Math.round(s.cols || 1));
      const rows = Math.max(1, Math.round(s.rows || 1));
      const v = Math.min(0.95, Math.max(0, Number(s.vanish) || 0));
      const x = ox + s.x, y = oy + s.y, w = s.w, h = s.h;
      const inset = (w * v) / 2;
      ctx.strokeStyle = s.stroke || '#0004';
      ctx.lineWidth = lw;
      ctx.beginPath();
      for (let i = 0; i <= cols; i++) {
        const bx = x + (w * i) / cols;
        const tx = x + inset + ((w - 2 * inset) * i) / cols;
        ctx.moveTo(tx, y);
        ctx.lineTo(bx, y + h);
      }
      for (let j = 0; j <= rows; j++) {
        const t = Math.pow(j / rows, 1 + v * 1.4);
        const yy = y + h * t;
        const ins = inset * (1 - t);
        ctx.moveTo(x + ins, yy);
        ctx.lineTo(x + w - ins, yy);
      }
      ctx.stroke();
      break;
    }
    case 'image': {
      const img = s.src && getImage ? getImage(s.src) : null;
      if (img) ctx.drawImage(img, ox + s.x, oy + s.y, s.w, s.h);
      else if (!s.src || !getImage) {
        ctx.strokeStyle = '#f0f';
        ctx.strokeRect(ox + s.x + 0.5, oy + s.y + 0.5, s.w - 1, s.h - 1);
      }
      break;
    }
    case 'light': drawLight(ctx, s, ox, oy, time); break;
    case 'beam': drawBeam(ctx, s, ox, oy, time); break;
    case 'shadow': drawSoftShadow(ctx, s, ox, oy); break;
    case 'particles': drawParticles(ctx, s, ox, oy, time); break;
    default:
  }
  ctx.restore();
}

/**
 * Draw a shape list. When `lights` is an array, brightening lights are pushed
 * onto it (with their offset) for the scene's lighting pass instead of drawn.
 */
export function drawShapes(ctx, shapes, ox, oy, time, getImage, lights = null) {
  if (!Array.isArray(shapes)) return;
  for (const s of shapes) {
    if (lights && isDeferredLight(s)) lights.push({ s, ox, oy });
    else drawShape(ctx, s, ox, oy, time, getImage);
  }
}

/** Bounding box of a shape in its own coordinate space (for editor hit tests). */
export function shapeBounds(s) {
  if (!s) return { x: 0, y: 0, w: 0, h: 0 };
  if (SHAPES[s.type]?.points) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of s.points || []) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  if (s.type === 'text') {
    const size = Number(s.size) || 8;
    const pixel = !s.font || s.font === 'pixel';
    const w = pixel ? pixelTextWidth(s.text, size) : String(s.text ?? '').length * size * 0.62;
    const h = pixel ? 5 * pixelTextScale(size) : size;
    const x = s.align === 'center' ? s.x - w / 2 : s.align === 'right' ? s.x - w : s.x;
    return { x, y: s.y, w, h };
  }
  return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) };
}

// ------------------------------------------------------------------ colours

function hexToRgb(hex) {
  let h = String(hex || '#888').replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [136, 136, 136];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Lighten (amt > 0) or darken (amt < 0) a hex colour; amt in -1..1. */
export function shade(hex, amt) {
  const [r, g, b] = hexToRgb(hex);
  const f = (c) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt);
  return `#${[f(r), f(g), f(b)].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`;
}

// ------------------------------------------------------------------ actors

const spriteCache = new Map();

function makeCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  return null;
}

export function getActorSprite(app, dir, frame = 0, talking = false, blink = false) {
  const d = dir === 'left' ? 'right' : dir || 'down';
  const key = JSON.stringify([app, d, frame, !!talking, !!blink]);
  let c = spriteCache.get(key);
  if (c) return c;
  c = makeCanvas(SPRITE_W, SPRITE_H);
  if (!c) return null;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  paintSprite(ctx, app, d, frame, talking, blink);
  if (spriteCache.size > 2000) spriteCache.clear();
  spriteCache.set(key, c);
  return c;
}

const blinkSeeds = new WeakMap();
/** Actors blink for ~130 ms every few seconds, each on their own rhythm. */
export function isBlinking(app, time) {
  if (!app || typeof app !== 'object') return false;
  let seed = blinkSeeds.get(app);
  if (seed === undefined) {
    seed = 0;
    for (const ch of JSON.stringify(app)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    blinkSeeds.set(app, seed);
  }
  const period = 3200 + (seed % 2400);
  return (time + (seed % period)) % period < 130;
}

/** Draw an actor with its feet at (x, y). */
export function drawActor(ctx, app, x, y, scale = 1, dir = 'down', frame = 0, talking = false, blink = false) {
  const sprite = getActorSprite(app, dir, frame, talking, blink);
  const w = Math.max(1, Math.round(SPRITE_W * scale));
  const h = Math.max(1, Math.round(SPRITE_H * scale));
  const dx = Math.round(x - w / 2);
  const dy = Math.round(y - h);
  // soft contact shadow
  ctx.save();
  const rx = w * 0.5, ry = Math.max(1.2, 2.6 * scale);
  ctx.translate(x, y - 0.5);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, 'rgba(0,0,0,0.42)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.26)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
  if (!sprite) return;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (dir === 'left') {
    ctx.translate(dx + w, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(sprite, 0, 0, w, h);
  } else {
    ctx.drawImage(sprite, dx, dy, w, h);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ scenes

export function scaleAt(scene, y) {
  const s = scene?.scale;
  if (!s || s.nearY === s.farY) return s?.near ?? 1;
  const t = Math.max(0, Math.min(1, (y - s.farY) / (s.nearY - s.farY)));
  return s.far + (s.near - s.far) * t;
}

export function actorRect(scene, x, y) {
  const s = scaleAt(scene, y);
  const w = SPRITE_W * s;
  const h = SPRITE_H * s;
  return { x: x - w / 2, y: y - h, w, h };
}

/** Hotspot rect of an object at position p (actors derive theirs from the sprite). */
export function objectRect(scene, obj, p = obj) {
  if (obj.kind === 'actor') return actorRect(scene, p.x, p.y);
  return { x: p.x, y: p.y, w: obj.w || 0, h: obj.h || 0 };
}

export function objectBaseline(obj, p = obj) {
  if (obj.kind === 'actor') return p.y;
  if (obj.baseline !== undefined && obj.baseline !== null && obj.baseline !== '') {
    return Number(obj.baseline) + (p.y - obj.y);
  }
  return p.y + (obj.h || 0);
}

/**
 * Composite a whole scene. Options:
 *   time, getImage(src), editor (draw hidden objects faded),
 *   isHidden(obj), objPos(obj) -> {x,y}, actorAnim(obj) -> {dir, frame, talking},
 *   player: { x, y, dir, frame, talking, appearance } | null
 */
export function renderScene(ctx, game, sceneId, o = {}) {
  const scene = game?.scenes?.[sceneId];
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (!scene) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    ctx.restore();
    return;
  }
  const time = o.time || 0;
  const getImage = o.getImage || null;
  const isHidden = o.isHidden || ((obj) => !!obj.hidden);
  const objPos = o.objPos || ((obj) => ({ x: obj.x, y: obj.y }));
  const actorAnim = o.actorAnim || ((obj) => ({ dir: obj.dir || 'down', frame: 0, talking: false }));

  const lights = [];
  ctx.fillStyle = scene.bgColor || '#000';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  drawShapes(ctx, scene.background, 0, 0, time, getImage, lights);

  const drawObj = (obj) => {
    const hidden = isHidden(obj);
    if (hidden && !o.editor) return;
    ctx.save();
    if (hidden) ctx.globalAlpha = 0.3;
    const p = objPos(obj);
    if (obj.kind === 'actor') {
      const ch = game.characters?.[obj.character];
      const a = actorAnim(obj);
      drawActor(ctx, ch?.appearance, p.x, p.y, scaleAt(scene, p.y), a.dir, a.frame, a.talking, isBlinking(ch?.appearance, time));
    } else {
      // a hidden object's lights stay off, even in the editor
      drawShapes(ctx, obj.art, p.x, p.y, time, getImage, hidden ? [] : lights);
    }
    ctx.restore();
  };

  const objects = scene.objects || [];
  const layerOf = (obj) => obj.layer || 'sort';
  for (const obj of objects) if (layerOf(obj) === 'back') drawObj(obj);

  const sorted = [];
  for (const obj of objects) {
    if (layerOf(obj) !== 'sort') continue;
    sorted.push({ y: objectBaseline(obj, objPos(obj)), draw: () => drawObj(obj) });
  }
  if (o.player) {
    const pl = o.player;
    sorted.push({
      y: pl.y,
      draw: () => drawActor(ctx, pl.appearance, pl.x, pl.y, scaleAt(scene, pl.y), pl.dir, pl.frame, pl.talking, isBlinking(pl.appearance, time)),
    });
  }
  sorted.sort((a, b) => a.y - b.y);
  for (const e of sorted) e.draw();

  for (const obj of objects) if (layerOf(obj) === 'front') drawObj(obj);
  if (o.lighting !== false) applyLighting(ctx, scene, lights, time);
  ctx.restore();
}

/**
 * Scene lighting, after everything is drawn:
 *   1. ambient: multiply the frame by a tint (strength 0 = off, 1 = full tint),
 *   2. lights: add the deferred glows and beams on top, so lamps and screens
 *      light up the actors standing near them,
 *   3. vignette: darken the corners.
 */
function applyLighting(ctx, scene, lights, time) {
  const L = scene.lighting || {};
  const strength = Math.max(0, Math.min(1, num(L.strength, 0)));
  ctx.save();
  if (strength > 0) {
    const [r, g, b] = hexToRgb(L.ambient || '#000000');
    const mix = (c) => Math.round(255 + (c - 255) * strength);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${mix(r)},${mix(g)},${mix(b)})`;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  }
  ctx.restore();
  for (const l of lights) drawShape(ctx, l.s, l.ox, l.oy, time);
  const v = Math.max(0, Math.min(1, num(L.vignette, 0)));
  if (v > 0) {
    ctx.save();
    const g = ctx.createRadialGradient(SCREEN_W / 2, SCREEN_H / 2, SCREEN_H * 0.35, SCREEN_W / 2, SCREEN_H / 2, SCREEN_W * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${v})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    ctx.restore();
  }
}

/** Lazy image loader keyed by asset name. */
export function createImageCache(baseUrl) {
  const cache = new Map();
  return (src) => {
    if (!src || typeof Image === 'undefined') return null;
    let entry = cache.get(src);
    if (!entry) {
      const img = new Image();
      entry = { img, ok: false };
      img.onload = () => { entry.ok = true; };
      img.src = /^(https?:|data:|\/)/.test(src) ? src : `${baseUrl}/${encodeURIComponent(src)}`;
      cache.set(src, entry);
    }
    return entry.ok ? entry.img : null;
  };
}
