// Procedural actor sprites: 16x40 pixels, painted from an appearance record.
//
// The look aims at late-80s/early-90s VGA adventure characters: flat colour
// ramps lit from the upper left, a selective outline (each edge pixel takes a
// darkened copy of the colour it borders, rather than flat black), and small
// faces with eyebrows, a nose and a mouth that opens when talking.
//
// dir: down | up | right (left is mirrored at draw time)
// frame: 0 = standing, 1 / 2 = walk poses (the runtime cycles 1,0,2,0)

import { defaultAppearance } from './schema.js';

export const SPRITE_W = 16;
export const SPRITE_H = 40;

function hexToRgb(hex) {
  let h = String(hex || '#888').replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [136, 136, 136];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shade(hex, amt) {
  const [r, g, b] = hexToRgb(hex);
  const f = (c) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt);
  return `#${[f(r), f(g), f(b)].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`;
}

/** A four-step colour ramp: highlight, base, shadow, deep shadow. */
const ramp = (hex) => ({ l: shade(hex, 0.2), b: hex, d: shade(hex, -0.24), dd: shade(hex, -0.42) });

const EYE = '#1b1622';
const MOUTH = '#5b1c1c';
const LENS = '#bfe4ff';
const FRAME = '#1c1c22';

export function paintSprite(ctx, appearance, dir = 'down', frame = 0, talking = false, blink = false) {
  const A = { ...defaultAppearance(), ...(appearance || {}) };
  const extras = new Set(A.extras || []);
  const outfit = A.outfit || 'sweater';
  const style = A.hairStyle || 'short';
  const skin = ramp(A.skin);
  const hair = ramp(A.hair);
  const shirt = ramp(A.shirt);
  const pants = ramp(A.pants);
  const shoes = ramp(A.shoes);
  const jacket = ramp(A.jacket || '#3d4452');
  const capC = ramp(shade(outfit === 'jacket' ? A.jacket : A.shirt, -0.15));
  // what the arms and body are covered by
  const body = outfit === 'jacket' ? jacket : shirt;
  const sleeve = body;
  const shortSleeves = outfit === 'tee';

  const px = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const clear = (x, y, w = 1, h = 1) => ctx.clearRect(x, y, w, h);

  if (dir === 'right') sideView();
  else frontBack(dir === 'up');
  outlinePass(ctx);
  return;

  // ------------------------------------------------------------------ front / back
  function frontBack(back) {
    // hair that hangs behind the body
    if (style === 'long') px(4, 4, 8, 11, back ? hair.b : hair.d);
    if (style === 'curly') px(3, 2, 10, 9, hair.d);

    // legs: lit from the left. A lifted leg (walking) ends higher.
    const lLift = frame === 1 ? 2 : 0;
    const rLift = frame === 2 ? 2 : 0;
    leg(4, lLift, true);
    leg(9, rLift, false);
    px(4, 23, 8, 3, pants.b); // hips
    px(10, 23, 2, 3, pants.d);
    px(7, 25, 2, 1, pants.dd);

    // arms swing opposite the legs
    const lArm = frame === 2 ? 1 : 0;
    const rArm = frame === 1 ? 1 : 0;
    arm(2, lArm, sleeve.b, sleeve.d);
    arm(12, rArm, sleeve.d, sleeve.dd);

    // torso, with rounded shoulders
    px(4, 12, 8, 11, body.b);
    px(4, 13, 1, 9, body.l);
    px(10, 13, 2, 10, body.d);
    clear(4, 12); clear(11, 12);
    torsoDetails(back);
    px(7, 11, 2, 1, skin.d); // neck

    // head
    px(5, 3, 6, 8, skin.b);
    px(10, 4, 1, 6, skin.d);
    px(6, 10, 4, 1, skin.d);
    clear(5, 10); clear(10, 10);
    px(4, 6, 1, 2, skin.b); // ears
    px(11, 6, 1, 2, skin.d);
    if (back) backHair();
    else { face(); frontHair(); }
    headExtras(back);
  }

  function leg(x, lift, left) {
    const len = 11 - lift;
    px(x, 26, 3, len, pants.b);
    px(left ? x : x + 2, 26, 1, len, left ? pants.l : pants.d);
    px(left ? x + 2 : x, 27, 1, len - 1, pants.d);
    if (lift) px(x, 30, 3, 1, pants.d); // bent knee
    const sx = left ? x - 1 : x;
    px(sx, 37 - lift, 4, 3, shoes.b);
    px(sx, 37 - lift, 4, 1, shoes.l);
    px(sx, 39 - lift, 4, 1, shoes.dd);
  }

  function arm(x, drop, outer, inner) {
    const left = x < 8;
    px(x, 12 + drop, 2, 10, outer);
    px(left ? x + 1 : x, 13 + drop, 1, 9, inner);
    if (shortSleeves) {
      px(x, 16 + drop, 2, 6, skin.b);
      px(left ? x + 1 : x, 16 + drop, 1, 6, skin.d);
    } else if (outfit !== 'jacket') {
      px(x, 21 + drop, 2, 1, shirt.dd); // cuff
    }
    px(x, 22 + drop, 2, 2, skin.b);
    px(x, 23 + drop, 2, 1, skin.d);
  }

  function torsoDetails(back) {
    if (back) {
      if (outfit === 'hoodie') { px(5, 12, 6, 3, shirt.d); px(6, 13, 4, 1, shirt.dd); px(4, 23, 8, 1, shirt.d); }
      if (outfit === 'jacket') { px(7, 13, 1, 10, jacket.d); px(4, 23, 8, 1, jacket.b); }
      if (outfit === 'sweater') px(4, 22, 8, 1, shirt.d);
      if (outfit === 'tee' || outfit === 'shirt' || outfit === 'uniform') belt();
      return;
    }
    switch (outfit) {
      case 'tee':
        px(7, 12, 2, 1, skin.b);
        belt();
        break;
      case 'shirt':
        px(7, 12, 2, 1, skin.b);
        px(6, 12, 1, 2, shirt.l); px(9, 12, 1, 2, shirt.l);
        for (let y = 15; y <= 21; y += 3) px(7, y, 1, 1, shirt.dd);
        belt();
        break;
      case 'hoodie':
        px(5, 11, 2, 1, shirt.d); px(9, 11, 2, 1, shirt.d); // hood around the neck
        px(6, 13, 1, 3, shirt.l); px(9, 13, 1, 3, shirt.l); // drawstrings
        px(5, 18, 6, 1, shirt.d); px(5, 19, 1, 3, shirt.d); px(10, 19, 1, 3, shirt.d); // pocket
        px(4, 23, 8, 1, shirt.d);
        break;
      case 'jacket':
        px(7, 12, 2, 11, shirt.b);
        px(7, 12, 2, 1, shirt.l);
        px(6, 12, 1, 3, jacket.l); px(9, 12, 1, 3, jacket.d); // lapels
        px(4, 23, 8, 1, jacket.b); px(7, 23, 2, 1, pants.d);
        break;
      case 'uniform':
        px(7, 12, 2, 1, skin.b);
        px(6, 12, 1, 2, shirt.l); px(9, 12, 1, 2, shirt.l);
        px(4, 13, 2, 1, shirt.dd); px(10, 13, 2, 1, shirt.dd); // epaulettes
        px(5, 15, 2, 2, shirt.d); // pocket
        px(9, 15, 2, 2, '#d8b23a'); px(9, 15, 1, 1, '#fff2a8'); // badge
        for (let y = 15; y <= 21; y += 3) px(8, y, 1, 1, shirt.dd);
        belt('#16161a');
        break;
      default: // sweater
        px(6, 12, 4, 1, shirt.d);
        px(4, 22, 8, 1, shirt.d);
    }
    if (extras.has('tie')) { px(7, 12, 2, 1, '#7d1913'); px(7, 13, 2, 6, '#b3261e'); px(7, 13, 1, 6, '#cf3a2f'); px(7, 19, 2, 1, '#7d1913'); }
    if (extras.has('lanyard')) {
      px(5, 12, 1, 4, '#2a6fdb'); px(10, 12, 1, 4, '#2a6fdb'); px(6, 16, 4, 1, '#2a6fdb');
      px(6, 17, 4, 3, '#f4f4f4'); px(6, 17, 4, 1, '#2a6fdb'); px(7, 19, 2, 1, '#9aa3ad');
    }
  }

  function belt(colour = '#3a2a1e') {
    px(4, 23, 8, 1, colour);
    px(7, 23, 2, 1, '#c9a227');
  }

  function face() {
    // eyebrows, eyes (or a blink), nose shadow, mouth
    px(6, 5, 1, 1, hair.d); px(9, 5, 1, 1, hair.d);
    if (blink) { px(6, 6, 1, 1, skin.d); px(9, 6, 1, 1, skin.d); }
    else { px(6, 6, 1, 1, EYE); px(9, 6, 1, 1, EYE); }
    px(8, 8, 1, 1, skin.d);
    if (talking) { px(7, 9, 2, 2, MOUTH); px(7, 9, 2, 1, '#f2e8e0'); }
    else px(7, 9, 2, 1, shade(A.skin, -0.4));
    if (extras.has('beard')) {
      px(5, 8, 6, 3, hair.b); px(5, 8, 1, 2, hair.d); px(6, 8, 4, 1, hair.d);
      px(7, 9, 2, 1, talking ? MOUTH : hair.dd);
    }
    if (extras.has('glasses')) {
      px(5, 6, 6, 1, FRAME);
      px(6, 6, 1, 1, LENS); px(9, 6, 1, 1, LENS);
      if (!blink) { px(6, 6, 1, 1, EYE); px(9, 6, 1, 1, EYE); }
      px(5, 5, 2, 1, FRAME); px(9, 5, 2, 1, FRAME); // rims above the eyes
    }
  }

  function frontHair() {
    switch (style) {
      case 'bald':
        px(6, 3, 2, 1, skin.l);
        px(4, 5, 1, 2, hair.b); px(11, 5, 1, 2, hair.d);
        return;
      case 'curly':
        px(3, 1, 10, 4, hair.b);
        px(3, 5, 2, 5, hair.b); px(11, 5, 2, 5, hair.d);
        px(5, 4, 6, 1, hair.b);
        for (const [x, y] of [[4, 1], [7, 1], [10, 2], [5, 3], [8, 3], [3, 6]]) px(x, y, 1, 1, hair.l);
        for (const [x, y] of [[6, 2], [9, 1], [11, 3], [4, 8], [12, 7]]) px(x, y, 1, 1, hair.d);
        return;
      default: {
        px(5, 2, 6, 2, hair.b);
        px(4, 3, 1, 3, hair.b); px(11, 3, 1, 3, hair.d);
        px(5, 4, 2, 1, hair.b); px(9, 4, 2, 1, hair.d); // fringe, parted
        px(6, 2, 2, 1, hair.l);
        if (style === 'long') { px(4, 3, 1, 11, hair.b); px(11, 3, 1, 11, hair.d); px(4, 6, 1, 2, hair.b); }
        if (style === 'bun') { px(6, 0, 4, 2, hair.b); px(7, 0, 1, 1, hair.l); }
        if (style === 'spiky') { px(5, 1, 1, 1, hair.b); px(7, 0, 1, 2, hair.b); px(9, 0, 1, 2, hair.l); px(10, 1, 1, 1, hair.b); px(6, 1, 1, 1, hair.l); }
        if (style === 'ponytail') px(11, 2, 1, 2, hair.d);
      }
    }
  }

  function backHair() {
    if (style === 'bald') {
      px(5, 3, 6, 3, skin.b); px(6, 3, 2, 1, skin.l);
      px(5, 6, 6, 2, hair.b);
      return;
    }
    if (style === 'curly') {
      px(3, 1, 10, 10, hair.b);
      for (const [x, y] of [[4, 2], [7, 1], [10, 3], [5, 5], [9, 6], [6, 8]]) px(x, y, 1, 1, hair.l);
      for (const [x, y] of [[6, 3], [11, 6], [4, 7], [8, 9]]) px(x, y, 1, 1, hair.d);
      return;
    }
    // head-shaped: full width above the ears, narrower between them
    px(5, 2, 6, 1, hair.b);
    px(4, 3, 8, 3, hair.b);
    px(5, 6, 6, 4, hair.b);
    px(6, 2, 3, 1, hair.l); px(5, 3, 1, 3, hair.l);
    px(10, 3, 2, 3, hair.d); px(10, 6, 1, 4, hair.d);
    px(6, 10, 4, 1, hair.d);
    if (style === 'long') { px(4, 6, 8, 8, hair.b); px(5, 6, 1, 6, hair.l); px(10, 6, 2, 8, hair.d); px(5, 13, 6, 1, hair.d); }
    if (style === 'bun') { px(6, 0, 4, 3, hair.b); px(7, 0, 1, 1, hair.l); px(6, 2, 4, 1, hair.d); }
    if (style === 'spiky') { px(5, 1, 1, 1, hair.b); px(7, 0, 1, 2, hair.b); px(9, 0, 1, 2, hair.b); px(10, 1, 1, 1, hair.b); }
    if (style === 'ponytail') { px(7, 9, 2, 1, hair.dd); px(7, 10, 2, 6, hair.b); px(7, 10, 1, 5, hair.l); }
  }

  function headExtras(back) {
    if (extras.has('cap')) {
      px(4, 1, 8, 3, capC.b); px(5, 1, 3, 1, capC.l); px(10, 2, 2, 2, capC.d);
      if (!back) px(3, 4, 10, 1, capC.dd);
      else px(6, 4, 4, 1, capC.d);
    }
    if (extras.has('headset')) {
      px(4, 1, 8, 1, '#26262c');
      px(3, 5, 2, 3, '#26262c'); px(11, 5, 2, 3, '#26262c');
      px(3, 5, 1, 1, '#4a4a55');
      if (!back) { px(10, 8, 1, 1, '#26262c'); px(9, 9, 2, 1, '#26262c'); }
    }
  }

  // ------------------------------------------------------------------ side (facing right)
  function sideView() {
    if (style === 'long') px(4, 4, 4, 11, hair.d);
    if (style === 'curly') px(3, 1, 8, 10, hair.d);
    if (style === 'ponytail') { px(3, 4, 2, 6, hair.b); px(3, 4, 1, 5, hair.l); px(4, 4, 1, 1, hair.dd); }

    // back arm, behind the body
    if (frame === 1) { px(4, 13, 2, 8, sleeve.dd); px(3, 21, 2, 2, skin.d); }
    else if (frame === 2) { px(9, 13, 2, 8, sleeve.dd); px(10, 21, 2, 2, skin.d); }

    // legs
    if (frame === 0) {
      px(6, 26, 4, 11, pants.b);
      px(6, 26, 1, 11, pants.d);
      px(9, 27, 1, 10, pants.d);
      px(6, 37, 6, 3, shoes.b); px(6, 37, 6, 1, shoes.l); px(6, 39, 6, 1, shoes.dd);
    } else {
      const near = pants.b, far = pants.dd;
      // far leg
      const fx = frame === 1 ? -1 : 1;
      px(6 - fx, 26, 3, 5, far); px(6 - 2 * fx, 31, 3, 6, far);
      px(5 - 2 * fx, 37, 5, 3, shoes.d);
      // near leg
      px(6 + fx, 26, 3, 5, near); px(6 + 2 * fx, 31, 3, 6, near);
      px(8 + fx, 27, 1, 4, pants.d); px(8 + 2 * fx, 31, 1, 6, pants.d);
      px(6 + 2 * fx, 37, 5, 3, shoes.b); px(6 + 2 * fx, 37, 5, 1, shoes.l); px(6 + 2 * fx, 39, 5, 1, shoes.dd);
    }
    px(5, 23, 6, 3, pants.b); // hips
    px(5, 23, 1, 3, pants.d);

    // torso
    px(5, 12, 6, 11, body.b);
    px(5, 12, 1, 11, body.d);
    px(10, 13, 1, 9, body.l);
    clear(5, 12);
    switch (outfit) {
      case 'hoodie': px(4, 11, 3, 3, shirt.d); px(9, 18, 2, 3, shirt.d); px(5, 23, 6, 1, shirt.d); break;
      case 'jacket': px(10, 12, 1, 11, shirt.b); px(9, 12, 1, 3, jacket.l); px(5, 23, 6, 1, jacket.b); break;
      case 'uniform': px(9, 15, 2, 2, '#d8b23a'); px(10, 12, 1, 2, shirt.l); px(5, 23, 6, 1, '#16161a'); break;
      case 'shirt': px(10, 12, 1, 2, shirt.l); px(5, 23, 6, 1, '#3a2a1e'); break;
      case 'tee': px(5, 23, 6, 1, '#3a2a1e'); break;
      default: px(5, 22, 6, 1, shirt.d);
    }
    if (extras.has('tie')) px(10, 12, 1, 7, '#b3261e');
    if (extras.has('lanyard')) { px(9, 12, 1, 5, '#2a6fdb'); px(9, 17, 2, 3, '#f4f4f4'); px(9, 17, 2, 1, '#2a6fdb'); }
    px(7, 11, 3, 1, skin.d); // neck

    // head in profile
    px(6, 3, 6, 8, skin.b);
    px(12, 6, 1, 2, skin.b); px(12, 7, 1, 1, skin.d); // nose
    px(7, 10, 4, 1, skin.d); clear(6, 10);
    px(7, 6, 1, 2, skin.d); // ear
    px(10, 5, 1, 1, hair.d); // brow
    px(10, 6, 1, 1, blink ? skin.d : EYE);
    if (talking) { px(10, 9, 2, 1, MOUTH); px(11, 8, 1, 1, '#f2e8e0'); }
    else px(10, 9, 2, 1, shade(A.skin, -0.4));

    // hair in profile
    if (style === 'bald') { px(7, 3, 2, 1, skin.l); px(6, 5, 1, 3, hair.b); }
    else if (style === 'curly') {
      px(4, 1, 8, 4, hair.b); px(4, 5, 3, 5, hair.b);
      for (const [x, y] of [[5, 1], [8, 2], [10, 1], [5, 6]]) px(x, y, 1, 1, hair.l);
      for (const [x, y] of [[7, 3], [4, 8], [6, 9]]) px(x, y, 1, 1, hair.d);
    } else {
      px(6, 2, 6, 2, hair.b); px(5, 3, 3, 4, hair.b); px(11, 3, 1, 1, hair.b);
      px(7, 2, 3, 1, hair.l); px(5, 6, 2, 1, hair.d);
      if (style === 'long') { px(5, 3, 3, 9, hair.b); px(5, 7, 1, 5, hair.d); }
      if (style === 'bun') { px(3, 2, 3, 3, hair.b); px(4, 2, 1, 1, hair.l); }
      if (style === 'spiky') { px(6, 1, 1, 1, hair.b); px(8, 0, 1, 2, hair.l); px(10, 1, 1, 1, hair.b); }
      if (style === 'ponytail') px(5, 3, 1, 2, hair.dd);
    }
    if (extras.has('beard')) { px(8, 8, 4, 3, hair.b); px(8, 8, 1, 2, hair.d); px(10, 9, 2, 1, talking ? MOUTH : hair.dd); }
    if (extras.has('glasses')) { px(8, 6, 4, 1, FRAME); px(10, 6, 1, 1, blink ? LENS : EYE); px(11, 6, 1, 1, LENS); }
    if (extras.has('cap')) { px(5, 1, 7, 3, capC.b); px(6, 1, 3, 1, capC.l); px(11, 4, 3, 1, capC.dd); }
    if (extras.has('headset')) { px(6, 1, 4, 1, '#26262c'); px(6, 5, 2, 3, '#26262c'); px(8, 8, 1, 1, '#26262c'); px(9, 9, 2, 1, '#26262c'); }

    // near arm, in front of the body
    if (frame === 1) armSide(8, 9, 1);
    else if (frame === 2) armSide(5, 4, -1);
    else armSide(7, 7, 0);
  }

  function armSide(x, hx, lean) {
    px(x, 13, 3, 4, sleeve.b);
    px(x + (lean > 0 ? 1 : 0), 17, 3, 4, shortSleeves ? skin.b : sleeve.b);
    px(x, 13, 1, 8, shortSleeves ? sleeve.d : sleeve.d);
    if (shortSleeves) px(x, 17, 1, 4, skin.d);
    px(hx, 21, 3, 2, skin.b);
    px(hx, 22, 3, 1, skin.d);
  }
}

/**
 * Selective outline: every transparent pixel touching the figure becomes a
 * darkened copy of the colour it touches. No-op where pixel access is missing.
 */
function outlinePass(ctx) {
  if (typeof ctx.getImageData !== 'function') return;
  const w = SPRITE_W, h = SPRITE_H;
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  const out = new Uint8ClampedArray(src);
  const at = (x, y) => (y * w + x) * 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = at(x, y);
      if (src[i + 3] !== 0) continue;
      let n = -1;
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = at(nx, ny);
        if (src[j + 3] !== 0) { n = j; break; }
      }
      if (n < 0) continue;
      out[i] = src[n] * 0.32;
      out[i + 1] = src[n + 1] * 0.3;
      out[i + 2] = src[n + 2] * 0.36;
      out[i + 3] = 255;
    }
  }
  img.data.set(out);
  ctx.putImageData(img, 0, 0);
}
