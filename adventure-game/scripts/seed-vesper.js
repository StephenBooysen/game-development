#!/usr/bin/env node
// Generates "Breach at Vesper Ring" into games/vesper-ring/game.json.
// A second game for the same engine: everything is ordinary Scenewright data.
//
//   node scripts/seed-vesper.js           # writes only if missing
//   node scripts/seed-vesper.js --force   # overwrite (discards Designer edits!)
//   node scripts/seed-vesper.js --stdout  # print instead of writing

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMAT } from '../public/shared/schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ------------------------------------------------------------ art helpers
const R = (x, y, w, h, fill, o = {}) => ({ type: 'rect', x, y, w, h, ...(fill ? { fill } : {}), ...o });
const E = (x, y, w, h, fill, o = {}) => ({ type: 'ellipse', x, y, w, h, ...(fill ? { fill } : {}), ...o });
const P = (points, fill, o = {}) => ({ type: 'poly', points, ...(fill ? { fill } : {}), ...o });
const L = (points, stroke, lw = 1, o = {}) => ({ type: 'line', points, stroke, lw, ...o });
const T = (x, y, text, size, fill, o = {}) => ({ type: 'text', x, y, text, size, fill, align: 'left', font: 'pixel', ...o });
const G = (x, y, w, h, cols, rows, vanish, stroke, o = {}) => ({ type: 'grid', x, y, w, h, cols, rows, vanish, stroke, lw: 1, ...o });
const named = (name, shape) => ({ name, ...shape });
const GLOW = (x, y, w, h, color, intensity = 0.5, o = {}) => ({ type: 'light', x, y, w, h, color, intensity, blend: 'screen', ...o });
const BEAM = (points, color, intensity = 0.25, o = {}) => ({ type: 'beam', points, color, intensity, blend: 'screen', fade: 'down', ...o });
const SHADOW = (x, y, w, h, intensity = 0.45, o = {}) => ({ type: 'shadow', x, y, w, h, color: '#000000', intensity, ...o });
const FX = (kind, x, y, w, h, color, count = 20, o = {}) => ({ type: 'particles', x, y, w, h, kind, count, color, speed: 1, size: 1, ...o });

// Stars and a gas giant seen through a window (box = the visible area)
const stars = (x, y, w, h, n = 14) => FX('twinkle', x, y, w, h, '#ffffff', n, { speed: 0.6, name: 'Stars' });
function planetIn(x, y, w, h) {
  return [
    E(x, y, w, h, '#c9955a', { fill2: '#7a4b2a', texture: 'stripes', texColor: '#5a3a20', texAlpha: 0.22, name: 'Gas giant' }),
    E(x + w * 0.1, y + h * 0.42, w * 0.8, h * 0.1, '#e8c48f', { alpha: 0.35 }),
    E(x + w * 0.15, y + h * 0.66, w * 0.7, h * 0.08, '#8c5a33', { alpha: 0.4 }),
  ];
}
// A round window with a view inside it
function porthole(cx, cy, r) {
  return [
    E(cx - r - 3, cy - r - 3, (r + 3) * 2, (r + 3) * 2, '#8fa3b8', { fill2: '#55657a', name: 'Porthole frame' }),
    E(cx - r, cy - r, r * 2, r * 2, '#03050b', { fill2: '#0a1330', name: 'Porthole view' }),
    ...planetIn(cx - r + 4, cy - 2, r * 2 - 8, r + 2),
    stars(cx - r + 3, cy - r + 3, r * 2 - 6, r * 2 - 8, 6),
  ];
}
// Sliding doors set into a back wall
function door(x, y, w, h, o = {}) {
  const sign = o.sign || '';
  return [
    R(x - 3, y - 3, w + 6, h + 3, '#0b1016', { name: 'Door frame' }),
    R(x, y, w, h, o.fill || '#3a4a5c', { fill2: o.fill2 || '#28343f', texture: 'panel', texAlpha: 0.2, name: 'Door' }),
    L([[x + w / 2, y + 2], [x + w / 2, y + h - 2]], '#1b232c', 1),
    R(x + w - 6, y + h * 0.5, 2, 6, '#c3cbd5'),
    ...(sign ? [R(x - 2, y - 11, w + 4, 8, '#0b1016'), T(x + w / 2, y - 9, sign, 5, o.signFill || '#e8edf2', { align: 'center' })] : []),
  ];
}
// Alternating black and yellow hazard band
const HAZ = (x, y, w, h) => R(x, y, w, h, '#f2b705', { texture: 'stripes', texColor: '#1b1b1b', texAlpha: 0.9, name: 'Hazard band' });

// ------------------------------------------------------------ logic helpers
const say = (text, speaker) => (speaker ? { type: 'say', speaker, text } : { type: 'say', text });
const setVar = (key, value = true) => ({ type: 'setVar', key, value });
const addVar = (key, amount = 1) => ({ type: 'addVar', key, amount });
const score = (points, key) => ({ type: 'score', points, key });
const give = (item) => ({ type: 'giveItem', item });
const drop = (item) => ({ type: 'removeItem', item });
const hide = (object, scene) => (scene ? { type: 'hide', scene, object } : { type: 'hide', object });
const show = (object, scene) => (scene ? { type: 'show', scene, object } : { type: 'show', object });
const sound = (s) => ({ type: 'sound', sound: s });
const dialogue = (d, node) => (node ? { type: 'dialogue', dialogue: d, node } : { type: 'dialogue', dialogue: d });
const iff = (conds, then, otherwise = []) => ({ type: 'if', if: conds, then, else: otherwise });
const v = (key, value = true, op = '==') => ({ type: 'var', key, op, value });
const has = (item, value = true) => ({ type: 'has', item, value });
const die = (title, text) => ({ type: 'gameOver', title, text });
const winGame = (title, text) => ({ type: 'win', title, text });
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

// ------------------------------------------------------------ variables
const variables = {};
const decl = (key, type, initial, description) => { variables[key] = { type, initial, description }; };
decl('sectorStatus', 'text', 'VACUUM', 'Shown on the HUD.');
decl('talkedIris', 'bool', false, 'Has had the briefing.');
decl('gotCoffee', 'bool', false, 'Poured the coffee for Iris.');
decl('powerOn', 'bool', false, 'Airlock power restored.');
decl('patchSealed', 'bool', false, 'Sealant is on the back of the patch plate.');
decl('sealed', 'bool', false, 'Breach sealed from outside.');
decl('finaleDone', 'bool', false, 'The final scene with Iris has played.');
decl('iris_trust', 'number', 0, 'Goes up for kindness (coffee, asking how she is). Changes Iris\'s finale.');
decl('iris_smitten', 'bool', false, 'Iris has fallen for you.');

// ------------------------------------------------------------ items
const items = {
  lockout: {
    name: 'Lockout Key', icon: '🔑', aliases: ['key', 'lockout', 'padlock key'],
    description: 'A brass key on a red tag: "K. KADE. DO NOT LOSE."', interactions: [],
  },
  wrench: {
    name: 'Spanner', icon: '🔧', aliases: ['spanner', 'wrench'],
    description: 'A heavy adjustable spanner. Sensible.', interactions: [],
  },
  sealant: {
    name: 'Sealant Canister', icon: '🧴', aliases: ['sealant', 'canister', 'foam'],
    description: 'Emergency hull sealant. It expands to forty times its volume and takes its job very seriously.', interactions: [],
  },
  patch: {
    name: 'Hull Patch Plate', icon: '🟫', aliases: ['patch', 'plate'],
    description: 'A steel plate, stamped SPARE. It is not spare any more.',
    interactions: [
      I('use', [
        iff([v('patchSealed', false)], [
          setVar('patchSealed'),
          drop('sealant'),
          score(10, 'sealPlate'),
          sound('success'),
          say('You bead the sealant around the back of the plate. The foam starts to bloom.'),
        ], [say('It is already sealed.')]),
      ], { item: 'sealant' }),
    ],
  },
  coffee: {
    name: 'Coffee', icon: '☕', aliases: ['coffee', 'cup', 'mug'],
    description: 'Black, hot, and very much meant for Iris.', interactions: [],
  },
  suit: {
    name: 'EVA Suit', icon: '🧑‍🚀', aliases: ['suit', 'eva', 'spacesuit'],
    description: 'A hard-shell maintenance suit. Pressure: green.', interactions: [],
  },
  tether: {
    name: 'Safety Tether', icon: '🪢', aliases: ['tether', 'line', 'rope', 'clip'],
    description: '30 metres of orange line with a clip that has never once failed. Clip it on before you go outside.',
    interactions: [],
  },
};

// ------------------------------------------------------------ dialogues
const dialogues = {
  iris: {
    name: 'Iris: briefing',
    start: 'root',
    nodes: {
      root: {
        lines: [
          line('iris', "Ren. Good, you're here. Sector Four has been in vacuum for eleven minutes."),
          line('iris', "A micrometeoroid went through the hull. Automation sealed the spoke, and the breaker in Engineering tripped with it. The airlock needs power to cycle, so nobody can get out there to fix it."),
          line('iris', "The breaker is locked out. I have the key, and I'm giving it to you. Don't lose it, I am not getting another from Operations."),
        ],
        actions: [setVar('talkedIris'), give('lockout'), score(5, 'briefing')],
        next: 'menu',
      },
      again: { lines: [line('iris', 'Still here? Go and get that breaker running.')], next: 'menu' },
      menu: {
        lines: [],
        choices: [
          choice('What do I need to do?', 'plan', { id: 'plan' }),
          choice('How are you holding up?', 'hold', { id: 'hold', once: true, actions: [addVar('iris_trust'), score(5, 'askIris')] }),
          choice("I'm on it.", '', { id: 'bye' }),
        ],
      },
      plan: {
        lines: [line('iris', 'Power the airlock from Engineering. Suit up, clip on the tether. Take the spare plate off the wall and seal it. Then patch the hole from outside. And come back in one piece, Ren.')],
        next: 'menu',
      },
      hold: {
        lines: [
          line('iris', "Honestly? My sister Mara lives in Sector Four. Her bunk is at the far end, under the hydroponics."),
          line('iris', "She's asleep, and so is everyone out there. They don't know yet. So no, I'm not holding up great. Don't make me say it twice."),
        ],
        next: 'menu',
      },
    },
  },
  hollis: {
    name: 'Hollis: engineering',
    start: 'root',
    nodes: {
      root: {
        lines: [
          line('hollis', "Don't mind the leg. Went over a cable tray this morning. The reactor's fine, and the breaker's tripped on a load fault."),
          line('hollis', "The padlock on it is Iris's, and so is the key. The spanner's on the rack, and the spare plate's bolted to the wall. Unbolt it, seal it, go outside. Simple. Simple is the only thing I trust at three in the morning."),
        ],
        next: 'menu',
      },
      again: { lines: [line('hollis', 'Spanner on the rack. Plate on the wall. Go on.')], next: 'menu' },
      menu: {
        lines: [],
        choices: [
          choice('How bad is the hole?', 'bad', { id: 'bad' }),
          choice('Thanks, Hollis.', '', { id: 'bye' }),
        ],
      },
      bad: {
        lines: [line('hollis', "About the size of a bin lid. Six compartments have lost their air, and the spoke's bunks are full. Bad enough that I'm not going to make a joke about it.")],
        next: 'menu',
      },
    },
  },
  irisRadio: {
    name: 'Iris: radio',
    start: 'root',
    nodes: {
      root: {
        lines: [
          line('iris', "Ren? Pressure's climbing in Sector Four. It's holding."),
          line('iris', "...Don't you dare die on me out there. Get back inside, in one piece, where I can yell at you properly."),
        ],
      },
    },
  },
  finale: {
    name: 'Iris: finale',
    start: 'root',
    nodes: {
      root: {
        lines: [
          line('', 'Flight Control is quiet for the first time all night. Iris has stopped pretending to watch the screens.'),
          line('iris', "Sector Four's pressure is nominal. Eleven hundred people are still asleep, and when they wake up they'll never know how close it was."),
          line('iris', 'You did that.'),
          line('iris', "I spent the whole night telling myself not to notice you. It didn't work."),
          line('iris', 'I think I\'m falling for you, Ren. That is extremely inconvenient.'),
        ],
        next: 'menu',
      },
      menu: {
        lines: [],
        choices: [
          choice('I brought you coffee for a reason, Iris.', 'yes', { id: 'warm', if: [v('iris_trust', 2, '>=')] }),
          choice("Then let's get coffee. I know a machine that's only mostly broken.", 'yes', { id: 'coffee' }),
        ],
      },
      yes: {
        lines: [
          line('iris', 'Only if you bring the coffee. And only if you stop calling it "mostly broken."'),
          line('iris', 'Welcome to the Ring, Ren. Stay for the next shift.'),
        ],
        actions: [setVar('iris_smitten'), score(10, 'finale'), setVar('finaleDone')],
      },
    },
  },
};

// ------------------------------------------------------------ scenes

// ============================================================ QUARTERS
const quarters = {
  name: 'Crew Quarters',
  description: 'Your bunk, your locker, and a porthole full of gas giant. The alarm light pulses red over the door.',
  bgColor: '#05070b',
  background: [
    named('Wall', R(0, 0, 320, 122, '#2a3644', { fill2: '#1f2934', texture: 'panel', texAlpha: 0.2 })),
    named('Ceiling', R(0, 0, 320, 10, '#141b24')),
    named('Floor', R(0, 122, 320, 78, '#262c35', { fill2: '#1a1e25', texture: 'metal', texAlpha: 0.25 })),
    G(0, 122, 320, 78, 10, 4, 0.5, '#10151c'),
    named('Alarm light', E(150, 3, 22, 4, '#ff3b30', { blink: 900 })),
    GLOW(124, -12, 74, 40, '#ff3b30', 0.45, { pulse: 1200, name: 'Alarm glow' }),
    ...porthole(216, 34, 24),
    GLOW(214, 14, 36, 36, '#8fb4ff', 0.12, { name: 'Porthole glow' }),
    R(20, 74, 84, 4, '#4b5a6b'),
    named('Mattress', R(22, 62, 80, 14, '#2e7d6b', { fill2: '#1f5a4d' })),
    R(26, 56, 22, 8, '#dfe6ee', { fill2: '#b8c3cf' }),
    R(20, 78, 4, 40, '#3a4654'), R(100, 78, 4, 40, '#3a4654'),
    SHADOW(14, 116, 96, 10, 0.5),
    ...door(128, 60, 34, 62, { sign: 'CORRIDOR', fill: '#4a5a6e' }),
    R(260, 58, 46, 64, '#4f6175', { fill2: '#3a4a5c', stroke: '#26303c', lw: 1, name: 'Locker' }),
    L([[264, 64], [264, 116]], '#3a4654', 1, { alpha: 0.6 }),
    R(298, 88, 2, 8, '#d0d6dd'),
    T(283, 66, 'REN-07', 5, '#e8edf2', { align: 'center' }),
    named('Poster', R(56, 26, 42, 30, '#0f2a3a', { stroke: '#2ec4b6', lw: 1 })),
    T(77, 31, 'EAT.', 5, '#e8edf2', { align: 'center' }),
    T(77, 39, 'SLEEP.', 5, '#e8edf2', { align: 'center' }),
    T(77, 47, 'PATCH.', 5, '#ffb703', { align: 'center' }),
    named('Intercom', R(166, 72, 18, 14, '#1b2430', { stroke: '#4b5a6b', lw: 1 })),
    E(172, 76, 4, 4, '#3ddc84', { blink: 1400 }),
  ],
  lighting: { ambient: '#ff9a8a', strength: 0.14, vignette: 0.3 },
  objects: [
    obj('bunk', 'Your Bunk', 16, 56, 92, 66, {
      layer: 'back', aliases: ['bed', 'mattress'],
      description: 'Your bunk. Still warm from the three hours of sleep you got.',
      interactions: [
        I('use', [say('You lie down for a second. The alarm politely disagrees.')]),
        I('take', [say("It's bolted to the frame. You're not that kind of tech.")]),
      ],
    }),
    obj('porthole', 'Porthole', 184, 6, 64, 58, {
      layer: 'back', aliases: ['window', 'view', 'porthole', 'planet', 'gas giant'], approach: false,
      description: 'A gas giant turns slowly outside. Somewhere on the far side of the ring, something is venting into space.',
      interactions: [I('look', [say('Banded clouds, a thin line of frost drifting off the ring, and a faint red flicker where Sector Four should be.')])],
    }),
    obj('locker', 'Your Locker', 260, 58, 46, 64, {
      layer: 'back', aliases: ['locker', 'cupboard'],
      description: 'Your locker. A flight jacket, two spare socks, and a laminated card that says ON-CALL.',
      interactions: [I('take', [say("It's locked. Your code is still your birthday. Nobody has changed it since orientation.")])],
    }),
    obj('intercom', 'Intercom', 164, 70, 22, 18, {
      layer: 'back', aliases: ['intercom', 'speaker', 'panel'],
      description: 'The intercom is still crackling.',
      interactions: [
        I('talk', [say('The intercom crackles. "Ren, it\'s Flight Control. Get up here. Now. Please." (It\'s the please that frightens you.)')]),
        I('use', [say('You press the call button. It answers with a hiss and a second, quieter alarm.')]),
      ],
    }),
  ],
  exits: [
    exit('toCorridor', 'Corridor', 128, 60, 34, 62, 'corridor', { x: 28, y: 132, facing: 'up' }, {
      walkTo: { x: 145, y: 132 }, arrow: 'up', description: 'The sliding door to the spine corridor.',
    }),
  ],
  onFirstEnter: [],
  onEnter: [],
  walkArea: { polygon: [[2, 128], [318, 128], [318, 196], [2, 196]], blockers: [] },
  scale: { farY: 126, far: 0.78, nearY: 196, near: 1.0 },
  spawn: { x: 160, y: 172, facing: 'up' },
};

// ============================================================ CORRIDOR
const corridor = {
  name: 'Ring Spine Corridor',
  description: 'The spine corridor runs round the station in a long curve. Doors to Quarters, Flight Control and Engineering, and a hazard-striped hatch to Sector Four.',
  bgColor: '#05070b',
  background: [
    named('Wall', R(0, 0, 320, 122, '#2e3b4b', { fill2: '#243040', texture: 'panel', texAlpha: 0.2 })),
    named('Ceiling', R(0, 0, 320, 12, '#141b24')),
    ...[40, 150, 260].map((x) => [
      R(x, 3, 40, 4, '#dfe9f5', { name: 'Light' }),
      GLOW(x - 20, -10, 80, 36, '#dfe9f5', 0.32, { name: 'Light glow' }),
    ]).flat(),
    named('Floor', R(0, 122, 320, 78, '#2a2f38', { fill2: '#1b1f26', texture: 'metal', texAlpha: 0.25 })),
    G(0, 122, 320, 78, 12, 5, 0.55, '#0f141b'),
    // a strip of window with the planet inside it
    R(62, 30, 196, 26, '#03050b', { fill2: '#0a1330', name: 'Window' }),
    stars(64, 32, 192, 22, 16),
    ...planetIn(206, 36, 44, 18),
    R(60, 28, 200, 2, '#55657a'),
    named('Wall trim', R(0, 118, 320, 4, '#3a4a5c')),
    // doors
    ...door(10, 66, 36, 56, { sign: 'QUARTERS', fill: '#4a5a6e' }),
    ...door(100, 66, 40, 56, { sign: 'FLIGHT CONTROL', fill: '#2c4a63' }),
    ...door(196, 66, 40, 56, { sign: 'ENGINEERING', fill: '#5a4a3c' }),
    // Sector Four: a hazard-striped hatch with a red lamp
    R(259, 63, 52, 60, '#2b2f36', { name: 'Sector Four hatch frame' }),
    HAZ(259, 102, 52, 21),
    T(285, 72, 'SECTOR 4', 5, '#f2b705', { align: 'center' }),
    R(275, 80, 20, 14, '#1b1f27'),
    E(282, 84, 6, 6, '#ff3b30', { blink: 800 }),
    GLOW(252, 58, 66, 58, '#ff3b30', 0.36, { pulse: 1500, name: 'Hatch lamp glow' }),
    // wall furniture
    named('Extinguisher', R(176, 92, 7, 14, '#d62828')),
    R(178, 88, 3, 4, '#222222'),
    named('Notice', R(160, 72, 14, 16, '#e9e4d0', { stroke: '#8a7a50', lw: 1 })),
    T(167, 76, 'NO', 4, '#1b1b1b', { align: 'center' }),
    T(167, 83, 'LOUNGING', 3, '#1b1b1b', { align: 'center' }),
    SHADOW(0, 120, 320, 6, 0.35),
  ],
  lighting: { ambient: '#8fb4ff', strength: 0.14, vignette: 0.3 },
  objects: [
    obj('extinguisher', 'Fire Extinguisher', 174, 90, 12, 18, {
      layer: 'back', aliases: ['extinguisher', 'fire extinguisher'],
      description: 'A red extinguisher, inspected last month. The sticker says so.',
      interactions: [I('take', [say("Not an emergency yet. Let's keep it that way.")])],
    }),
    obj('notice', 'Notice Board', 158, 70, 18, 20, {
      layer: 'back', aliases: ['notice', 'sign', 'board'],
      description: 'NO LOUNGING IN THE SPINE. Someone has added: "EXCEPT IRIS, HER CHAIR IS FASTER."',
      interactions: [I('look', [say('NO LOUNGING IN THE SPINE. Someone added: "EXCEPT IRIS, HER CHAIR IS FASTER."')])],
    }),
    // when the airlock gets power the lamp goes green
    obj('hatchRed', 'Sector Four Hatch', 259, 63, 52, 60, {
      layer: 'back', aliases: ['hatch', 'sector four', 'sector 4', 'airlock', 'red light'],
      description: 'SECTOR FOUR AIRLOCK. The panel says NO POWER and, below it, VACUUM BEYOND.',
      walkTo: { x: 285, y: 134, facing: 'up' },
      interactions: [I('use', [say('Nothing happens. The hatch is dead until the airlock has power.')])],
    }),
    obj('hatchGreen', 'Sector Four Hatch', 259, 63, 52, 60, {
      layer: 'back', hidden: true, aliases: ['hatch', 'sector four', 'sector 4', 'airlock'],
      description: 'SECTOR FOUR AIRLOCK. The panel is green, the hatch is live, and it is waiting for a suit.',
      walkTo: { x: 285, y: 134, facing: 'up' },
      art: [GLOW(252, 58, 66, 58, '#3ddc84', 0.34, { name: 'Hatch lamp glow' }), R(275, 80, 20, 14, '#1b1f27'), E(282, 84, 6, 6, '#3ddc84')],
    }),
  ],
  exits: [
    exit('toQuarters', 'Quarters', 10, 66, 36, 56, 'quarters', { x: 145, y: 128, facing: 'up' }, {
      walkTo: { x: 28, y: 132 }, arrow: 'up', description: 'Your quarters.',
    }),
    exit('toCommand', 'Flight Control', 100, 66, 40, 56, 'command', { x: 30, y: 132, facing: 'right' }, {
      walkTo: { x: 120, y: 132 }, arrow: 'up', description: 'Flight Control. The door hums at you.',
    }),
    exit('toEngineering', 'Engineering', 196, 66, 40, 56, 'engineering', { x: 296, y: 132, facing: 'left' }, {
      walkTo: { x: 216, y: 132 }, arrow: 'up', description: 'Engineering. You can hear the reactor from here.',
    }),
    exit('toAirlock', 'Sector Four Airlock', 259, 63, 52, 60, 'airlock', { x: 44, y: 132, facing: 'right' }, {
      walkTo: { x: 285, y: 134 }, arrow: 'up', description: 'The Sector Four airlock.',
      if: [v('powerOn')],
      blocked: [say('The hatch is dead. The panel says NO POWER. Engineering has the breaker.')],
    }),
  ],
  onFirstEnter: [],
  onEnter: [],
  walkArea: { polygon: [[2, 128], [318, 128], [318, 196], [2, 196]], blockers: [] },
  scale: { farY: 126, far: 0.78, nearY: 196, near: 1.0 },
  spawn: { x: 160, y: 172, facing: 'up' },
};

// ============================================================ COMMAND (FLIGHT CONTROL)
const command = {
  name: 'Flight Control',
  description: 'The ring map fills the far wall. Sector Four is red and flashing. Iris is at her console.',
  bgColor: '#05070b',
  background: [
    named('Wall', R(0, 0, 320, 124, '#1d2a3a', { fill2: '#152030', texture: 'panel', texAlpha: 0.2 })),
    named('Ceiling', R(0, 0, 320, 10, '#101822')),
    named('Floor', R(0, 124, 320, 74, '#202a36', { fill2: '#151c25', texture: 'tiles', texAlpha: 0.25 })),
    G(0, 124, 320, 74, 12, 4, 0.5, '#0d131b'),
    GLOW(60, 14, 200, 80, '#2ec4b6', 0.22, { name: 'Display glow' }),
    named('Left door', R(0, 66, 26, 58, '#243040', { stroke: '#0b1016', lw: 1, name: 'Door' })),
    R(20, 90, 6, 2, '#c3cbd5'),
    // console counter
    named('Counter', R(40, 102, 240, 20, '#2b3644', { fill2: '#1d2631', texture: 'metal', texAlpha: 0.2 })),
    named('Counter top', R(40, 100, 240, 3, '#55657a')),
    SHADOW(40, 120, 240, 8, 0.4),
    ...[66, 150, 226].map((x) => [
      R(x, 88, 34, 14, '#0b1a22', { stroke: '#2ec4b6', lw: 1, name: 'Console screen' }),
      R(x + 2, 90, 30, 10, '#06262c', { texture: 'scanlines', texColor: '#000000', texAlpha: 0.35 }),
      L([[x + 4, 97], [x + 10, 93], [x + 16, 95], [x + 24, 91], [x + 30, 92]], '#2ec4b6', 1, { alpha: 0.7 }),
    ]).flat(),
    // coffee maker corner
    R(258, 60, 22, 26, '#2b2b2b', { fill2: '#1a1a1a', name: 'Coffee maker' }),
    R(261, 63, 16, 6, '#111111'), E(266, 75, 8, 4, '#ffb703', { blink: 1800 }),
    named('Notice', R(20, 40, 16, 18, '#e9e4d0')),
  ],
  lighting: { ambient: '#2a4a6a', strength: 0.32, vignette: 0.38 },
  objects: [
    obj('display', 'Ring Map', 40, 14, 240, 70, {
      layer: 'back', aliases: ['display', 'map', 'screen', 'ring map', 'monitor', 'wall'], approach: false,
      description: 'The ring map. Sector Four is red and flashing.',
      art: [
        R(40, 14, 240, 70, '#071a26', { fill2: '#04111b', name: 'Map screen' }),
        R(42, 16, 236, 66, '#0a2233', { texture: 'scanlines', texColor: '#000000', texAlpha: 0.3 }),
        E(70, 22, 180, 58, null, { stroke: '#2ec4b6', lw: 1, name: 'Ring' }),
        E(90, 28, 140, 46, null, { stroke: '#2ec4b6', lw: 1, alpha: 0.5, name: 'Ring inner' }),
        R(218, 54, 16, 9, '#7a0f14', { name: 'Sector 4 tag' }),
        T(226, 56, 'S4', 6, '#ffdddd', { align: 'center', blink: 700 }),
        T(56, 20, 'RING MAP', 5, '#7fd3ff'),
        T(56, 76, 'SECTOR 4: VACUUM', 5, '#ff8a80', { blink: 900 }),
      ],
      interactions: [
        I('look', [
          score(5, 'seeBreach'),
          say('SECTOR 4: VACUUM. The hull is open, the air loss is climbing, and the lock is dead. Nobody is in the spoke. Yet.'),
        ]),
      ],
    }),
    obj('coffeeMaker', 'Coffee Maker', 258, 60, 22, 26, {
      layer: 'back', aliases: ['coffee', 'coffee maker', 'machine', 'pot'],
      description: 'A coffee maker that has seen better decades.',
      interactions: [
        I('take', [
          iff([v('gotCoffee', false)], [
            setVar('gotCoffee'),
            give('coffee'),
            say('You pour a cup. It smells like it might restart a reactor. It is for Iris.'),
          ], [say('The pot is empty. Iris got the last cup, and then she got a second one.')]),
        ]),
        I('use', [say('It hisses at you, which feels personal.')]),
      ],
    }),
    actor('iris', 'Iris Kade', 'iris', 176, 130, {
      dir: 'up', aliases: ['iris', 'kade', 'flight controller', 'woman', 'her'],
      description: 'Iris Kade, flight controller. Headset on, hair tied back, and a face that has not slept since the alarm.',
      interactions: [
        I('talk', [
          iff([v('talkedIris', false)], [dialogue('iris')], [dialogue('iris', 'again')]),
        ]),
        I('use', [
          say('You try to hand her a sensor. She gives you a look that says no.', 'iris'),
        ]),
        I('use', [
          drop('coffee'),
          addVar('iris_trust'),
          score(5, 'coffee'),
          say('She takes the cup in both hands. "You remembered. Don\'t make a habit of being useful."', 'iris'),
        ], { item: 'coffee' }),
      ],
    }),
  ],
  exits: [
    exit('toCorridor', 'Corridor', 0, 66, 26, 58, 'corridor', { x: 118, y: 132, facing: 'up' }, {
      walkTo: { x: 26, y: 132 }, arrow: 'left', description: 'The door back to the spine corridor.',
    }),
  ],
  onFirstEnter: [],
  // after the seal: Iris finds you, and the game ends
  onEnter: [
    iff([v('sealed'), v('finaleDone', false)], [
      dialogue('finale'),
      winGame('Breach Sealed', 'Sector Four is holding, and the air is back in the spoke.\n\nIris Kade has stopped pretending she is not smiling. Vesper Ring stays up for another shift, and so, it turns out, do you.'),
    ]),
  ],
  walkArea: { polygon: [[2, 124], [318, 124], [318, 196], [2, 196]], blockers: [] },
  scale: { farY: 128, far: 0.78, nearY: 196, near: 1.0 },
  spawn: { x: 60, y: 170, facing: 'up' },
};

// ============================================================ ENGINEERING
const engineering = {
  name: 'Engineering',
  description: 'The reactor hums in its cage. A tool rack, a spare hull plate on the wall, and the breaker cabinet that is keeping the airlock dead.',
  bgColor: '#05070b',
  background: [
    named('Wall', R(0, 0, 320, 124, '#2b2f38', { fill2: '#1f232a', texture: 'panel', texAlpha: 0.22 })),
    named('Ceiling', R(0, 0, 320, 10, '#12161c')),
    L([[0, 14], [320, 14]], '#3d4652', 3),
    L([[0, 22], [320, 22]], '#8a5a2b', 2),
    L([[0, 30], [320, 30]], '#3d4652', 2),
    named('Floor', R(0, 124, 320, 74, '#262c35', { fill2: '#1a1e25', texture: 'metal', texAlpha: 0.3 })),
    G(0, 124, 320, 74, 12, 4, 0.5, '#10151c'),
    HAZ(0, 118, 320, 4),
    // reactor glow, behind the core
    GLOW(104, 20, 112, 116, '#5ab8ff', 0.36, { pulse: 2400, name: 'Reactor halo' }),
    named('Reactor body', R(124, 26, 72, 90, '#3a4450', { fill2: '#262e38', texture: 'metal', texAlpha: 0.25 })),
    E(124, 20, 72, 12, '#4d5865', { fill2: '#3a4450' }),
    E(132, 52, 56, 46, '#ff7a1a', { fill2: '#ff3d00', grad: 'radial', name: 'Core glow' }),
    L([[124, 60], [196, 60]], '#5a6470', 1), L([[124, 84], [196, 84]], '#5a6470', 1),
    SHADOW(114, 114, 92, 10, 0.5),
    // breaker cabinet
    R(236, 40, 52, 84, '#4b5563', { fill2: '#353d49', texture: 'metal', texAlpha: 0.3, stroke: '#222831', lw: 1, name: 'Breaker cabinet' }),
    ...[0, 1, 2, 3].map((i) => R(244, 50 + i * 12, 14, 8, i === 2 ? '#2b3340' : '#3ddc84')),
    R(262, 92, 16, 14, '#2b3340', { stroke: '#111', lw: 1 }),
    R(266, 86, 2, 8, '#ff3b30', { name: 'Tripped lever' }),
    R(264, 98, 10, 8, '#f2b705', { name: 'Padlock' }),
    E(265, 94, 8, 6, null, { stroke: '#c3cbd5', lw: 1, name: 'Shackle' }),
    FX('sparks', 240, 100, 44, 10, '#ffb703', 5, { name: 'Breaker sparks', speed: 0.7 }),
    // tool rack
    R(12, 36, 62, 74, '#3d4652', { fill2: '#2b323c', stroke: '#1b2028', lw: 1, name: 'Tool rack' }),
    ...[0, 1, 2].map((i) => R(16, 42 + i * 22, 54, 2, '#6b7480')),
    // plate on the wall
    R(14, 92, 52, 30, '#7a8694', { fill2: '#55606c', stroke: '#2a3038', lw: 1, name: 'Spare plate' }),
    T(40, 98, 'SPARE', 5, '#e9e4d0', { align: 'center' }),
    ...[[18, 96], [60, 96], [18, 118], [60, 118]].map(([x, y]) => E(x, y, 4, 4, '#2a3038')),
    // stool and hollis lean-to
    R(144, 116, 16, 3, '#55606c'),
    R(151, 119, 2, 8, '#55606c'),
  ],
  lighting: { ambient: '#ffb070', strength: 0.14, vignette: 0.26 },
  objects: [
    obj('reactor', 'Reactor Core', 104, 20, 112, 116, {
      layer: 'back', aliases: ['reactor', 'core', 'glow'], approach: false,
      description: 'The reactor core. Blue halo, orange heart, and nothing about it is reassuring.',
      interactions: [I('look', [say('The reactor is humming with a steady blue glow. It is the most reliable thing on the station. Please let it stay that way.')])],
    }),
    obj('breaker', 'Breaker Cabinet', 236, 40, 52, 84, {
      layer: 'back', aliases: ['breaker', 'cabinet', 'panel', 'padlock', 'breaker cabinet'],
      walkTo: { x: 252, y: 134, facing: 'up' },
      description: 'Breaker 4-C: TRIPPED. The padlock has a tag: LOCKOUT, K. KADE.',
      interactions: [
        I('look', [say('Breaker 4-C is tripped. The padlock tag says LOCKOUT, K. KADE. Iris has the key.')]),
        I('take', [say("It's bolted into the cabinet. Also, it's live. Don't.")]),
        I('use', [say('The padlock is holding the lever down. You need a key.')]),
        I('use', [
          iff([v('powerOn', false)], [
            setVar('powerOn'),
            setVar('sectorStatus', 'VACUUM - AIRLOCK LIVE'),
            drop('lockout'),
            score(10, 'power'),
            sound('success'),
            say('The padlock opens with a satisfying click. You throw the breaker. Somewhere up the spine, a green lamp lights up.'),
            hide('hatchRed', 'corridor'),
            show('hatchGreen', 'corridor'),
          ], [say('The breaker is already on. The airlock is live.')]),
        ], { item: 'lockout' }),
      ],
    }),
    obj('spanner', 'Spanner', 30, 52, 32, 30, {
      layer: 'back', aliases: ['spanner', 'wrench', 'tool', 'rack', 'tools'],
      description: 'A spanner, hanging on the rack with the other tools.',
      interactions: [
        I('take', [
          give('wrench'), hide('spanner'),
          say('You take the spanner. It is heavier than it looks, which is how you know it is the right one.'),
        ]),
      ],
    }),
    obj('sealant', 'Sealant Canister', 80, 92, 14, 22, {
      layer: 'back', aliases: ['sealant', 'canister', 'foam', 'can'],
      description: 'A squat orange canister labelled HULL SEALANT, EMERGENCY.',
      art: [R(0, 4, 14, 18, '#ff8c00', { fill2: '#c25e00' }), R(3, 0, 8, 4, '#55606c'), R(2, 9, 10, 4, '#fff3d6')],
      interactions: [
        I('take', [give('sealant'), hide('sealant'), say('Emergency hull sealant. It is not for the faint of heart, or for the faint of anything.')]),
      ],
    }),
    obj('plate', 'Spare Plate', 14, 92, 52, 30, {
      layer: 'back', aliases: ['plate', 'spare plate', 'patch', 'hull plate', 'bolts'],
      description: 'A spare hull plate, bolted to the wall with four bolts. Someone wrote SPARE on it, and then, hopefully, forgot.',
      interactions: [
        I('take', [say("It's bolted to the wall with four bolts. You'd need something to undo them.")]),
        I('use', [
          give('patch'), hide('plate'), score(5, 'patchTaken'),
          say('Four bolts, one spanner, and a lot of muttering. The plate comes free in your hands.'),
        ], { item: 'wrench' }),
      ],
    }),
    actor('hollis', 'Hollis Brandt', 'hollis', 152, 134, {
      dir: 'right', aliases: ['hollis', 'brandt', 'chief', 'engineer', 'chief engineer', 'him'],
      description: 'Hollis Brandt, chief engineer. Leg in a splint, cap pulled down, and a coffee that has been cold since 02:00.',
      interactions: [
        I('talk', [
          iff([v('talkedIris', false)], [dialogue('hollis')], [dialogue('hollis', 'again')]),
        ]),
      ],
    }),
  ],
  exits: [
    exit('toCorridor', 'Corridor', 286, 80, 32, 44, 'corridor', { x: 216, y: 132, facing: 'up' }, {
      walkTo: { x: 296, y: 132 }, arrow: 'right', description: 'The door back to the spine.',
    }),
  ],
  onFirstEnter: [],
  onEnter: [],
  walkArea: { polygon: [[2, 128], [318, 128], [318, 196], [2, 196]], blockers: [] },
  scale: { farY: 126, far: 0.78, nearY: 196, near: 1.0 },
  spawn: { x: 220, y: 176, facing: 'up' },
};

// ============================================================ AIRLOCK
const airlock = {
  name: 'Sector Four Airlock',
  description: 'A cold grey airlock. The suit lockers are on the left. The outer hatch, with its big wheel, is on the right.',
  bgColor: '#05070b',
  background: [
    named('Wall', R(0, 0, 320, 124, '#34404f', { fill2: '#26303c', texture: 'panel', texAlpha: 0.22 })),
    named('Ceiling', R(0, 0, 320, 10, '#141b24')),
    GLOW(90, 2, 140, 16, '#ff3b30', 0.28, { pulse: 1800, name: 'Warning strip glow' }),
    R(0, 6, 320, 3, '#f2b705', { texture: 'stripes', texColor: '#1b1b1b', texAlpha: 0.7, name: 'Warning strip' }),
    named('Floor', R(0, 124, 320, 74, '#2a2f38', { fill2: '#1b1f26', texture: 'metal', texAlpha: 0.25 })),
    G(0, 124, 320, 74, 12, 4, 0.5, '#10151c'),
    // viewport onto the hull
    R(96, 22, 128, 52, '#03050b', { fill2: '#0a1330', stroke: '#55657a', lw: 2, name: 'Viewport' }),
    stars(98, 24, 124, 48, 14),
    ...planetIn(120, 52, 80, 28),
    R(96, 22, 128, 2, '#8fa3b8'),
    // suit lockers
    R(12, 40, 40, 86, '#4f6175', { fill2: '#3a4a5c', stroke: '#26303c', lw: 1, name: 'Suit locker' }),
    R(14, 42, 36, 82, '#2b3644', { name: 'Locker interior' }),
    // tether hook (the coil itself is the tether object's art)
    R(62, 70, 4, 16, '#8a7a50'),
    // control panel
    R(160, 80, 26, 24, '#1b2430', { stroke: '#55657a', lw: 1, name: 'Cycle panel' }),
    R(164, 84, 18, 8, '#06262c', { texture: 'scanlines', texColor: '#000000', texAlpha: 0.3 }),
    E(166, 96, 4, 4, '#3ddc84'), E(174, 96, 4, 4, '#ffb703'),
    // outer hatch: a round door with a wheel
    R(252, 32, 66, 92, '#2b3644', { name: 'Outer hatch frame' }),
    E(256, 40, 58, 74, '#3d4a5a', { stroke: '#f2b705', lw: 3, name: 'Outer hatch' }),
    E(272, 66, 26, 26, null, { stroke: '#c3cbd5', lw: 2, name: 'Wheel' }),
    L([[285, 66], [285, 92]], '#c3cbd5', 2), L([[272, 79], [298, 79]], '#c3cbd5', 2),
    T(285, 116, 'OUTER', 4, '#f2b705', { align: 'center' }),
    HAZ(252, 124, 66, 4),
    SHADOW(14, 124, 40, 6, 0.4),
  ],
  lighting: { ambient: '#7f8fa8', strength: 0.2, vignette: 0.26 },
  objects: [
    obj('viewport', 'Viewport', 96, 22, 128, 52, {
      layer: 'back', aliases: ['window', 'viewport', 'view', 'hull', 'stars'], approach: false,
      description: 'The viewport. Stars, the planet, and a faint cloud of ice drifting out of Sector Four.',
      interactions: [I('look', [say('Through the viewport: the hull, the planet, and a faint cloud of ice drifting out of Sector Four. Nothing in there is breathing.')])],
    }),
    obj('suitLocker', 'Suit Locker', 12, 40, 40, 86, {
      layer: 'back', aliases: ['locker', 'suit locker', 'suit', 'eva'],
      description: 'A locker with an EVA suit inside. Pressure seals: green.',
      art: [
        R(10, 12, 18, 60, '#e9e4d0', { fill2: '#b8b29e', stroke: '#6b6353', lw: 1, name: 'Suit' }),
        R(7, 8, 24, 10, '#c3cbd5'), E(8, 6, 22, 8, '#e9e4d0'), R(14, 50, 6, 4, '#2ec4b6'),
      ],
      interactions: [
        I('take', [
          give('suit'), hide('suitLocker'), show('suitLockerEmpty'), score(10, 'suit'),
          say("You step into the suit and seal the collar. The HUD flickers green: pressure, oxygen, and a very cold feeling in your stomach."),
        ]),
        I('use', [say('You are not going to hug a suit. Take it.')]),
      ],
    }),
    obj('suitLockerEmpty', 'Empty Locker', 12, 40, 40, 86, {
      layer: 'back', hidden: true, aliases: ['locker', 'suit locker'],
      description: 'The suit locker. Empty now, because you are the one wearing the suit.',
    }),
    obj('tether', 'Safety Tether', 56, 66, 20, 30, {
      layer: 'back', aliases: ['tether', 'line', 'rope', 'clip', 'coil'],
      description: 'A coil of orange safety line on a hook.',
      art: [R(2, 20, 12, 8, '#ff8c00', { name: 'Tether coil' })],
      interactions: [
        I('take', [give('tether'), hide('tether'), score(5, 'tether'), say('You clip the tether to your belt and check the clip twice. It still has never failed.')]),
      ],
    }),
    obj('panel', 'Cycle Panel', 160, 80, 26, 24, {
      layer: 'back', aliases: ['panel', 'control', 'cycle', 'button', 'screen'],
      description: 'The cycle panel. OUTER HATCH: VACUUM BEYOND. SUIT AND TETHER REQUIRED.',
      interactions: [
        I('use', [say('You press CYCLE. The hatch hisses and reminds you, in a calm little voice, that you need a suit and a tether first.')]),
      ],
    }),
  ],
  exits: [
    exit('toCorridor', 'Corridor', 0, 66, 34, 56, 'corridor', { x: 285, y: 132, facing: 'up' }, {
      walkTo: { x: 28, y: 132 }, arrow: 'left', description: 'Back to the spine corridor.',
    }),
    exit('toHull', 'Outer Hatch', 252, 36, 62, 86, 'hull', { x: 80, y: 172, facing: 'right' }, {
      walkTo: { x: 232, y: 132 }, arrow: 'right',
      description: 'The outer hatch. Beyond it: vacuum.',
      if: [has('suit')],
      blocked: [
        iff([has('tether', false)], [
          say('You open the hatch and the air leaves like a sigh.'),
          die('Vacuum', 'You open the outer hatch in a suit you have not even sealed, into a spoke with no air left in it. Suit first, always. Then the tether.'),
        ], [say('You need a suit before you open that hatch. Out there, the air is somewhere else.')]),
      ],
    }),
  ],
  onFirstEnter: [],
  onEnter: [],
  walkArea: { polygon: [[2, 128], [318, 128], [318, 196], [2, 196]], blockers: [] },
  scale: { farY: 126, far: 0.78, nearY: 196, near: 1.0 },
  spawn: { x: 40, y: 170, facing: 'right' },
};

// ============================================================ HULL (outside)
const hull = {
  name: 'Outside the Hull',
  description: 'Outside the ring. The gas giant fills the sky, and the hull runs away in both directions. A hole the size of a bin lid is venting frost.',
  bgColor: '#03050b',
  background: [
    named('Sky', R(0, 0, 320, 200, '#03050b', { fill2: '#0a1330', name: 'Space' })),
    stars(0, 0, 320, 120, 60),
    ...[[30, 20], [96, 44], [182, 12], [260, 58]].map(([x, y]) => E(x, y, 2, 2, '#ffffff', { blink: 1400 + x * 7 })),
    // the gas giant, big and close
    E(150, -90, 260, 170, '#c9955a', { fill2: '#7a4b2a', texture: 'stripes', texColor: '#5a3a20', texAlpha: 0.22, name: 'Gas giant' }),
    E(170, -50, 240, 20, '#e8c48f', { alpha: 0.3 }),
    E(160, -10, 250, 14, '#8c5a33', { alpha: 0.35 }),
    GLOW(230, -20, 120, 70, '#ffd6a0', 0.3, { name: 'Planet rim light' }),
    BEAM([[260, 0], [320, 0], [320, 60], [250, 110]], '#ffd6a0', 0.12, { name: 'Sunlight' }),
    // station ribs
    ...[70, 130, 190, 250].map((x) => R(x, 96, 6, 20, '#2b3644', { name: 'Rib' })),
    // hull plating
    P([[0, 130], [320, 112], [320, 200], [0, 200]], '#4b5866', { fill2: '#2a3440', texture: 'metal', texAlpha: 0.25, stroke: '#1a2028', lw: 1, name: 'Hull' }),
    L([[0, 150], [320, 136]], '#26303c', 1), L([[60, 130], [80, 200]], '#26303c', 1), L([[180, 120], [196, 200]], '#26303c', 1),
    ...[[14, 140], [36, 150], [120, 148], [160, 140], [300, 128], [280, 150]].map(([x, y]) => E(x, y, 3, 3, '#8fa3b8')),
    // station wall at the left, with the airlock hatch
    R(0, 60, 52, 140, '#34404f', { fill2: '#26303c', texture: 'panel', texAlpha: 0.2, name: 'Station wall' }),
    E(12, 92, 30, 30, '#3d4a5a', { stroke: '#f2b705', lw: 2, name: 'Airlock hatch' }),
    SHADOW(60, 170, 200, 10, 0.5),
    // the breach
    P([[200, 118], [226, 110], [244, 120], [236, 136], [254, 148], [226, 152], [208, 144], [198, 130]], '#050608', { name: 'Breach' }),
    L([[200, 118], [226, 110], [244, 120]], '#8fa3b8', 1, { alpha: 0.5 }),
  ],
  lighting: { ambient: '#1a2a55', strength: 0.4, vignette: 0.42 },
  objects: [
    obj('breach', 'Hull Breach', 196, 108, 60, 46, {
      layer: 'back', aliases: ['hole', 'breach', 'breach hole', 'crack', 'gap', 'damage', 'hull'], approach: true,
      walkTo: { x: 222, y: 170, facing: 'up' },
      description: 'A hole in the hull the size of a bin lid. Frost is spraying out of the edges and catching the light like glitter.',
      art: [
        FX('mist', 200, 104, 60, 44, '#e6f2ff', 16, { speed: 1.4, name: 'Venting frost' }),
        FX('sparks', 210, 116, 36, 22, '#bfe2ff', 6, { speed: 0.5, name: 'Ice glints' }),
        GLOW(192, 100, 70, 54, '#bfe2ff', 0.2, { name: 'Vent glow' }),
      ],
      interactions: [
        I('look', [say('A hole the size of a bin lid. Air is leaving through it in a glittering plume. Your suit is the only thing between you and that plume.')]),
        I('take', [say('The hull is not something you take.')]),
        I('use', [say("Your hands won't fix this. A plate might.")]),
        I('use', [
          iff([v('patchSealed')], [
            setVar('sealed'),
            setVar('sectorStatus', 'HOLDING'),
            drop('patch'),
            hide('breach'),
            show('sealedPatch'),
            score(20, 'sealBreach'),
            sound('success'),
            say('The plate seats against the hull and the sealant blooms, locking into place. The hiss drops away to nothing. Silence, the good kind.'),
            dialogue('irisRadio'),
          ], [say('The plate is loose. The sealant still has to go on the back of it.')]),
        ], { item: 'patch' }),
      ],
    }),
    obj('sealedPatch', 'Sealed Patch', 196, 108, 60, 46, {
      layer: 'back', hidden: true, aliases: ['patch', 'plate', 'hull', 'sealed'],
      description: 'The patch plate, sealed in place. It looks like it was always meant to be there.',
      art: [
        R(198, 116, 56, 30, '#7a8694', { fill2: '#55606c', stroke: '#2a3038', lw: 1, name: 'Plate' }),
        ...[[202, 120], [250, 120], [202, 140], [250, 140]].map(([x, y]) => E(x, y, 4, 4, '#2a3038')),
        R(218, 126, 24, 8, '#ff8c00', { alpha: 0.6, name: 'Sealant seam' }),
      ],
    }),
    obj('handrail', 'Safety Rail', 28, 170, 100, 8, {
      layer: 'front', aliases: ['rail', 'handrail', 'handhold', 'railing'],
      description: 'A safety rail, bolted to the hull. You are not clipped to it. Yet.',
      art: [R(0, 0, 100, 4, '#c3cbd5'), R(4, 4, 2, 4, '#8fa3b8'), R(94, 4, 2, 4, '#8fa3b8')],
      interactions: [I('take', [say('Bolted down, and you would rather keep your hands for the spanner.')])],
    }),
  ],
  exits: [
    exit('toAirlock', 'Airlock', 0, 60, 52, 140, 'airlock', { x: 230, y: 132, facing: 'left' }, {
      walkTo: { x: 60, y: 168 }, arrow: 'left', description: 'The station wall, with the airlock hatch behind it.',
    }),
  ],
  // no tether, no second chances
  onFirstEnter: [],
  onEnter: [
    iff([has('tether', false)], [
      die('Adrift', 'The frost underfoot is slicker than it looks. Your boots slide, the rail is out of reach, and the ring turns away beneath you. Nobody clipped you on. Clip the tether to the rail before you go outside.'),
    ]),
  ],
  walkArea: { polygon: [[56, 150], [318, 150], [318, 196], [56, 196]], blockers: [] },
  scale: { farY: 150, far: 0.82, nearY: 196, near: 1.0 },
  spawn: { x: 90, y: 178, facing: 'right' },
};

// ------------------------------------------------------------ characters
const characters = {
  player: {
    name: 'Ren', color: '#9fd8ff',
    appearance: { skin: '#c68642', hair: '#2b1d14', hairStyle: 'curly', shirt: '#e76f51', pants: '#264653', shoes: '#222222', outfit: 'shirt', extras: ['lanyard'] },
  },
  iris: {
    name: 'Iris Kade', color: '#f4a6c6',
    appearance: { skin: '#f1c27d', hair: '#5a2d82', hairStyle: 'long', shirt: '#1d3557', pants: '#14213d', shoes: '#111111', outfit: 'uniform', extras: ['headset'] },
  },
  hollis: {
    name: 'Hollis Brandt', color: '#b5c7d6',
    appearance: { skin: '#8d5524', hair: '#8a8a8a', hairStyle: 'bald', shirt: '#4a3b2a', pants: '#2b2b2b', shoes: '#0b0b0b', outfit: 'jacket', jacket: '#4a3b2a', extras: ['cap', 'beard'] },
  },
};

// ------------------------------------------------------------ game
const game = {
  format: FORMAT,
  id: 'vesper-ring',
  meta: {
    title: 'Breach at Vesper Ring',
    subtitle: 'A Space Station Adventure',
    author: 'Scenewright Samples',
    description: 'Vesper Ring turns slowly around a gas giant, with eleven hundred people asleep in its spokes. A micrometeoroid has opened Sector Four to vacuum. You are the night maintenance tech on duty, and Iris Kade in Flight Control is counting on you. Get the power back, seal the hole from outside, and bring the air back before it is too late.',
    maxScore: 0,
    ranks: [
      { min: 0, title: 'Passenger' },
      { min: 30, title: 'Maintenance Tech' },
      { min: 55, title: 'Hull Technician' },
      { min: 80, title: 'Hero of the Ring' },
    ],
  },
  settings: {
    startScene: 'quarters',
    player: 'player',
    walkSpeed: 64,
    onStart: [
      sound('alarm'),
      say('ALERT. SECTOR FOUR HULL BREACH. SPOKE PRESSURE: FALLING.'),
      say("Ren, you're on the rota. Get up. Flight Control wants you, now."),
    ],
    hud: [{ label: 'Sector 4', var: 'sectorStatus' }],
  },
  defaults: {
    look: "It's {name}. Nothing special, which is a relief.",
    lookScene: 'You look around. Everything is bolted down.',
    take: "You can't take that. It's either bolted down or it's live.",
    use: 'Nothing happens.',
    useItem: "That doesn't work, and nothing in the manual suggests it should.",
    talk: '{name} has nothing to say. Not right now.',
    blocked: "You can't go that way right now.",
  },
  variables,
  characters,
  items,
  dialogues,
  scenes: { quarters, corridor, command, engineering, airlock, hull },
};

// ------------------------------------------------------------ output
const json = JSON.stringify(game, null, 2) + '\n';
if (process.argv.includes('--stdout')) {
  process.stdout.write(json);
} else {
  const file = path.join(ROOT, 'games', 'vesper-ring', 'game.json');
  if (fs.existsSync(file) && !process.argv.includes('--force')) {
    console.log(`${path.relative(ROOT, file)} already exists; use --force to overwrite it (this discards Designer edits).`);
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, json);
    console.log(`Wrote ${path.relative(ROOT, file)} (${(json.length / 1024).toFixed(1)} KB)`);
  }
}
