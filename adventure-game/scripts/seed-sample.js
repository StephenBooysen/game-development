#!/usr/bin/env node
// Generates the sample game "Five Nines: An On-Call Adventure" into
// games/five-nines/game.json. Everything here is ordinary Scenewright data;
// the script only exists so the art can be built with helper functions.
//
//   node scripts/seed-sample.js           # writes only if missing
//   node scripts/seed-sample.js --force   # overwrite (discards Designer edits!)
//   node scripts/seed-sample.js --stdout  # print instead of writing

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMAT } from '../public/shared/schema.js';
import { shade } from '../public/shared/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ------------------------------------------------------------ art helpers
const R = (x, y, w, h, fill, o = {}) => ({ type: 'rect', x, y, w, h, ...(fill ? { fill } : {}), ...o });
const E = (x, y, w, h, fill, o = {}) => ({ type: 'ellipse', x, y, w, h, ...(fill ? { fill } : {}), ...o });
const P = (points, fill, o = {}) => ({ type: 'poly', points, ...(fill ? { fill } : {}), ...o });
const L = (points, stroke, lw = 1, o = {}) => ({ type: 'line', points, stroke, lw, ...o });
const T = (x, y, text, size, fill, o = {}) => ({ type: 'text', x, y, text, size, fill, align: 'left', font: 'pixel', ...o });
const G = (x, y, w, h, cols, rows, vanish, stroke, o = {}) => ({ type: 'grid', x, y, w, h, cols, rows, vanish, stroke, lw: 1, ...o });
const named = (name, shape) => ({ name, ...shape });
// lighting and atmosphere
const GLOW = (x, y, w, h, color, intensity = 0.5, o = {}) => ({ type: 'light', x, y, w, h, color, intensity, blend: 'screen', ...o });
const BEAM = (points, color, intensity = 0.25, o = {}) => ({ type: 'beam', points, color, intensity, blend: 'screen', fade: 'down', ...o });
const SHADOW = (x, y, w, h, intensity = 0.45, o = {}) => ({ type: 'shadow', x, y, w, h, color: '#000000', intensity, ...o });
const FX = (kind, x, y, w, h, color, count = 20, o = {}) => ({ type: 'particles', x, y, w, h, kind, count, color, speed: 1, size: 1, ...o });

let seed = 42;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

function desk(w = 84, top = '#8b6b4a', front = '#6e5238') {
  return [
    SHADOW(-8, 32, w + 16, 14, 0.5),
    P([[6, 0], [w - 6, 0], [w, 10], [0, 10]], top, { fill2: shade(top, 0.12), texture: 'wood', texAlpha: 0.35 }),
    L([[7, 0.5], [w - 7, 0.5]], shade(top, 0.45), 1, { alpha: 0.5 }),
    R(0, 10, w, 22, front, { fill2: shade(front, -0.25), texture: 'wood', texAlpha: 0.3 }),
    R(0, 10, w, 2, shade(front, -0.4)),
    R(w - 34, 14, 24, 16, shade(front, -0.12), { stroke: shade(front, -0.35), lw: 1 }),
    L([[w - 33, 22], [w - 11, 22]], shade(front, -0.35)),
    R(w - 26, 17, 8, 2, '#d8c39d'), R(w - 26, 25, 8, 2, '#d8c39d'),
    R(2, 32, 4, 8, '#33271b'),
    R(w - 6, 32, 4, 8, '#33271b'),
  ];
}

function deskMonitor(x, y, screen = '#14324d', glow = '#58a8ff') {
  return [
    R(x + 12, y + 17, 6, 3, '#2a2d33'),
    R(x + 8, y + 20, 14, 2, '#2a2d33', { fill2: '#16181c' }),
    R(x, y, 30, 18, '#22272f', { fill2: '#121519' }),
    R(x + 2, y + 2, 26, 13, screen, { fill2: shade(screen, -0.4), texture: 'scanlines', texColor: '#000000', texAlpha: 0.3 }),
    R(x + 2, y + 2, 26, 1, '#ffffff', { alpha: 0.14 }),
    R(x + 27, y + 15, 1, 1, '#3ddc84'),
    GLOW(x - 14, y - 8, 58, 40, glow, 0.26),
  ];
}

function door(x, y, w, h, colour, o = {}) {
  const out = [
    R(x - 3, y - 3, w + 6, h + 3, '#33383f'),
    R(x, y, w, h, colour, { fill2: o.fill2 || shade(colour, -0.22), texture: o.texture ?? 'wood', texAlpha: 0.22 }),
    L([[x + 1, y + 1], [x + 1, y + h]], shade(colour, 0.3), 1, { alpha: 0.6 }),
    R(x + 4, y + h * 0.62, w - 8, h * 0.3, null, { stroke: shade(colour, -0.3), lw: 1 }),
    R(x + w - 7, y + h * 0.5, 4, 2, '#e0d6b8'), R(x + w - 7, y + h * 0.5 + 2, 4, 1, '#8c8268'),
  ];
  if (o.window === 'round') out.push(E(x + 7, y + 7, 13, 13, '#bfe3ef', { fill2: '#7fb2c6', stroke: '#33383f', lw: 1 }), L([[x + 10, y + 11], [x + 13, y + 9]], '#ffffff', 1, { alpha: 0.7 }));
  if (o.window === 'square') out.push(R(x + 7, y + 6, w - 14, 16, '#a9c7d8', { fill2: '#6f93a8', stroke: '#33383f', lw: 1 }), L([[x + 9, y + 14], [x + 13, y + 9]], '#ffffff', 1, { alpha: 0.6 }));
  return out;
}

function sign(cx, y, text, bg, fg = '#ffffff', w = 34) {
  return [R(cx - w / 2, y, w, 8, bg), T(cx, y + 1.5, text, 5, fg, { align: 'center' })];
}

function ceiling(colour = '#2b313b', light = '#e6eeff', o = {}) {
  const out = [named('Ceiling', R(0, 0, 320, 10, colour, { fill2: shade(colour, -0.3), texture: 'panel', texAlpha: 0.35 }))];
  [30, 138, 246].forEach((x, i) => {
    out.push(R(x - 1, 2, 46, 6, shade(colour, -0.45)), R(x, 3, 44, 4, light, { name: 'Light', fill2: shade(light, -0.12) }));
    if (o.glow !== false) out.push(GLOW(x - 22, -12, 88, 40, light, o.intensity ?? 0.4, i === o.flicker ? { flicker: 0.7 } : {}));
  });
  return out;
}

function sideDoorway(side, colour = '#1a1e24') {
  if (side === 'left') return [P([[0, 36], [16, 48], [16, 124], [0, 136]], colour), L([[16, 48], [16, 124]], '#3d434c', 2)];
  return [P([[320, 36], [304, 48], [304, 124], [320, 136]], colour), L([[304, 48], [304, 124]], '#3d434c', 2)];
}

function rackArt(w, h, leds = 9) {
  const out = [
    R(0, 0, w, h, '#1b2028', { fill2: '#12161c', texture: 'noise', texAlpha: 0.25, stroke: '#07090c', lw: 1 }),
    L([[1, 1], [1, h - 1]], '#3a4452', 1, { alpha: 0.7 }),
  ];
  const units = Math.floor((h - 8) / 6);
  for (let i = 0; i < units; i++) {
    out.push(R(3, 4 + i * 6, w - 6, 4, i % 3 === 0 ? '#262d37' : '#222831'));
    if (i % 2 === 0 || rnd() > 0.5) {
      const colour = rnd() > 0.85 ? '#f5a524' : rnd() > 0.5 ? '#3ddc84' : '#4ea8ff';
      out.push(R(w - 7, 5 + i * 6, 2, 1, colour, { blink: Math.round(300 + rnd() * 1800), phase: Math.round(rnd() * 100) / 100 }));
    }
    if (leds && rnd() > 0.6) out.push(R(5, 5 + i * 6, 1, 1, '#3ddc84', { blink: Math.round(200 + rnd() * 900), phase: Math.round(rnd() * 100) / 100 }));
  }
  // thousands of tiny lights, and their glow on the cold air
  out.push(FX('twinkle', 7, 4, w - 14, h - 10, '#3ddc84', 12, { name: 'Activity lights' }));
  out.push(FX('twinkle', 7, 4, w - 14, h - 10, '#4ea8ff', 5, { speed: 0.7 }));
  out.push(GLOW(-6, 0, w + 12, h, '#2fae7a', 0.14, { name: 'Rack glow' }));
  return out;
}

// ------------------------------------------------------------ logic helpers
const say = (text, speaker) => (speaker ? { type: 'say', speaker, text } : { type: 'say', text });
const setVar = (key, value = true) => ({ type: 'setVar', key, value });
const score = (points, key) => ({ type: 'score', points, key });
const give = (item) => ({ type: 'giveItem', item });
const drop = (item) => ({ type: 'removeItem', item });
const hide = (object, scene) => (scene ? { type: 'hide', scene, object } : { type: 'hide', object });
const show = (object, scene) => (scene ? { type: 'show', scene, object } : { type: 'show', object });
const sound = (s) => ({ type: 'sound', sound: s });
const wait = (ms) => ({ type: 'wait', ms });
const dialogue = (d, node) => (node ? { type: 'dialogue', dialogue: d, node } : { type: 'dialogue', dialogue: d });
const iff = (conds, then, otherwise = []) => ({ type: 'if', if: conds, then, else: otherwise });
const v = (key, value = true, op = '==') => ({ type: 'var', key, op, value });
const has = (item, value = true) => ({ type: 'has', item, value });
const I = (verb, actions, o = {}) => ({ verb, ...(o.item ? { item: o.item } : {}), ...(o.if ? { if: o.if } : {}), actions });
const line = (speaker, text) => ({ speaker, text });

let choiceN = 0;
const choice = (text, go, o = {}) => ({ id: o.id || `c${++choiceN}`, text, ...(o.if ? { if: o.if } : {}), once: !!o.once, ...(o.actions ? { actions: o.actions } : {}), goto: go || '' });

function obj(id, name, x, y, w, h, o = {}) {
  return {
    id, name, kind: o.kind || 'prop', x, y, w, h,
    ...(o.aliases ? { aliases: o.aliases } : {}),
    layer: o.layer || 'sort',
    ...(o.baseline !== undefined ? { baseline: o.baseline } : {}),
    ...(o.hidden ? { hidden: true } : {}),
    ...(o.approach === false ? { approach: false } : {}),
    ...(o.walkTo ? { walkTo: o.walkTo } : {}),
    description: o.description || '',
    art: o.art || [],
    interactions: o.interactions || [],
  };
}

function actor(id, name, character, x, y, o = {}) {
  return {
    id, name, kind: 'actor', x, y, w: 0, h: 0, character, dir: o.dir || 'down',
    ...(o.aliases ? { aliases: o.aliases } : {}),
    layer: 'sort',
    ...(o.hidden ? { hidden: true } : {}),
    ...(o.walkTo ? { walkTo: o.walkTo } : {}),
    description: o.description || '',
    interactions: o.interactions || [],
  };
}

const exit = (id, name, x, y, w, h, to, spawn, o = {}) => ({
  id, name, x, y, w, h, to, spawn,
  ...(o.walkTo ? { walkTo: o.walkTo } : {}),
  arrow: o.arrow || '',
  description: o.description || '',
  ...(o.if ? { if: o.if } : {}),
  ...(o.blocked ? { blocked: o.blocked } : {}),
});

// ============================================================ BULLPEN
const loginSequence = [
  say("You type the password from the sticky note: Ch4ngeMe! It works. Of course it works."),
  show('screenOn'),
  setVar('loggedIn'),
  score(3, 'login'),
  sound('typing'),
  say("You file incident INC-0451: \"SEV-1 - Checkout returns 503\". Across the room, the printer clunks to life."),
  sound('beep'),
  show('printout'),
  setVar('ticketPrinted'),
];

const bullpen = {
  name: 'Ops Bullpen',
  description: "The Ops bullpen at Quokka Cloud: two desks, a wall-sized NOC dashboard glowing red, and a printer with a grudge. The corridor door is on the left.",
  bgColor: '#101418',
  background: [
    named('Wall', R(0, 0, 320, 120, '#5b6b7e', { fill2: '#46536a', texture: 'noise', texAlpha: 0.12 })),
    ...ceiling(),
    named('Carpet', R(0, 120, 320, 80, '#4c5750', { fill2: '#66715f', texture: 'carpet', texAlpha: 0.4 })),
    named('Carpet tiles', G(0, 120, 320, 80, 12, 6, 0.4, '#00000022')),
    named('Skirting', R(0, 117, 320, 3, '#2a2f36')),
    // exit sign + door
    ...sign(28, 36, 'EXIT', '#1b6b3a', '#e8ffe8', 26),
    GLOW(4, 24, 48, 30, '#3ddc84', 0.35, { name: 'Exit sign glow' }),
    ...door(14, 48, 28, 72, '#8a6a48', { fill2: '#6f5338', window: 'square' }),
    // window with sunset skyline
    named('Window frame', R(56, 22, 84, 60, '#2f343c')),
    named('Sky', R(59, 25, 78, 54, '#f6a65f', { fill2: '#6d4c8f' })),
    E(100, 50, 18, 18, '#ffd27a', { fill2: '#ff9f5a', grad: 'radial' }),
    E(62, 30, 22, 4, '#ffd9b0', { alpha: 0.5 }), E(108, 34, 26, 3, '#ffd9b0', { alpha: 0.4 }),
    R(60, 54, 12, 25, '#2c2440'), R(74, 44, 10, 35, '#3a2e52'), R(86, 58, 14, 21, '#2c2440'),
    R(102, 48, 8, 31, '#3a2e52'), R(112, 60, 12, 19, '#2c2440'), R(126, 50, 10, 29, '#3a2e52'),
    R(76, 48, 2, 2, '#ffe08a'), R(80, 56, 2, 2, '#ffe08a'), R(104, 52, 2, 2, '#ffe08a'), R(128, 56, 2, 2, '#ffe08a'),
    R(76, 64, 2, 2, '#ffe08a', { blink: 2600 }), R(114, 64, 2, 2, '#ffe08a'),
    L([[98, 25], [98, 79]], '#2f343c', 2), L([[59, 52], [137, 52]], '#2f343c', 2),
    named('Sill', R(54, 81, 88, 4, '#cfd6dd', { fill2: '#a9b1ba' })),
    GLOW(70, 24, 66, 56, '#ffbf6e', 0.45, { name: 'Sunset glow' }),
    // clock
    E(144, 24, 15, 15, '#f5f5f0', { stroke: '#222222', lw: 1 }),
    L([[151.5, 31.5], [151.5, 26.5]], '#222222'), L([[151.5, 31.5], [155, 31.5]], '#222222'),
    // poster
    R(286, 30, 26, 34, '#1d3557'), T(299, 33, 'YOU', 5, '#ffd166', { align: 'center' }),
    T(299, 40, 'BUILD', 5, '#ffd166', { align: 'center' }), T(299, 47, 'IT YOU', 4, '#f1faee', { align: 'center' }),
    T(299, 54, 'RUN IT', 4, '#f1faee', { align: 'center' }),
    // plant
    SHADOW(142, 112, 26, 8, 0.45),
    E(146, 92, 18, 16, '#2d6a4f', { fill2: '#1b4332' }), E(152, 86, 14, 14, '#40916c', { fill2: '#2d6a4f' }),
    E(143, 96, 8, 7, '#52b788', { alpha: 0.8 }), E(156, 89, 6, 5, '#74c69d', { alpha: 0.7 }),
    R(149, 104, 12, 13, '#8a4b2a', { fill2: '#5e3018' }), R(148, 103, 14, 2, '#a0603a'),
    // late sun through the window, dust hanging in it
    BEAM([[59, 82], [137, 82], [236, 199], [118, 199]], '#ff9a40', 0.26, { name: 'Sunbeam' }),
    FX('dust', 92, 84, 110, 100, '#ffe6c4', 30, { name: 'Dust motes', speed: 0.8 }),
  ],
  lighting: { ambient: '#ffcf9e', strength: 0.2, vignette: 0.32 },
  walkArea: {
    polygon: [[4, 126], [316, 126], [318, 198], [2, 198]],
    blockers: [
      [[38, 158], [126, 158], [126, 174], [38, 174]],
      [[192, 150], [284, 150], [284, 180], [192, 180]],
    ],
  },
  scale: { farY: 126, far: 0.78, nearY: 196, near: 1.0 },
  spawn: { x: 92, y: 188, facing: 'up' },
  onFirstEnter: [],
  onEnter: [],
  objects: [
    obj('window', 'Window', 56, 22, 84, 60, {
      layer: 'back', approach: false, aliases: ['sunset', 'city', 'skyline'],
      description: "Sunset over the city. Somewhere out there, thousands of people are trying to buy things and can't.",
    }),
    obj('clock', 'Clock', 144, 24, 15, 15, {
      layer: 'back', approach: false,
      description: '4:59 PM. Friday. Of course it is.',
    }),
    obj('poster', 'Poster', 286, 30, 26, 34, {
      layer: 'back', approach: false,
      description: "A poster: \"YOU BUILD IT, YOU RUN IT.\" Someone has added in biro: \"...at 5 PM on a Friday.\"",
    }),
    obj('dashboard', 'NOC Dashboard', 166, 18, 110, 62, {
      layer: 'back', approach: false, aliases: ['dashboard', 'tv', 'screen', 'alerts', 'noc', 'graphs'],
      art: [
        R(0, 0, 110, 62, '#1a1f26', { fill2: '#0d1014' }),
        R(4, 4, 102, 50, '#0a2233', { fill2: '#04111b', texture: 'scanlines', texColor: '#000000', texAlpha: 0.35 }),
        R(4, 4, 102, 2, '#ffffff', { alpha: 0.08 }),
        T(6, 6, 'NOC // PROD', 5, '#7fd3ff'),
        R(62, 6, 42, 11, '#7a0f14'),
        T(83, 8, '503 ERR', 6, '#ffdddd', { align: 'center', blink: 900 }),
        L([[8, 40], [18, 36], [28, 38], [38, 30], [48, 33], [58, 22], [68, 42], [78, 44], [88, 44], [102, 44]], '#3ddc84', 1),
        L([[8, 30], [30, 28], [52, 26], [64, 18], [74, 14], [102, 12]], '#f5a524', 1, { alpha: 0.8 }),
        R(8, 47, 28, 4, '#3ddc84'), R(40, 47, 28, 4, '#e5484d', { blink: 600 }), R(72, 47, 30, 4, '#f5a524'),
        R(0, 56, 110, 6, '#1d2229', { fill2: '#101317' }),
        GLOW(-10, -6, 130, 76, '#5ab8ff', 0.22),
      ],
      interactions: [
        I('look', [
          say('The NOC dashboard is a wall of red.'),
          say('checkout-api: 503 SERVICE UNAVAILABLE. db-prod-01: DISK 100% FULL. RAID: DEGRADED.'),
          setVar('sawAlert'),
          score(2, 'sawAlert'),
        ], { if: [v('sawAlert', false)] }),
        I('look', [say("Still red. db-prod-01's disk is full and its RAID array is degraded. Checkout is down because the database is.")]),
        I('use', [say("It's a display, not a control panel. If only fixing things were that easy.")]),
        I('take', [say("It's bolted to the wall, and it's bigger than your apartment's TV.")]),
      ],
    }),
    // decorative overlays (zero size, so clicks fall through to the dashboard)
    obj('dashAlert', 'Alert glow', 166, 18, 0, 0, {
      layer: 'back',
      art: [GLOW(-34, -16, 178, 110, '#ff3b3b', 0.42, { pulse: 1600 }), R(62, 6, 42, 11, '#ff5a5a', { alpha: 0.25, blink: 900 })],
    }),
    obj('dashOk', 'All clear', 166, 18, 0, 0, {
      layer: 'back', hidden: true,
      art: [
        R(4, 4, 102, 50, '#06261a', { fill2: '#021209', texture: 'scanlines', texColor: '#000000', texAlpha: 0.35 }),
        T(6, 6, 'NOC // PROD', 5, '#7fd3ff'),
        R(62, 6, 42, 11, '#1b6b3a'), T(83, 8, 'ALL OK', 6, '#e8ffe8', { align: 'center' }),
        L([[8, 40], [20, 38], [32, 39], [44, 37], [56, 38], [68, 36], [80, 37], [92, 36], [102, 36]], '#3ddc84', 1),
        R(8, 47, 28, 4, '#3ddc84'), R(40, 47, 28, 4, '#3ddc84'), R(72, 47, 30, 4, '#3ddc84'),
        GLOW(-34, -16, 178, 110, '#3ddc84', 0.4),
      ],
    }),
    obj('printer', 'Printer', 280, 100, 32, 30, {
      baseline: 130, walkTo: { x: 290, y: 138, facing: 'up' },
      art: [
        SHADOW(-4, 26, 40, 9, 0.45),
        R(2, 12, 28, 18, '#9aa1aa', { fill2: '#767d86', texture: 'noise', texAlpha: 0.15 }), R(4, 16, 24, 1, '#7d848d'),
        R(0, 0, 32, 13, '#e3e6ea', { fill2: '#b8bec6' }),
        R(6, 2, 20, 2, '#33363b'), R(4, 10, 24, 3, '#c4c9cf'),
        R(26, 4, 2, 2, '#3ddc84', { blink: 1400 }), GLOW(21, -1, 12, 12, '#3ddc84', 0.5, { blink: 1400 }),
      ],
      interactions: [
        I('look', [say('The office printer. It works perfectly, except when someone needs it.')]),
        I('use', [say('The printer\'s display reads: "TONER LOW. MORALE LOWER."')]),
        I('take', [say("It weighs more than you do, and it would know.")]),
      ],
    }),
    obj('printout', 'Printout', 286, 107, 16, 5, {
      hidden: true, baseline: 131, walkTo: { x: 290, y: 138, facing: 'up' },
      aliases: ['ticket', 'incident ticket', 'paper', 'print'],
      art: [R(0, 0, 16, 5, '#ffffff', { stroke: '#999999', lw: 1 }), L([[3, 2], [12, 2]], '#666666')],
      interactions: [
        I('look', [say('INC-0451, still warm from the printer.')]),
        I('take', [give('ticket'), hide('printout'), score(2, 'takeTicket'), say('You grab the freshly printed incident ticket.')]),
      ],
    }),
    obj('yourDesk', 'Your Desk', 40, 132, 84, 40, {
      walkTo: { x: 84, y: 184, facing: 'up' }, aliases: ['desk', 'my desk'],
      art: [...desk(84), R(10, 0, 18, 6, '#e8e3d5', { name: 'Papers' }), R(12, 1, 14, 1, '#999999')],
      description: "Your desk. It's your first week, and it's already covered in cables.",
    }),
    obj('workstation', 'Workstation', 66, 114, 30, 22, {
      baseline: 173, walkTo: { x: 82, y: 184, facing: 'up' }, aliases: ['computer', 'pc', 'terminal', 'login'],
      art: [...deskMonitor(0, 0, '#1e3a8a'), T(15, 4, 'LOCKED', 4, '#c7d2fe', { align: 'center' }), R(9, 10, 12, 2, '#c7d2fe', { alpha: 0.6 })],
      interactions: [
        I('look', [say('Your workstation. The incident ticket is already on its way to the printer.')], { if: [v('loggedIn')] }),
        I('look', [say('Your workstation. The lock screen says: "Welcome, Robin! Password hint: the usual." You do not know the usual.')]),
        I('use', [say("You've already filed the incident. Check the printer.")], { if: [v('loggedIn')] }),
        I('use', loginSequence, { if: [has('note')] }),
        I('use', [say("It's locked, and you don't know your password yet. Dana said she left it \"somewhere on your desk\".")]),
        I('use', [say("You're already logged in.")], { item: 'note', if: [v('loggedIn')] }),
        I('use', loginSequence, { item: 'note' }),
        I('take', [say("IT would have you escorted out. Again.")]),
      ],
    }),
    obj('screenOn', 'Screen', 66, 114, 0, 0, {
      hidden: true, baseline: 173.5,
      art: [
        R(2, 2, 26, 13, '#0b2a1a', { fill2: '#04140b', texture: 'scanlines', texColor: '#000000', texAlpha: 0.3 }),
        T(4, 3, '$ INC', 3, '#3ddc84'), T(4, 9, '#0451', 3, '#3ddc84'), R(24, 9, 2, 5, '#3ddc84', { blink: 900 }),
        GLOW(-14, -8, 58, 40, '#3ddc84', 0.3),
      ],
    }),
    obj('keyboard', 'Keyboard', 66, 136, 30, 6, {
      baseline: 174, walkTo: { x: 82, y: 184, facing: 'up' },
      art: [P([[2, 0], [28, 0], [30, 6], [0, 6]], '#d4d7dc'), L([[3, 2], [27, 2]], '#9aa0a6'), L([[2, 4], [28, 4]], '#9aa0a6')],
      interactions: [
        I('look', [
          say('You lift the keyboard. Stuck underneath is a yellow sticky note!'),
          show('sticky'), setVar('foundSticky'), score(2, 'foundSticky'),
        ], { if: [v('foundSticky', false)] }),
        I('look', [say('A keyboard. The crumbs in it could feed a family of four.')]),
        I('use', [say("Typing at a locked screen achieves nothing. You've tried.")], { if: [v('loggedIn', false)] }),
        I('use', [say("You've already filed the incident.")]),
        I('take', [say("You'd rather not carry around a decade of crumbs.")]),
      ],
    }),
    obj('sticky', 'Sticky Note', 98, 136, 8, 7, {
      hidden: true, baseline: 175, walkTo: { x: 96, y: 184, facing: 'up' }, aliases: ['note', 'postit', 'post-it', 'password'],
      art: [R(0, 0, 8, 7, '#ffe45c'), L([[1, 2], [6, 2]], '#8a6d00'), L([[1, 4], [5, 4]], '#8a6d00')],
      interactions: [
        I('look', [say('A sticky note in Dana\'s handwriting: "Robin temp pw: Ch4ngeMe!"')]),
        I('take', [give('note'), hide('sticky'), score(1, 'takeNote'), say('You peel off the sticky note.')]),
      ],
    }),
    obj('mugObj', 'Coffee Mug', 50, 128, 9, 9, {
      baseline: 175, walkTo: { x: 60, y: 184, facing: 'up' }, aliases: ['mug', 'cup'],
      art: [R(0, 1, 6, 8, '#f4f4f4'), R(6, 3, 2, 4, '#f4f4f4'), R(1, 1, 4, 1, '#bcbcbc'), R(1, 4, 4, 2, '#2a6fdb')],
      interactions: [
        I('look', [say("Your mug: WORLD'S OKAYEST ENGINEER. It's empty, like your runbook.")]),
        I('take', [give('mug'), hide('mugObj'), score(1, 'takeMug'), say('You take your mug.')]),
      ],
    }),
    obj('danaDesk', "Dana's Desk", 196, 138, 84, 40, {
      walkTo: { x: 238, y: 186, facing: 'up' }, aliases: ['desk', 'monitors', 'runbooks'],
      art: [
        ...desk(84, '#7d6146', '#5e4630'),
        ...deskMonitor(8, -18, '#0f3b57'), ...deskMonitor(42, -18, '#0f3b57'),
        R(11, -15, 12, 1, '#3ddc84'), R(11, -12, 8, 1, '#e5484d', { blink: 700 }), R(45, -15, 20, 6, '#7fd3ff', { alpha: 0.4 }),
        R(4, -6, 10, 6, '#c9a227'), R(5, -8, 8, 2, '#a3821f'),
        E(70, -8, 6, 8, '#2d6a4f'), R(70, -2, 6, 3, '#8a4b2a'),
      ],
      description: "Dana's desk: two monitors, a stack of runbooks and a cactus that has survived four reorgs.",
    }),
    obj('duckObj', 'Rubber Duck', 260, 130, 10, 8, {
      baseline: 179, walkTo: { x: 262, y: 186, facing: 'up' }, aliases: ['duck', 'rubber duck'],
      art: [E(0, 3, 9, 5, '#ffd60a'), E(4, 0, 5, 5, '#ffd60a'), R(8, 2, 2, 1, '#f77f00'), R(6, 1, 1, 1, '#111111')],
      interactions: [
        I('look', [say("A yellow rubber duck: the team's official debugging consultant.")]),
        I('take', [give('duck'), hide('duckObj'), score(1, 'takeDuck'), say('You take the rubber duck.'),
          say("Good thinking. Talk to the duck when you're stuck. It's never wrong.", 'dana')]),
      ],
    }),
    actor('dana', 'Dana', 'dana', 168, 160, {
      dir: 'right', walkTo: { x: 168, y: 184, facing: 'up' }, aliases: ['team lead', 'lead', 'boss'],
      description: 'Dana, the team lead. Calm in a crisis, terrifying in a code review.',
      interactions: [
        I('talk', [dialogue('dana', 'again')], { if: [v('talkedDana')] }),
        I('talk', [setVar('talkedDana'), dialogue('dana')]),
        I('use', [say("That's for Morgan, not me. I run on pure spite.", 'dana')], { item: 'coffee' }),
        I('use', [say("Don't show me, show Gus. He guards the data center.", 'dana')], { item: 'ticket' }),
        I('use', [say("I don't need that. I need checkout back up.", 'dana')], { item: '*' }),
        I('take', [say("Dana is not portable, and she'd say so.")]),
      ],
    }),
  ],
  exits: [
    exit('toCorridor', 'Corridor', 14, 48, 28, 72, 'corridor', { x: 30, y: 170, facing: 'right' }, {
      walkTo: { x: 28, y: 130 }, arrow: 'left', description: 'The door out to the corridor.',
    }),
  ],
};

// ============================================================ CORRIDOR
const corridor = {
  name: 'Corridor',
  description: 'A long corridor. Doors lead to the break room, the war room and the data center, which is guarded by Gus. The bullpen is back to the left.',
  bgColor: '#101418',
  background: [
    named('Wall', R(0, 0, 320, 122, '#6b7a8c', { fill2: '#54616f', texture: 'noise', texAlpha: 0.12 })),
    named('Dado rail', R(0, 84, 320, 3, '#5a6776', { fill2: '#46515d' })),
    ...ceiling('#2b313b', '#e6eeff', { flicker: 1 }),
    named('Floor', R(0, 122, 320, 78, '#7a7f86', { fill2: '#a0a6ad', texture: 'noise', texAlpha: 0.08 })),
    // polished vinyl: the ceiling lights reflect in it
    GLOW(22, 136, 60, 18, '#e6eeff', 0.14), GLOW(130, 136, 60, 18, '#e6eeff', 0.14, { flicker: 0.7 }), GLOW(238, 136, 60, 18, '#e6eeff', 0.14),
    named('Floor tiles', G(0, 122, 320, 78, 16, 5, 0.5, '#00000020')),
    named('Skirting', R(0, 119, 320, 3, '#2a2f36')),
    ...sideDoorway('left'),
    // break room
    ...sign(56, 38, 'BREAK', '#2d3540'),
    ...door(42, 50, 28, 70, '#4f7a8a', { window: 'round' }),
    // poster
    R(92, 50, 18, 26, '#1f3b57'), T(101, 54, 'SHIP', 5, '#ffd166', { align: 'center' }), T(101, 62, 'IT', 5, '#ffd166', { align: 'center' }),
    // war room
    ...sign(135, 38, 'WAR ROOM', '#2d3540', '#ffffff', 40),
    ...door(121, 50, 28, 70, '#7a4a3a', { window: 'square' }),
    R(132, 32, 6, 3, '#e5484d', { blink: 900 }), GLOW(122, 24, 26, 20, '#ff4040', 0.55, { blink: 900, name: 'In use light' }),
    // data center
    ...sign(237, 34, 'DATA CENTER', '#7a0f14', '#ffffff', 50),
    R(211, 43, 52, 77, '#2a2f36'),
    R(215, 47, 44, 73, '#8f99a6', { fill2: '#6f7885', texture: 'metal', texAlpha: 0.3 }),
    L([[216, 48], [216, 112]], '#c3cbd5', 1, { alpha: 0.6 }),
    L([[237, 47], [237, 112]], '#5d6672', 1),
    R(228, 56, 18, 4, '#1b1f27'),
    R(215, 112, 44, 8, '#f5c518'),
    L([[219, 120], [225, 112]], '#111111', 2), L([[229, 120], [235, 112]], '#111111', 2),
    L([[239, 120], [245, 112]], '#111111', 2), L([[249, 120], [255, 112]], '#111111', 2),
    T(237, 97, 'AUTHORIZED', 3, '#1b1f27', { align: 'center' }), T(237, 104, 'ONLY', 3, '#1b1f27', { align: 'center' }),
    // the outage alarm over the data center door
    R(233, 26, 8, 5, '#5a0d10'), E(234, 24, 6, 5, '#ff3030', { blink: 700 }),
    GLOW(196, 4, 82, 56, '#ff2a2a', 0.45, { pulse: 1400, name: 'Alarm glow' }),
  ],
  lighting: { ambient: '#b8c6e6', strength: 0.14, vignette: 0.32 },
  walkArea: {
    polygon: [[2, 128], [318, 128], [318, 198], [2, 198]],
    blockers: [[[148, 160], [164, 160], [164, 168], [148, 168]]],
  },
  scale: { farY: 128, far: 0.78, nearY: 196, near: 1.0 },
  spawn: { x: 30, y: 170, facing: 'right' },
  onFirstEnter: [],
  onEnter: [],
  objects: [
    obj('poster', 'Poster', 92, 50, 18, 26, {
      layer: 'back', approach: false,
      description: 'A poster: "SHIP IT." Someone has added in pen: "...then fix it."',
    }),
    obj('cooler', 'Water Cooler', 172, 88, 14, 34, {
      layer: 'back', walkTo: { x: 178, y: 134, facing: 'up' }, aliases: ['water', 'cooler'],
      art: [SHADOW(-4, 30, 22, 7, 0.45), R(2, 0, 10, 12, '#9fd8ff', { alpha: 0.85 }), R(4, 1, 2, 9, '#ffffff', { alpha: 0.5 }), R(0, 12, 14, 22, '#e8ecef'), R(5, 16, 4, 2, '#3a7bd5'), R(1, 32, 12, 2, '#9aa3ad'), FX('bubbles', 3, 2, 8, 9, '#ffffff', 5, { speed: 0.8 }) ],
      interactions: [
        I('look', [say('The office water cooler. Rumours travel from here at three times the speed of chat.')]),
        I('use', [say('You drink some water. Hydration: restored. Checkout: still down.')]),
        I('take', [say("It's heavier than your on-call rota.")]),
      ],
    }),
    obj('extinguisher', 'Fire Extinguisher', 196, 84, 7, 16, {
      layer: 'back', walkTo: { x: 198, y: 134, facing: 'up' }, aliases: ['extinguisher'],
      art: [SHADOW(-2, 14, 11, 4, 0.35), R(0, 3, 7, 13, '#d62828'), R(2, 0, 3, 3, '#222222'), L([[5, 1], [8, 6]], '#222222')],
      interactions: [
        I('look', [say('A fire extinguisher. For literal fires only, sadly.')]),
        I('take', [say("Fire suppression is someone else's on-call.")]),
        I('use', [say('Nothing here is on fire. Yet.')]),
      ],
    }),
    obj('wetSign', 'Wet Floor Sign', 148, 148, 16, 20, {
      walkTo: { x: 156, y: 176, facing: 'up' }, aliases: ['sign', 'wet floor'],
      art: [SHADOW(-3, 17, 22, 6, 0.4), P([[8, 0], [16, 20], [0, 20]], '#f5c518', { stroke: '#7a6000', lw: 1 }), T(8, 8, '!', 8, '#111111', { align: 'center' })],
      interactions: [
        I('look', [say('WET FLOOR. The floor is not wet. The sign has been here since 2019.')]),
        I('take', [say("You're on call, not on janitorial duty.")]),
      ],
    }),
    actor('gus', 'Gus', 'gus', 237, 150, {
      walkTo: { x: 222, y: 168, facing: 'right' }, aliases: ['guard', 'security', 'security guard'],
      description: 'Gus, the data center guard. Twenty-two years of guarding blinking lights. He has seen things.',
      interactions: [
        I('talk', [say("Go on in. And kid... don't touch the big red button.", 'gus')], { if: [v('gotBadge')] }),
        I('talk', [dialogue('gus')]),
        I('use', [
          drop('ticket'), say('INC-0451. SEV-1. Checkout down. Signed, timestamped... all in order.', 'gus'),
          give('badge'), setVar('gotBadge'), score(5, 'gotBadge'),
          say("Here's a visitor badge. Swipe it on the reader.", 'gus'),
          { type: 'actorWalk', object: 'gus', x: 288, y: 166 }, setVar('gusMoved'),
        ], { item: 'ticket' }),
        I('use', [say('I only drink decaf after six. I\'m a professional.', 'gus')], { item: 'coffee' }),
        I('use', [say("That's not a ticket.", 'gus')], { item: '*' }),
        I('take', [say('Gus is not inventory.')]),
      ],
    }),
    obj('reader', 'Badge Reader', 266, 78, 7, 11, {
      layer: 'back', walkTo: { x: 262, y: 134, facing: 'up' }, aliases: ['reader', 'card reader', 'scanner'],
      art: [R(0, 0, 7, 11, '#222222'), R(2, 2, 3, 2, '#e5484d'), R(1, 6, 5, 3, '#3a3f47')],
      interactions: [
        I('look', [say('The badge reader glows green.')], { if: [v('dcUnlocked')] }),
        I('look', [say('A badge reader. Its light is a disapproving red.')]),
        I('use', [say('The door is already unlocked.')], { item: 'badge', if: [v('dcUnlocked')] }),
        I('use', [
          setVar('dcUnlocked'), show('readerGreen'), sound('door'), score(3, 'unlockDc'),
          say('BEEP. The light turns green and the heavy door unlocks with a satisfying clunk.'),
        ], { item: 'badge' }),
        I('use', [sound('error'), say('The reader beeps angrily. It only likes badges.')], { item: '*' }),
        I('use', [say("You'll need a badge.")]),
      ],
    }),
    obj('readerGreen', 'Badge Reader Light', 266, 78, 0, 0, {
      layer: 'back', hidden: true, art: [R(2, 2, 3, 2, '#3ddc84')],
    }),
  ],
  exits: [
    exit('toBullpen', 'Bullpen', 0, 46, 16, 92, 'bullpen', { x: 30, y: 136, facing: 'down' }, {
      walkTo: { x: 8, y: 160 }, arrow: 'left', description: 'Back to the Ops bullpen.',
    }),
    exit('toBreak', 'Break Room', 42, 50, 28, 70, 'breakroom', { x: 288, y: 168, facing: 'left' }, {
      walkTo: { x: 56, y: 132 }, arrow: 'up', description: 'The break room, home of the coffee machine.',
    }),
    exit('toWar', 'War Room', 121, 50, 28, 70, 'warroom', { x: 34, y: 172, facing: 'right' }, {
      walkTo: { x: 135, y: 132 }, arrow: 'up', description: 'The war room. A red "IN USE" light glows above the door.',
    }),
    exit('toDc', 'Data Center', 215, 47, 44, 73, 'datacenter', { x: 36, y: 168, facing: 'right' }, {
      walkTo: { x: 226, y: 132 }, arrow: 'up', description: 'A heavy steel door: DATA CENTER - AUTHORIZED ONLY.',
      if: [v('dcUnlocked')],
      blocked: [iff([v('gotBadge', false)],
        [say('Gus steps in front of the door. "No ticket, no entry, kid."', 'gus')],
        [say('The door is locked. The badge reader next to it glows red.')])],
    }),
  ],
};

// ============================================================ BREAK ROOM
const breakroom = {
  name: 'Break Room',
  description: 'The break room: a coffee machine, a fridge of mysteries, an out-of-order vending machine and Sam, the intern.',
  bgColor: '#101418',
  background: [
    named('Wall', R(0, 0, 320, 118, '#9c8f7a', { fill2: '#857963', texture: 'stripes', texAlpha: 0.08 })),
    ...ceiling('#3b3a36', '#fff3d6', { intensity: 0.45 }),
    named('Backsplash', R(8, 64, 164, 26, '#d8dee4')),
    G(8, 64, 164, 26, 16, 3, 0, '#aab4be'),
    named('Floor', R(0, 118, 320, 82, '#d9d4c7', { fill2: '#b3ab99', texture: 'noise', texAlpha: 0.07 })),
    named('Floor tiles', G(0, 118, 320, 82, 14, 6, 0.45, '#8f8a7f55')),
    named('Skirting', R(0, 115, 320, 3, '#5a5245')),
    SHADOW(0, 112, 180, 12, 0.35),
    named('Counter base', R(8, 92, 164, 26, '#c9b18c', { fill2: '#a68d68', texture: 'wood', texAlpha: 0.3 })),
    L([[48, 94], [48, 116]], '#8a7350'), L([[88, 94], [88, 116]], '#8a7350'), L([[128, 94], [128, 116]], '#8a7350'),
    R(26, 102, 6, 2, '#6b5a3e'), R(66, 102, 6, 2, '#6b5a3e'), R(106, 102, 6, 2, '#6b5a3e'), R(146, 102, 6, 2, '#6b5a3e'),
    named('Countertop', R(6, 88, 168, 5, '#f2eee6', { fill2: '#cfc8ba' })),
    named('Sink', R(132, 86, 30, 4, '#aab4be')), L([[147, 86], [147, 78], [152, 78]], '#7d8790', 2),
    named('Microwave', R(12, 72, 26, 16, '#3a3f47', { fill2: '#272b31' })), R(14, 74, 16, 12, '#1b1f27', { fill2: '#2b3440' }), R(32, 76, 4, 2, '#3ddc84'),
    GLOW(28, 70, 14, 12, '#3ddc84', 0.4),
    named('Notice board', R(270, 36, 40, 30, '#b08355', { stroke: '#6b4a2a', lw: 2, texture: 'noise', texAlpha: 0.3 })),
    R(274, 40, 10, 12, '#ffffff'), R(288, 41, 12, 9, '#ffe45c'), R(278, 54, 14, 8, '#bde0fe'), R(296, 52, 10, 10, '#ffadad'),
    ...sideDoorway('right'),
  ],
  lighting: { ambient: '#ffe0b8', strength: 0.12, vignette: 0.28 },
  walkArea: {
    polygon: [[2, 124], [318, 124], [318, 198], [2, 198]],
    blockers: [[[106, 160], [174, 160], [174, 172], [106, 172]]],
  },
  scale: { farY: 124, far: 0.78, nearY: 196, near: 1.0 },
  spawn: { x: 288, y: 168, facing: 'left' },
  onFirstEnter: [],
  onEnter: [],
  objects: [
    obj('cupboard', 'Cupboard', 22, 26, 60, 32, {
      layer: 'back', walkTo: { x: 52, y: 130, facing: 'up' }, aliases: ['cabinet', 'cupboards'],
      art: [R(0, 0, 60, 32, '#c9b18c', { fill2: '#b09872', texture: 'wood', texAlpha: 0.28, stroke: '#8a7350', lw: 1 }), L([[30, 1], [30, 31]], '#8a7350'), R(25, 20, 2, 6, '#6b5a3e'), R(33, 20, 2, 6, '#6b5a3e'), SHADOW(-4, 30, 68, 8, 0.3)],
      interactions: [
        I('look', [say("Inside: mugs, sugar packets and not much else.")], { if: [v('cupboardOpen'), v('beansTaken')] }),
        I('look', [say('Inside: mugs, sugar packets and a bag of coffee beans!')], { if: [v('cupboardOpen')] }),
        I('look', [say('A kitchen cupboard. Hope springs eternal.')]),
        I('use', [
          sound('door'), show('cupboardOpen'), setVar('cupboardOpen'),
          iff([v('beansTaken', false)], [show('beans'), say('You open the cupboard. Behind the mugs is a bag of coffee beans!')], [say('You open the cupboard.')]),
        ], { if: [v('cupboardOpen', false)] }),
        I('use', [hide('cupboardOpen'), hide('beans'), setVar('cupboardOpen', false), say('You close the cupboard.')]),
      ],
    }),
    obj('cupboardOpen', 'Open Cupboard', 22, 26, 0, 0, {
      layer: 'back', hidden: true,
      art: [
        R(0, 0, 60, 32, '#5a4a35'), R(2, 15, 56, 2, '#c9b18c'),
        R(6, 6, 6, 8, '#f4f4f4'), R(14, 6, 6, 8, '#e5484d'), R(44, 19, 10, 10, '#f4f4f4'),
        P([[0, 0], [-12, -4], [-12, 36], [0, 32]], '#d4bd98', { stroke: '#8a7350', lw: 1 }),
        P([[60, 0], [72, -4], [72, 36], [60, 32]], '#d4bd98', { stroke: '#8a7350', lw: 1 }),
      ],
    }),
    obj('beans', 'Coffee Beans', 26, 40, 14, 14, {
      layer: 'back', hidden: true, walkTo: { x: 40, y: 130, facing: 'up' }, aliases: ['beans', 'bag', 'coffee bag'],
      art: [R(0, 2, 14, 12, '#6b3e1f'), R(2, 0, 10, 3, '#4f2c14'), R(1, 5, 12, 7, '#e9c46a'), T(7, 6, 'IRB', 3, '#4f2c14', { align: 'center' })],
      interactions: [
        I('look', [say('A bag of dark roast labelled "INCIDENT RESPONSE BLEND".')]),
        I('take', [give('beans'), hide('beans'), setVar('beansTaken'), score(2, 'takeBeans'), say('You take the coffee beans.')]),
      ],
    }),
    obj('coffeeMachine', 'Coffee Machine', 96, 62, 22, 26, {
      layer: 'back', walkTo: { x: 106, y: 130, facing: 'up' }, aliases: ['machine', 'coffee maker', 'espresso machine'],
      art: [
        R(0, 0, 22, 26, '#2b2b2b', { fill2: '#1a1a1a' }), R(3, 3, 16, 6, '#111111'),
        R(4, 4, 14, 4, '#e5484d', { blink: 700 }), R(9, 13, 4, 4, '#8a8f99'), R(5, 22, 12, 3, '#555555'), GLOW(-2, -2, 26, 16, '#ff4a4a', 0.4, { blink: 700 }), FX('steam', 6, -18, 10, 18, '#ffffff', 10, { speed: 0.8 }) ],
      interactions: [
        I('look', [say('The coffee machine is loaded and humming. It just needs a mug.')], { if: [v('beansLoaded')] }),
        I('look', [say('A fancy coffee machine. Its display blinks: "NO BEANS. NO PEACE."')]),
        I('use', [say("It's ready, but you need something to put the coffee in.")], { if: [v('beansLoaded')] }),
        I('use', [say('It grinds sadly at nothing. It needs beans.')]),
        I('use', [
          drop('beans'), setVar('beansLoaded'), show('machineReady'), score(3, 'loadBeans'),
          say('You pour the beans into the hopper. The display turns green: "READY".'),
        ], { item: 'beans' }),
        I('use', [say('The machine wheezes. No beans, no coffee.')], { item: 'mug', if: [v('beansLoaded', false)] }),
        I('use', [
          drop('mug'), sound('typing'), give('coffee'), score(5, 'brewCoffee'),
          say('Grind. Hiss. Drip. You now hold a mug of coffee strong enough to wake the dead. Or a DBA.'),
        ], { item: 'mug' }),
        I('use', [say('The coffee machine is not interested in that.')], { item: '*' }),
        I('take', [say('Stealing the team coffee machine during an incident would be a career-limiting move.')]),
      ],
    }),
    obj('machineReady', 'Machine Display', 96, 62, 0, 0, {
      layer: 'back', hidden: true, art: [R(4, 4, 14, 4, '#3ddc84')],
    }),
    obj('fridge', 'Fridge', 180, 40, 34, 80, {
      layer: 'back', walkTo: { x: 196, y: 130, facing: 'up' }, aliases: ['refrigerator', 'fridge door'],
      art: [SHADOW(-6, 74, 46, 10, 0.4), 
        R(0, 0, 34, 80, '#e8ecef', { fill2: '#cfd5db', stroke: '#9aa3ad', lw: 1 }), R(0, 26, 34, 2, '#9aa3ad'),
        R(28, 8, 2, 12, '#9aa3ad'), R(28, 34, 2, 20, '#9aa3ad'),
        R(6, 38, 7, 7, '#ffe45c'), R(15, 46, 7, 6, '#bde0fe'), E(8, 10, 4, 4, '#e5484d'),
      ],
      interactions: [
        I('look', [say("Inside: sad yogurt, mystery sauce and a paper bag marked \"DANA - DO NOT EAT\".")], { if: [v('fridgeOpen')] }),
        I('look', [say('The office fridge. A note on the door reads: "Fridge cleanout Friday 5 PM. Unlabelled food WILL be judged."')]),
        I('use', [
          sound('door'), show('fridgeOpen'), show('lunch'), setVar('fridgeOpen'),
          say('You open the fridge. Inside: sad yogurt, mystery sauce and a paper bag labelled "DANA - DO NOT EAT - THIS MEANS YOU, ROBIN".'),
        ], { if: [v('fridgeOpen', false)] }),
        I('use', [hide('fridgeOpen'), hide('lunch'), setVar('fridgeOpen', false), say('You close the fridge.')]),
        I('take', [say('The fridge stays. The fridge always stays.')]),
      ],
    }),
    obj('fridgeOpen', 'Open Fridge', 180, 40, 0, 0, {
      layer: 'back', hidden: true,
      art: [
        R(2, 28, 30, 50, '#f8fbff'), L([[2, 44], [32, 44]], '#c8d0d8'), L([[2, 60], [32, 60]], '#c8d0d8'),
        R(6, 36, 6, 7, '#ffffff', { stroke: '#cccccc', lw: 1 }), R(20, 52, 8, 7, '#b5651d'),
        P([[34, 26], [46, 22], [46, 82], [34, 80]], '#dfe5ea', { stroke: '#9aa3ad', lw: 1 }),
      ],
    }),
    obj('lunch', "Dana's Lunch", 189, 63, 17, 13, {
      layer: 'back', hidden: true, walkTo: { x: 196, y: 130, facing: 'up' }, aliases: ['lunch', 'bag', 'paper bag', 'sandwich', 'food'],
      art: [R(0, 2, 17, 11, '#c8a165'), P([[0, 2], [3, 0], [14, 0], [17, 2]], '#b08a50'), T(8.5, 5, 'DANA', 3, '#5a3b1f', { align: 'center' })],
      interactions: [
        I('look', [say('A paper bag: "DANA - DO NOT EAT - THIS MEANS YOU, ROBIN." It smells amazing.')]),
        I('take', [{ type: 'gameOver', title: 'Lunch Incident', text: "You eat Dana's lunch. It is a homemade banh mi, and it is magnificent.\n\nDana finds out four minutes later. A SEV-1 is opened. On you.\n\nSome incidents cannot be resolved. Maybe leave other people's lunches alone." }]),
        I('use', [{ type: 'gameOver', title: 'Lunch Incident', text: "You eat Dana's lunch. It is a homemade banh mi, and it is magnificent.\n\nDana finds out four minutes later. A SEV-1 is opened. On you.\n\nSome incidents cannot be resolved. Maybe leave other people's lunches alone." }]),
      ],
    }),
    obj('vending', 'Vending Machine', 224, 30, 36, 90, {
      layer: 'back', walkTo: { x: 242, y: 130, facing: 'up' }, aliases: ['vending', 'snacks', 'machine'],
      art: [SHADOW(-6, 84, 48, 10, 0.45), 
        R(0, 0, 36, 90, '#8a1c2b', { fill2: '#6a1220' }), R(4, 6, 22, 58, '#1b2a3a'),
        R(6, 10, 4, 6, '#ffd166'), R(12, 10, 4, 6, '#06d6a0'), R(18, 10, 4, 6, '#ef476f'),
        R(6, 22, 4, 6, '#118ab2'), R(12, 22, 4, 6, '#ffd166'), R(18, 22, 4, 6, '#06d6a0'),
        R(6, 34, 4, 6, '#ef476f'), R(12, 34, 4, 6, '#118ab2'),
        R(28, 24, 5, 10, '#222222'), R(6, 70, 20, 8, '#111111'),
        R(3, 43, 24, 14, '#ffffff'), T(15, 44, 'OUT OF', 3, '#b3261e', { align: 'center' }), T(15, 50, 'ORDER', 3, '#b3261e', { align: 'center' }), GLOW(-14, -4, 50, 76, '#9fd8ff', 0.3, { flicker: 0.6 }) ],
      interactions: [
        I('look', [say('Snacks on offer: Kernel Panic Popcorn, Segfault Skittles, Null Pointer Nuts. A sign says OUT OF ORDER.')]),
        I('use', [say('OUT OF ORDER. Like everything else today.')]),
        I('take', [say("You'd need a forklift and a very good excuse.")]),
      ],
    }),
    obj('noticeBoard', 'Notice Board', 270, 36, 40, 30, {
      layer: 'back', approach: false, aliases: ['notices', 'board', 'cork board'],
      interactions: [
        I('look', [say('"Who keeps microwaving fish?" "Kubernetes book club: chapter 47." "Please label your YAML." "LOST: one rubber duck (FOUND - Dana)."')]),
      ],
    }),
    obj('table', 'Table', 110, 140, 60, 30, {
      walkTo: { x: 140, y: 182, facing: 'up' }, aliases: ['round table'],
      art: [SHADOW(-4, 22, 68, 10, 0.4), R(27, 12, 6, 14, '#5a432d', { fill2: '#3a2c1f' }), E(18, 24, 24, 5, '#3a2c1f'), E(0, 0, 60, 14, '#8a6440', { texture: 'wood', texAlpha: 0.3 }), E(2, 1, 56, 10, '#b5895a', { fill2: '#a0784f', texture: 'wood', texAlpha: 0.3 }), E(10, 2, 22, 3, '#ffffff', { alpha: 0.12 })],
      description: 'A round table with a ring of coffee stains, like a map of past incidents.',
    }),
    obj('coaster', 'Coaster', 146, 141, 9, 5, {
      baseline: 171, walkTo: { x: 150, y: 182, facing: 'up' }, aliases: ['ssd', 'drive', 'hard drive', 'disk'],
      art: [R(0, 1, 9, 4, '#3a3f47'), R(1, 2, 3, 1, '#aab4be'), R(5, -3, 4, 5, '#e76f51'), R(5, -3, 4, 1, '#f4a261')],
      interactions: [
        I('look', [say("Sam is using it as a coaster... wait. That's a 1 TB enterprise SSD!"), setVar('sawCoaster')]),
        I('take', [say("Hey! That's my coaster! You can't just take a person's coaster. Ask nicely.", 'sam')]),
      ],
    }),
    actor('sam', 'Sam', 'sam', 190, 172, {
      dir: 'left', walkTo: { x: 210, y: 180, facing: 'left' }, aliases: ['intern'],
      description: "Sam, the intern. Their t-shirt says \"I <3 YAML\". Nobody loves YAML.",
      interactions: [
        I('talk', [dialogue('sam')]),
        I('use', [say("No thanks, I'm already vibrating at a frequency only dogs can hear.", 'sam')], { item: 'coffee' }),
        I('use', [say('Ooh, a debugging duck! I prefer to explain my problems to the linter.', 'sam')], { item: 'duck' }),
        I('use', [say("Neat. What am I supposed to do with that?", 'sam')], { item: '*' }),
        I('take', [say("Sam is an intern, not a resource you can allocate.")]),
      ],
    }),
  ],
  exits: [
    exit('toCorridor', 'Corridor', 304, 44, 16, 96, 'corridor', { x: 56, y: 134, facing: 'down' }, {
      walkTo: { x: 312, y: 160 }, arrow: 'right', description: 'Back out to the corridor.',
    }),
  ],
};

// ============================================================ WAR ROOM
const warroom = {
  name: 'War Room',
  description: 'The war room. A whiteboard full of arrows, an incident bridge on the wall screen, and Morgan the DBA, asleep at the table.',
  bgColor: '#0c1016',
  background: [
    named('Wall', R(0, 0, 320, 116, '#3d4a5c', { fill2: '#2e3947', texture: 'noise', texAlpha: 0.12 })),
    ...ceiling('#1f252e', '#4a5363', { glow: false }),
    named('Carpet', R(0, 116, 320, 84, '#2f3e46', { fill2: '#3a4d57', texture: 'carpet', texAlpha: 0.4 })),
    named('Carpet pattern', G(0, 116, 320, 84, 10, 6, 0.4, '#00000030')),
    named('Skirting', R(0, 113, 320, 3, '#1b2027')),
    ...sideDoorway('left'),
    // chairs behind the table
    R(150, 106, 18, 20, '#1b1b1f', { fill2: '#26262c' }), R(190, 106, 18, 20, '#1b1b1f', { fill2: '#26262c' }), R(230, 106, 18, 20, '#1b1b1f', { fill2: '#26262c' }),
    // light from the pendant lamp (the lamp itself is a front-layer object)
    GLOW(124, 56, 72, 44, '#ffd28a', 0.55, { name: 'Lamp glow' }),
    BEAM([[147, 82], [173, 82], [240, 150], [80, 150]], '#ffd28a', 0.22, { name: 'Lamp light' }),
  ],
  lighting: { ambient: '#2b3d70', strength: 0.5, vignette: 0.48 },
  walkArea: {
    polygon: [[2, 130], [318, 130], [318, 198], [2, 198]],
    blockers: [[[56, 130], [264, 130], [264, 166], [56, 166]]],
  },
  scale: { farY: 130, far: 0.8, nearY: 196, near: 1.0 },
  spawn: { x: 34, y: 172, facing: 'right' },
  onFirstEnter: [say('The war room smells of cold pizza and stale panic. Someone is snoring.')],
  onEnter: [],
  objects: [
    obj('pendant', 'Pendant lamp', 0, 0, 0, 0, {
      layer: 'front',
      art: [
        L([[160, 10], [160, 74]], '#0b0d10', 1),
        P([[152, 74], [168, 74], [176, 82], [144, 82]], '#2f343c', { fill2: '#14171b' }),
        L([[153, 74.5], [167, 74.5]], '#5a616b', 1),
        E(154, 80, 12, 4, '#fff4cc'),
      ],
    }),
    obj('whiteboard', 'Whiteboard', 40, 24, 90, 56, {
      layer: 'back', approach: false, aliases: ['board', 'diagram', 'architecture'],
      art: [
        R(0, 0, 90, 54, '#f6f8fa', { stroke: '#8a96a3', lw: 2 }),
        R(6, 8, 16, 9, null, { stroke: '#2a6fdb', lw: 1 }), T(14, 10, 'LB', 4, '#2a6fdb', { align: 'center' }),
        R(32, 8, 18, 9, null, { stroke: '#2a6fdb', lw: 1 }), T(41, 10, 'API', 4, '#2a6fdb', { align: 'center' }),
        R(58, 22, 18, 9, null, { stroke: '#2a6fdb', lw: 1 }), T(67, 24, 'DB', 4, '#2a6fdb', { align: 'center' }),
        L([[22, 12], [32, 12]], '#333333'), L([[50, 14], [58, 25]], '#333333'),
        E(53, 17, 28, 20, null, { stroke: '#e5484d', lw: 1 }),
        T(8, 34, "IT'S ALWAYS DNS", 4, '#e5484d'), L([[8, 37], [52, 37]], '#333333'),
        T(8, 42, "IT'S THE DISK", 4, '#2a9d8f'),
        R(10, 54, 70, 3, '#8a96a3'),
      ],
      interactions: [
        I('look', [say("An architecture diagram: arrows everywhere, the database circled in red. Someone wrote \"IT'S ALWAYS DNS\". Someone else crossed it out and wrote \"IT'S THE DISK\".")]),
        I('use', [say("You add a box labelled \"ME\" with an arrow pointing to \"PANIC\". Very therapeutic.")]),
        I('take', [say("It's screwed to the wall, and it's full of other people's ideas.")]),
      ],
    }),
    obj('bridgeScreen', 'Bridge Screen', 150, 22, 80, 46, {
      layer: 'back', approach: false, aliases: ['screen', 'bridge', 'call', 'tv'],
      art: [
        R(0, 0, 80, 46, '#1a1f26', { fill2: '#0d1014' }), R(3, 3, 74, 38, '#0e2a4f', { fill2: '#061428', texture: 'scanlines', texColor: '#000000', texAlpha: 0.35 }),
        GLOW(-40, -14, 160, 100, '#4f8fff', 0.4), R(3, 3, 74, 1, '#ffffff', { alpha: 0.1 }),
        T(40, 6, 'INCIDENT BRIDGE', 4, '#7fd3ff', { align: 'center' }),
        T(40, 15, '47 PARTICIPANTS', 5, '#ffffff', { align: 'center' }),
        T(40, 27, '"ANY UPDATE?"', 4, '#f5a524', { align: 'center', blink: 1500 }),
        R(0, 41, 80, 5, '#1d2229'),
      ],
      interactions: [
        I('look', [say('The incident bridge. 47 people are dialled in, and 46 of them are asking "any update?"')]),
      ],
    }),
    obj('blameless', 'Poster', 252, 28, 40, 50, {
      layer: 'back', approach: false,
      art: [R(0, 0, 40, 50, '#264653'), T(20, 8, 'BLAME', 6, '#e9c46a', { align: 'center' }), T(20, 16, 'LESS', 6, '#e9c46a', { align: 'center' }),
        T(20, 30, 'POST', 4, '#f1faee', { align: 'center' }), T(20, 36, 'MORTEMS', 4, '#f1faee', { align: 'center' })],
      interactions: [I('look', [say('"BLAMELESS POST-MORTEMS." Underneath, in much smaller print: "mostly".')])],
    }),
    obj('confTable', 'Conference Table', 60, 128, 200, 36, {
      walkTo: { x: 160, y: 176, facing: 'up' }, aliases: ['table'],
      art: [
        SHADOW(-8, 26, 216, 16, 0.5),
        R(6, 24, 6, 12, '#2a1d14'), R(188, 24, 6, 12, '#2a1d14'),
        P([[14, 0], [186, 0], [200, 14], [0, 14]], '#5a3e2b', { fill2: '#6e4c35', texture: 'wood', texAlpha: 0.35 }),
        L([[15, 0.5], [185, 0.5]], '#8a6448', 1, { alpha: 0.6 }),
        R(0, 14, 200, 10, '#3e2a1d', { fill2: '#2a1c13', texture: 'wood', texAlpha: 0.3 }),
        R(150, 4, 8, 1, '#ffffff', { alpha: 0.2 }),
      ],
      description: 'A long conference table, scarred by a decade of incident retrospectives.',
    }),
    obj('pizza', 'Pizza Boxes', 196, 120, 26, 10, {
      baseline: 165, walkTo: { x: 210, y: 176, facing: 'up' }, aliases: ['pizza', 'boxes', 'box'],
      art: [SHADOW(-2, 7, 30, 5, 0.4), P([[2, 4], [24, 4], [26, 10], [0, 10]], '#d9a066'), P([[4, 0], [22, 0], [24, 5], [2, 5]], '#e2b07a', { stroke: '#a77442', lw: 1 })],
      interactions: [
        I('look', [say('Cold pizza from the last incident. Or possibly the one before that.')]),
        I('take', [say("You've seen what grows on incident pizza. No.")]),
        I('use', [say("You've seen what grows on incident pizza. No.")]),
      ],
    }),
    obj('phone', 'Speakerphone', 140, 130, 18, 6, {
      baseline: 165, walkTo: { x: 148, y: 176, facing: 'up' }, aliases: ['phone', 'speaker', 'conference phone'],
      art: [P([[3, 0], [15, 0], [18, 6], [0, 6]], '#222222'), E(6, 1, 6, 3, '#3ddc84', { blink: 2000 }), GLOW(2, -3, 14, 10, '#3ddc84', 0.45, { blink: 2000 }) ],
      interactions: [
        I('look', [say('A three-legged conference speakerphone, the natural predator of meetings.')]),
        I('use', [say('You unmute. Forty-seven voices ask "any update?" at once. You mute again, quickly.')]),
        I('talk', [say('You unmute. Forty-seven voices ask "any update?" at once. You mute again, quickly.')]),
        I('take', [say("It's tethered to the table. Like you to your pager.")]),
      ],
    }),
    obj('morganAsleep', 'Morgan', 90, 106, 32, 30, {
      baseline: 166, walkTo: { x: 106, y: 176, facing: 'up' }, aliases: ['dba', 'sleeping morgan'],
      art: [
        // chair back, then a hoodie slumped forward over folded arms
        R(5, 0, 22, 12, '#1b1b1f'),
        P([[4, 22], [7, 10], [25, 10], [28, 22]], '#2a9d8f'), R(11, 10, 10, 3, '#1f7a6f'),
        R(2, 18, 28, 6, '#2a9d8f'), R(2, 23, 28, 1, '#1f7a6f'), L([[16, 18], [16, 24]], '#1f7a6f'),
        R(1, 19, 2, 3, '#c68642'), R(29, 19, 2, 3, '#c68642'),
        // face-down head: we see the crown of red hair and one ear
        E(10, 9, 12, 11, '#a4161a'), E(11, 10, 10, 8, '#c1272d'), E(13, 11, 5, 3, '#e5383b'),
        R(21, 14, 2, 3, '#c68642'),
        // glasses taken off and left on the table
        R(23, 25, 7, 1, '#111111'), R(23, 26, 3, 2, '#9fd3ff'), R(27, 26, 3, 2, '#9fd3ff'),
        T(25, 1, 'z', 5, '#ffffff', { blink: 1400 }), T(29, -6, 'Z', 7, '#ffffff', { blink: 1400, phase: 0.5 }),
      ],
      description: 'Morgan, the DBA, face-down on the table after twenty hours awake. A puddle of drool threatens the keyboard.',
      interactions: [
        I('talk', [say('"Morgan?" you say. Morgan mumbles, "Not now... vacuuming the indexes..." and keeps snoring.')]),
        I('use', [say('You poke Morgan. They swat at you without waking up.')]),
        I('use', [
          drop('coffee'), hide('morganAsleep'), show('morgan'), setVar('morganAwake'), score(5, 'wakeMorgan'),
          say("You waft the coffee under Morgan's nose. One eye opens. Then the other. A hand shoots out and grabs the mug."),
          dialogue('morganWake'),
        ], { item: 'coffee' }),
        I('use', [say('Morgan snores on. Only coffee will do. Dana was very clear about that.')], { item: '*' }),
        I('take', [say('Morgan is a senior DBA, not inventory.')]),
      ],
    }),
    actor('morgan', 'Morgan', 'morgan', 108, 128, {
      hidden: true, walkTo: { x: 108, y: 176, facing: 'up' }, aliases: ['dba'],
      description: 'Morgan, now awake and dangerously caffeinated.',
      interactions: [
        I('talk', [dialogue('morgan')]),
        I('use', [say("Just put it in the rack, Robin. Bay three. I believe in you. Mostly.", 'morgan')], { item: 'ssd' }),
        I('use', [say("I'm a DBA, not a pawn shop.", 'morgan')], { item: '*' }),
        I('take', [say('Morgan is a senior DBA, not inventory.')]),
      ],
    }),
  ],
  exits: [
    exit('toCorridor', 'Corridor', 0, 44, 16, 90, 'corridor', { x: 135, y: 134, facing: 'down' }, {
      walkTo: { x: 8, y: 160 }, arrow: 'left', description: 'Back out to the corridor.',
    }),
  ],
};

// ============================================================ DATA CENTER
const backRacks = [];
for (const x of [24, 54, 84, 252, 282]) {
  for (const s of rackArt(26, 72)) {
    const t = { ...s, x: s.x + x, y: s.y + 36 };
    backRacks.push(t);
  }
}

const finale = [
  say('You log in to db-prod-01 from the crash cart.'),
  sound('typing'),
  say('The RAID is rebuilding onto the new drive. You purge 40 GB of retry logs and restart checkout-api.'),
  wait(500),
  say('Health checks: green. Green. GREEN!'),
  setVar('checkoutStatus', 'UP'),
  setVar('fixed'),
  score(10, 'fixed'),
  sound('success'),
  hide('dashAlert', 'bullpen'), show('dashOk', 'bullpen'),
  { type: 'goto', scene: 'bullpen', x: 236, y: 188, facing: 'up' },
  say("Robin! The dashboard's all green and the demo went off without a hitch. The VP thinks you're some kind of wizard.", 'dana'),
  say("Write it up on Monday: a blameless post-mortem. Tonight, go home. Morgan's buying.", 'dana'),
  {
    type: 'win',
    title: 'Incident Resolved',
    text: 'INC-0451 is closed.\n\nRoot cause: a failing drive in rack B4 degraded the RAID, and retry logs filled the disk.\nFix: hot-swapped the drive, purged the logs, restarted checkout.\n\nLessons learned: label your lunch, hide your passwords better, and never trust a coaster.',
  },
];

const datacenter = {
  name: 'Data Center',
  description: "The data center: cold air, roaring fans and rows of racks blinking in a language only they understand. Rack B4 is right in front of you.",
  bgColor: '#05080d',
  background: [
    named('Wall', R(0, 0, 320, 110, '#141c26', { fill2: '#0d131b', texture: 'panel', texAlpha: 0.25 })),
    named('Ceiling', R(0, 0, 320, 12, '#0a0e14')),
    R(20, 4, 60, 3, '#9ec5ff', { alpha: 0.6 }), R(130, 4, 60, 3, '#9ec5ff', { alpha: 0.6 }), R(240, 4, 60, 3, '#9ec5ff', { alpha: 0.6 }),
    GLOW(0, -14, 100, 44, '#9ec5ff', 0.3), GLOW(110, -14, 100, 44, '#9ec5ff', 0.3), GLOW(220, -14, 100, 44, '#9ec5ff', 0.3),
    L([[0, 20], [320, 20]], '#f5c518', 1, { name: 'Cable tray', alpha: 0.5 }),
    named('Raised floor', R(0, 108, 320, 92, '#3a4450', { fill2: '#4d5966', texture: 'metal', texAlpha: 0.3 })),
    named('Floor tiles', G(0, 108, 320, 92, 10, 6, 0.55, '#1b222b')),
    R(130, 150, 30, 10, '#2a313a', { name: 'Perforated tile', texture: 'dither', texColor: '#11161c', texAlpha: 0.8 }),
    R(60, 176, 34, 12, '#2a313a', { texture: 'dither', texColor: '#11161c', texAlpha: 0.8 }),
    ...sideDoorway('left', '#0f1318'),
    ...backRacks,
    named('CRAC unit', R(122, 38, 44, 70, '#c9ced6', { fill2: '#a9b0ba', texture: 'noise', texAlpha: 0.15 })),
    L([[126, 50], [162, 50]], '#7d848d'), L([[126, 56], [162, 56]], '#7d848d'), L([[126, 62], [162, 62]], '#7d848d'),
    L([[126, 68], [162, 68]], '#7d848d'), R(128, 80, 12, 6, '#1b1f27'), R(130, 82, 4, 2, '#3ddc84'),
    T(144, 42, 'CRAC-2', 4, '#3a3f47', { align: 'center' }),
    GLOW(124, 76, 20, 14, '#3ddc84', 0.4),
    // cold air from the floor vents
    FX('steam', 132, 112, 26, 40, '#bfe2ff', 10, { speed: 0.45, name: 'Cold air' }),
    FX('steam', 62, 140, 30, 38, '#bfe2ff', 10, { speed: 0.45 }),
    FX('mist', 0, 128, 320, 60, '#bfe2ff', 14, { speed: 0.6, name: 'Floor mist' }),
  ],
  lighting: { ambient: '#1c2f63', strength: 0.55, vignette: 0.5 },
  walkArea: {
    polygon: [[2, 120], [318, 120], [318, 198], [2, 198]],
    blockers: [
      [[186, 138], [238, 138], [238, 152], [186, 152]],
      [[108, 146], [150, 146], [150, 158], [108, 158]],
    ],
  },
  scale: { farY: 120, far: 0.8, nearY: 196, near: 1.0 },
  spawn: { x: 36, y: 168, facing: 'right' },
  onFirstEnter: [
    score(2, 'enterDc'),
    say('A wall of cold air and fan noise hits you. Thousands of tiny lights blink at you, judging.'),
  ],
  onEnter: [],
  objects: [
    obj('racks', 'Server Racks', 24, 36, 290, 72, {
      layer: 'back', approach: false, aliases: ['servers', 'rows', 'lights'],
      interactions: [
        I('look', [say('Rows and rows of servers, blinking in a language only they understand. None of them are B4.')]),
        I('take', [say("You'd need a much bigger bag. And a bigger budget.")]),
        I('use', [say("These aren't the servers you're looking for. You need rack B4.")]),
      ],
    }),
    obj('crac', 'Air Conditioner', 122, 38, 44, 70, {
      layer: 'back', approach: false, aliases: ['crac', 'ac', 'air conditioning', 'air con'],
      interactions: [
        I('look', [say("A computer-room air conditioner, roaring like a jet engine. It's 17 degrees in here.")]),
        I('use', [say("You'd need a facilities ticket for that. You've had enough tickets for one day.")]),
      ],
    }),
    obj('epo', 'Big Red Button', 26, 60, 18, 24, {
      layer: 'back', walkTo: { x: 36, y: 128, facing: 'up' }, aliases: ['epo', 'button', 'red button', 'emergency power off', 'emergency button'],
      art: [
        R(0, 0, 18, 24, '#f5c518'), L([[0, 6], [6, 0]], '#111111', 2), L([[12, 24], [18, 18]], '#111111', 2),
        R(3, 3, 12, 12, '#222222'), E(4, 4, 10, 10, '#e00000'), E(6, 5, 4, 3, '#ff6b6b'),
        T(9, 17, 'EPO', 4, '#111111', { align: 'center' }), GLOW(-10, -10, 38, 36, '#ff2020', 0.5, { pulse: 1200 }) ],
      interactions: [
        I('look', [say('EMERGENCY POWER OFF. A laminated sign reads: "DO NOT PRESS. NO, REALLY. - Facilities".')]),
        I('use', [{
          type: 'gameOver', title: 'Region Offline',
          text: 'You press the big red button. Every fan in the building spins down at once, in one long, mournful sigh.\n\nCheckout is no longer the only thing that is down. Everything is.\n\nYour incident is now a case study, taught at conferences under the title "Don\'t".',
        }]),
        I('take', [say("It's a button, not a souvenir.")]),
      ],
    }),
    obj('cart', 'Crash Cart', 110, 110, 38, 46, {
      baseline: 156, walkTo: { x: 128, y: 170, facing: 'up' }, aliases: ['console', 'cart', 'kvm', 'terminal', 'keyboard', 'monitor'],
      art: [SHADOW(-4, 40, 46, 9, 0.5), 
        R(4, 34, 2, 9, '#555555'), R(32, 34, 2, 9, '#555555'), E(1, 41, 7, 5, '#111111'), E(30, 41, 7, 5, '#111111'),
        R(2, 28, 34, 6, '#4a4f57'), R(5, 22, 28, 6, '#c8ccd2'), L([[7, 24], [31, 24]], '#8a8f99'),
        R(18, 18, 3, 4, '#2a2d33'), R(7, 0, 24, 18, '#1b1f27'), R(9, 2, 20, 13, '#0b2a1a'),
        T(10, 3, 'DB01', 3, '#3ddc84'), T(10, 9, '$', 3, '#3ddc84'), R(14, 9, 3, 5, '#3ddc84', { blink: 1000 }), GLOW(-6, -8, 50, 34, '#3ddc84', 0.3) ],
      interactions: [
        I('look', [say('A crash cart: monitor, keyboard and mouse on wheels, plugged into db-prod-01.')]),
        I('use', finale, { if: [v('driveSwapped')] }),
        I('use', [say('You log in to db-prod-01: "RAID DEGRADED. DISK 100% FULL. 1 DRIVE FAILING." The hardware has to be fixed first.')]),
        I('take', [say("It has wheels, but it's chained to the floor. Someone learned that the hard way.")]),
      ],
    }),
    obj('rack', 'Rack B4', 190, 60, 44, 90, {
      baseline: 150, walkTo: { x: 212, y: 166, facing: 'up' }, aliases: ['rack', 'b4', 'server rack', 'server', 'drive bay', 'raid', 'db-prod-01'],
      art: [
        R(0, 0, 44, 90, '#1e242d', { stroke: '#05070a', lw: 2 }),
        R(14, 3, 16, 7, '#e9ecef'), T(22, 4, 'B4', 5, '#111111', { align: 'center' }),
        R(4, 13, 36, 7, '#2b323c'), R(4, 22, 36, 7, '#2b323c'), R(4, 31, 36, 7, '#2b323c'),
        R(4, 40, 36, 7, '#303845'), R(6, 41, 6, 5, '#12161c'), R(14, 41, 6, 5, '#12161c'), R(22, 41, 6, 5, '#12161c'), R(30, 41, 6, 5, '#12161c'),
        R(4, 49, 36, 7, '#2b323c'), R(4, 58, 36, 7, '#2b323c'), R(4, 67, 36, 7, '#2b323c'), R(4, 76, 36, 10, '#262d37'),
        R(36, 15, 2, 1, '#3ddc84', { blink: 700 }), R(36, 24, 2, 1, '#3ddc84', { blink: 1100 }), R(36, 33, 2, 1, '#4ea8ff', { blink: 500 }),
        R(8, 39, 2, 1, '#3ddc84'), R(16, 39, 2, 1, '#3ddc84'), R(32, 39, 2, 1, '#3ddc84'),
        R(36, 51, 2, 1, '#3ddc84', { blink: 900 }), R(36, 60, 2, 1, '#3ddc84', { blink: 1300 }), R(36, 69, 2, 1, '#f5a524', { blink: 1700 }),
      ],
      interactions: [
        I('look', [say('Rack B4. The door is locked. Through the mesh, one drive light blinks an angry red.')], { if: [v('rackOpen', false)] }),
        I('look', [say('Rack B4, open. The light above drive bay three blinks red: that\'s your failing drive.')], { if: [v('driveSwapped', false)] }),
        I('look', [say('Rack B4. All green. The RAID is rebuilding happily onto the new drive.')]),
        I('use', [say("It's locked.")], { if: [v('rackOpen', false)] }),
        I('use', [say("You'll need a replacement drive before you pull the failing one.")], { if: [v('driveSwapped', false)] }),
        I('use', [say("It's humming along nicely. Leave it be.")]),
        I('use', [say("It's already open.")], { item: 'rackkey', if: [v('rackOpen')] }),
        I('use', [
          hide('rackDoor'), setVar('rackOpen'), sound('door'), score(3, 'openRack'),
          say('The key turns. The rack door swings open with a creak.'),
        ], { item: 'rackkey' }),
        I('use', [say('The rack door is locked.')], { item: 'ssd', if: [v('rackOpen', false)] }),
        I('use', [
          drop('ssd'), hide('badLed'), show('goodLed'), setVar('driveSwapped'), setVar('checkoutStatus', 'DEGRADED'),
          score(10, 'swapDrive'), sound('success'),
          say('You pull the failing drive (hot, and a little sad) and slide the spare SSD into bay three.'),
          say('The bay light flickers... and turns green. The RAID controller starts rebuilding.'),
        ], { item: 'ssd' }),
        I('use', [say('That does not belong in a server rack.')], { item: '*' }),
        I('take', [say("It's 300 kg of servers. Your back says no.")]),
      ],
    }),
    obj('rackDoor', 'Rack Door', 190, 60, 0, 0, {
      baseline: 150,
      art: [
        R(2, 2, 40, 86, '#2a313b', { alpha: 0.86 }), G(4, 4, 36, 82, 6, 14, 0, '#11151a'),
        R(36, 38, 3, 12, '#aab0bb'), E(35, 52, 4, 4, '#d4af37'),
        R(14, 3, 16, 7, '#e9ecef'), T(22, 4, 'B4', 5, '#111111', { align: 'center' }),
      ],
    }),
    obj('badLed', 'Failing Drive Light', 210, 99, 0, 0, {
      baseline: 150, art: [R(0, 0, 4, 2, '#ff3b30', { blink: 420 }), GLOW(-8, -6, 20, 14, '#ff3b30', 0.7, { blink: 420 }) ],
    }),
    obj('goodLed', 'Drive Light', 210, 99, 0, 0, {
      baseline: 150, hidden: true, art: [R(0, 0, 4, 2, '#3ddc84'), GLOW(-8, -6, 20, 14, '#3ddc84', 0.6) ],
    }),
  ],
  exits: [
    exit('toCorridor', 'Corridor', 0, 40, 16, 88, 'corridor', { x: 226, y: 136, facing: 'down' }, {
      walkTo: { x: 8, y: 150 }, arrow: 'left', description: 'Back to the corridor and its comparatively warm air.',
    }),
  ],
};

// ============================================================ DIALOGUES
const dialogues = {
  dana: {
    name: 'Dana: briefing',
    start: 'root',
    nodes: {
      root: {
        lines: [line('dana', "Robin! Checkout is throwing 503s, and the VP is demoing to investors at six. Tell me you're on it.")],
        actions: [score(1, 'talkDana')],
        next: 'menu',
      },
      again: { lines: [line('dana', 'Any progress? The VP keeps asking me, so I keep asking you.')], next: 'menu' },
      menu: {
        lines: [],
        choices: [
          choice("What's broken?", 'broken', { id: 'broken' }),
          choice('How do I get into the data center?', 'dc', { id: 'dc', if: [v('gotBadge', false)] }),
          choice('Who knows the database best?', 'morgan', { id: 'morgan' }),
          choice('Any tips for my first on-call?', 'tips', { id: 'tips', once: true }),
          choice("I'm on it.", '', { id: 'bye' }),
        ],
      },
      broken: {
        lines: [line('dana', "Check the NOC dashboard. My money's on db-prod-01; it's been flaky since the release.")],
        next: 'menu',
      },
      dc: {
        lines: [
          line('dana', 'Gus guards the data center like a dragon guards gold. No incident ticket, no entry.'),
          line('dana', 'File one from your workstation. Your temp password is... somewhere on your desk. I may have hidden it.'),
        ],
        next: 'menu',
      },
      morgan: {
        lines: [
          line('dana', 'Morgan. They\'ve been up for twenty hours and fell asleep in the war room.'),
          line('dana', 'Do NOT wake Morgan without coffee. I mean it.'),
        ],
        next: 'menu',
      },
      tips: {
        lines: [line('dana', 'Three rules. Read the runbook. Never touch the big red button. And never, ever eat my lunch.')],
        next: 'menu',
      },
    },
  },
  gus: {
    name: 'Gus: the gatekeeper',
    start: 'root',
    nodes: {
      root: { lines: [line('gus', 'Evening. This is the data center. Nobody goes in without an incident ticket.')], next: 'menu' },
      menu: {
        lines: [],
        choices: [
          choice("It's an emergency! Checkout is down!", 'emergency', { id: 'emergency', once: true }),
          choice('What happens if I just walk in?', 'walkin', { id: 'walkin', once: true }),
          choice('Long shift?', 'shift', { id: 'shift', once: true }),
          choice("I'll be back.", '', { id: 'bye' }),
        ],
      },
      emergency: { lines: [line('gus', 'Then it\'ll have a ticket number. Real emergencies always do.')], next: 'menu' },
      walkin: { lines: [line('gus', "Then I'd have to fill in a form. And I hate forms more than you'd hate what comes after.")], next: 'menu' },
      shift: { lines: [line('gus', 'Twenty-two years of guarding blinking lights. They never blink at me the same way twice.')], next: 'menu' },
    },
  },
  morganWake: {
    name: 'Morgan: waking up',
    start: 'wake',
    nodes: {
      wake: {
        lines: [
          line('morgan', "...wha? Is that coffee? Oh, that's the good stuff."),
          line('morgan', 'Checkout is down? Let me guess: db-prod-01.'),
          line('morgan', "One of the drives in rack B4 is failing. The RAID's degraded and it's been retrying writes until the disk filled up with error logs."),
          line('morgan', 'Swap the bad drive for a spare, then purge the logs and restart checkout from the crash cart.'),
          line('morgan', "Here's the rack key. We're out of spare drives... although I swear I saw Sam using one as a coaster."),
        ],
        actions: [give('rackkey'), setVar('needDisk'), score(5, 'rackKey')],
      },
    },
  },
  morgan: {
    name: 'Morgan: awake',
    start: 'root',
    nodes: {
      root: { lines: [line('morgan', '*sips coffee* What do you need?')], next: 'menu' },
      menu: {
        lines: [],
        choices: [
          choice('Remind me what to do?', 'steps', { id: 'steps' }),
          choice('Where can I find a spare drive?', 'spare', { id: 'spare', if: [has('ssd', false), v('driveSwapped', false)] }),
          choice('Go back to sleep, Morgan.', '', { id: 'bye', actions: [say("Don't tempt me.", 'morgan')] }),
        ],
      },
      steps: { lines: [line('morgan', 'Unlock rack B4. Swap in a spare drive. Then purge the logs and restart checkout from the crash cart.')], next: 'menu' },
      spare: { lines: [line('morgan', 'Sam. Break room. The "coaster". Trust me.')], next: 'menu' },
    },
  },
  sam: {
    name: 'Sam: the intern',
    start: 'root',
    nodes: {
      root: { lines: [line('sam', 'Oh hey! Want to hear about my YAML linter? It lints other linters.')], next: 'menu' },
      menu: {
        lines: [],
        choices: [
          choice('What are you doing here so late?', 'late', { id: 'late', once: true }),
          choice('Do you have a spare SSD?', 'ssd', { id: 'ssd', if: [v('needDisk'), has('ssd', false), v('driveSwapped', false)] }),
          choice('Is that a hard drive under your drink?', 'coaster', { id: 'coaster', once: true, if: [v('needDisk', false)] }),
          choice('Bye, Sam.', '', { id: 'bye' }),
        ],
      },
      late: { lines: [line('sam', "Waiting for my Kubernetes certification exam to load. It's been loading since Tuesday.")], next: 'menu' },
      coaster: { lines: [line('sam', "This? It's my coaster. Great heat dissipation. Why, do you need it for something?")], next: 'menu' },
      ssd: {
        lines: [
          line('sam', 'A spare SSD? Like... this coaster?'),
          line('sam', "Oh. Oh no. It IS an SSD. Here, take it. Please don't tell Morgan."),
        ],
        actions: [give('ssd'), hide('coaster', 'breakroom'), score(5, 'gotSsd')],
        next: 'menu',
      },
    },
  },
};

// ============================================================ ITEMS
const duckHints = [
  [[v('sawAlert', false)], 'Have you looked at the big dashboard on the bullpen wall?'],
  [[v('loggedIn', false), has('note', false), v('foundSticky', false)], 'Your workstation is locked. People hide passwords in the silliest places. Like under keyboards.'],
  [[v('loggedIn', false)], 'You have the password now. Log in to your workstation.'],
  [[v('gotBadge', false), has('ticket', false)], 'Your ticket went to the printer. Go and get it.'],
  [[v('gotBadge', false)], 'Gus wants a ticket. You have a ticket. Connect the dots.'],
  [[v('dcUnlocked', false)], 'That visitor badge goes on the reader next to the data center door.'],
  [[v('morganAwake', false), has('coffee', false), v('beansLoaded', false), has('beans', false)], "Morgan won't wake up without coffee, and the break room machine is out of beans. Try the cupboard."],
  [[v('morganAwake', false), has('coffee', false), v('beansLoaded', false)], 'Put the beans in the coffee machine.'],
  [[v('morganAwake', false), has('coffee', false), has('mug', false)], "You'll need a mug. Yours is on your desk."],
  [[v('morganAwake', false), has('coffee', false)], 'Use your mug on the coffee machine.'],
  [[v('morganAwake', false)], 'Give the coffee to Morgan in the war room.'],
  [[has('ssd', false), v('driveSwapped', false)], 'Morgan said you need a spare drive. Sam has a very suspicious "coaster". Ask about it.'],
  [[v('rackOpen', false)], 'Use the rack key on rack B4 in the data center.'],
  [[v('driveSwapped', false)], 'Put the spare SSD into the open rack.'],
  [[], 'Hardware fixed. Now use the crash cart to clean up and restart checkout.'],
];

const items = {
  mug: { name: 'Coffee Mug', icon: '🍵', aliases: ['mug', 'cup'], description: "Your mug: WORLD'S OKAYEST ENGINEER. It's empty.", interactions: [] },
  note: {
    name: 'Sticky Note', icon: '🟨', aliases: ['note', 'password', 'postit'],
    description: 'In Dana\'s handwriting: "Robin temp pw: Ch4ngeMe!" Security would be thrilled.', interactions: [],
  },
  ticket: { name: 'Incident Ticket', icon: '🎫', aliases: ['ticket', 'printout', 'inc'], description: 'INC-0451. SEV-1. "Checkout returns 503." Freshly printed and still warm.', interactions: [] },
  badge: { name: 'Visitor Badge', icon: '🪪', aliases: ['badge', 'card', 'pass'], description: 'VISITOR - DATA CENTER. The photo is of someone else entirely.', interactions: [] },
  beans: { name: 'Coffee Beans', icon: '🫘', aliases: ['beans', 'bag'], description: 'A bag of dark roast: "INCIDENT RESPONSE BLEND".', interactions: [] },
  coffee: {
    name: 'Mug of Coffee', icon: '☕', aliases: ['coffee', 'mug', 'cup'],
    description: 'Fresh, hot, and strong enough to restart a database.',
    interactions: [I('use', [say('You resist. This coffee has a higher purpose.')])],
  },
  duck: {
    name: 'Rubber Duck', icon: '🦆', aliases: ['duck', 'rubber duck'],
    description: 'The team\'s debugging duck. Explaining a problem to it works more often than it should. (Talk to it for a hint.)',
    interactions: [
      ...duckHints.map(([conds, hint]) => I('talk', [sound('beep'), say(`You explain the problem to the duck. It stares back. Somehow you realise: ${hint}`)], conds.length ? { if: conds } : {})),
      I('use', [sound('beep'), say('Squeak! The duck seems to want a conversation. Try talking to it.')]),
    ],
  },
  rackkey: { name: 'Rack Key', icon: '🔑', aliases: ['key', 'rack key'], description: 'A small brass key on a lanyard labelled "B4".', interactions: [] },
  ssd: { name: 'Spare SSD', icon: '💾', aliases: ['ssd', 'drive', 'disk', 'spare'], description: 'A 1 TB enterprise SSD, with a faint coffee ring on top.', interactions: [] },
};

// ============================================================ GAME
const variables = {};
const decl = (key, type, initial, description) => { variables[key] = { type, initial, description }; };
decl('checkoutStatus', 'text', 'DOWN', 'Shown on the HUD.');
decl('talkedDana', 'bool', false, 'Has had the briefing.');
decl('sawAlert', 'bool', false, 'Read the NOC dashboard.');
decl('foundSticky', 'bool', false, 'Found the password note under the keyboard.');
decl('loggedIn', 'bool', false, 'Logged in to the workstation.');
decl('ticketPrinted', 'bool', false, 'Incident ticket printed.');
decl('gotBadge', 'bool', false, 'Gus handed over a visitor badge.');
decl('gusMoved', 'bool', false, 'Gus stepped aside.');
decl('dcUnlocked', 'bool', false, 'Data center door unlocked.');
decl('cupboardOpen', 'bool', false, 'Break room cupboard is open.');
decl('beansTaken', 'bool', false, 'Took the beans from the cupboard.');
decl('beansLoaded', 'bool', false, 'Coffee machine has beans.');
decl('fridgeOpen', 'bool', false, 'Fridge door is open.');
decl('sawCoaster', 'bool', false, 'Noticed the SSD coaster.');
decl('morganAwake', 'bool', false, 'Morgan has been woken.');
decl('needDisk', 'bool', false, 'Morgan asked for a spare drive.');
decl('rackOpen', 'bool', false, 'Rack B4 is unlocked.');
decl('driveSwapped', 'bool', false, 'Failing drive replaced.');
decl('fixed', 'bool', false, 'Checkout restored.');

const game = {
  format: FORMAT,
  id: 'five-nines',
  meta: {
    title: 'Five Nines',
    subtitle: 'An On-Call Adventure',
    author: 'Scenewright Samples',
    description: "4:59 PM, Friday. Checkout is down, the VP demos at six, and you're the junior DevOps engineer holding the pager. Can you restore service before the weekend?",
    maxScore: 0,
    ranks: [
      { min: 0, title: 'Intern' },
      { min: 25, title: 'Junior DevOps Engineer' },
      { min: 50, title: 'Site Reliability Engineer' },
      { min: 80, title: 'Principal Engineer' },
      { min: 100, title: 'Five-Nines Legend' },
    ],
  },
  settings: {
    startScene: 'bullpen',
    player: 'player',
    walkSpeed: 64,
    hud: [{ label: 'Checkout', var: 'checkoutStatus' }],
    onStart: [
      sound('alarm'),
      say('FRIDAY, 4:59 PM. Quokka Cloud HQ.'),
      say("Release 2.3 shipped ten minutes ago. You were halfway into your coat when your pager went off."),
      say('*BZZT* SEV-1: checkout-api is DOWN. Customers cannot buy anything.'),
      say('Robin! Over here, now!', 'dana'),
    ],
  },
  defaults: {
    look: "It's {name}. Nothing out of the ordinary.",
    lookScene: 'You look around.',
    take: "You can't take that. Well, you could, but it's not in the runbook.",
    use: 'Nothing happens. Like most changes on a Friday.',
    useItem: "That doesn't work. You check the runbook; it has nothing to say about that either.",
    talk: "{name} has nothing to say. Not even \"any update?\"",
    blocked: "You can't go that way right now.",
  },
  variables,
  characters: {
    player: {
      name: 'Robin', color: '#8fd3ff',
      appearance: { skin: '#e0ac69', hair: '#3b2a1a', hairStyle: 'short', shirt: '#2e7dd7', pants: '#2b2b3a', shoes: '#151515', outfit: 'shirt', extras: ['lanyard'] },
    },
    dana: {
      name: 'Dana', color: '#e0aaff',
      appearance: { skin: '#8d5524', hair: '#1b1b1b', hairStyle: 'bun', shirt: '#9d4edd', pants: '#222222', shoes: '#111111', outfit: 'jacket', jacket: '#3c2a5c', extras: ['glasses'] },
    },
    gus: {
      name: 'Gus', color: '#a8dadc',
      appearance: { skin: '#f1c27d', hair: '#8a8a8a', hairStyle: 'bald', shirt: '#2b4a7a', pants: '#14213d', shoes: '#0b0b0b', outfit: 'uniform', extras: ['cap', 'beard'] },
    },
    morgan: {
      name: 'Morgan', color: '#90e0a0',
      appearance: { skin: '#c68642', hair: '#d62828', hairStyle: 'long', shirt: '#2a9d8f', pants: '#264653', shoes: '#222222', outfit: 'hoodie', extras: ['glasses'] },
    },
    sam: {
      name: 'Sam', color: '#ffd166',
      appearance: { skin: '#ffdbac', hair: '#f4d35e', hairStyle: 'spiky', shirt: '#ff7f11', pants: '#3d5a80', shoes: '#f4f4f4', outfit: 'tee', extras: ['headset'] },
    },
  },
  items,
  dialogues,
  scenes: { bullpen, corridor, breakroom, warroom, datacenter },
};

// ------------------------------------------------------------ output
const json = JSON.stringify(game, null, 2) + '\n';
if (process.argv.includes('--stdout')) {
  process.stdout.write(json);
} else {
  const file = path.join(ROOT, 'games', 'five-nines', 'game.json');
  if (fs.existsSync(file) && !process.argv.includes('--force')) {
    console.log(`${path.relative(ROOT, file)} already exists; use --force to overwrite it (this discards Designer edits).`);
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, json);
    console.log(`Wrote ${path.relative(ROOT, file)} (${(json.length / 1024).toFixed(1)} KB)`);
  }
}
