// Scenewright game-document schema.
//
// This module is the single source of truth for what a game can contain. The
// Designer builds its forms from ACTIONS / CONDITIONS / SHAPES, the validator
// checks references with the same field types, and the runtime interprets the
// same type names. It is isomorphic: imported by the browser and by Node.

export const FORMAT = 'scenewright/1';

export const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const LOCAL_ID_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;

/** Verbs the player can choose. `walk` is built in; the others drive interactions. */
export const UI_VERBS = [
  { id: 'walk', label: 'Walk', icon: '🚶', key: '1', prep: 'to' },
  { id: 'look', label: 'Look', icon: '👁️', key: '2', prep: 'at' },
  { id: 'use', label: 'Use', icon: '⚙️', key: '3', prep: '' },
  { id: 'take', label: 'Take', icon: '✋', key: '4', prep: '' },
  { id: 'talk', label: 'Talk', icon: '💬', key: '5', prep: 'to' },
];
export const INTERACTION_VERBS = ['look', 'use', 'take', 'talk'];

export const FACINGS = ['down', 'up', 'left', 'right'];
export const OPS = ['==', '!=', '>', '>=', '<', '<='];
export const SOUNDS = ['beep', 'pickup', 'score', 'door', 'error', 'success', 'alarm', 'death', 'typing'];
export const LAYERS = ['back', 'sort', 'front'];
export const OBJECT_KINDS = ['prop', 'actor', 'hotspot'];
export const HAIR_STYLES = ['short', 'long', 'bun', 'spiky', 'curly', 'ponytail', 'bald'];
export const OUTFITS = ['sweater', 'tee', 'shirt', 'hoodie', 'jacket', 'uniform'];
export const EXTRAS = ['glasses', 'cap', 'headset', 'beard', 'tie', 'lanyard'];
export const VAR_TYPES = ['bool', 'number', 'text'];
export const FONTS = ['pixel', 'mono', 'sans', 'serif'];
export const ARROWS = ['', 'left', 'right', 'up', 'down'];
/** Surface textures, overlaid on a shape's fill (see shared/render.js). '' = none. */
export const TEXTURES = ['', 'noise', 'wood', 'carpet', 'brick', 'tiles', 'metal', 'panel', 'stripes', 'dither', 'scanlines'];
export const GRADIENTS = ['vertical', 'horizontal', 'radial'];
/** How light shapes combine with what is under them. */
export const BLENDS = ['screen', 'add', 'multiply'];
export const PARTICLE_KINDS = ['dust', 'steam', 'bubbles', 'twinkle', 'sparks', 'mist', 'rain', 'snow'];

export const DEFAULT_RESPONSES = {
  look: "It's just {name}. Nothing special.",
  lookScene: 'You look around.',
  take: "You can't take that.",
  use: 'Nothing happens.',
  useItem: "That doesn't seem to work.",
  talk: "{name} doesn't have much to say.",
  blocked: "You can't go that way right now.",
};

export const DEFAULT_RANKS = [
  { min: 0, title: 'Novice' },
  { min: 25, title: 'Apprentice' },
  { min: 50, title: 'Adventurer' },
  { min: 75, title: 'Hero' },
  { min: 100, title: 'Legend' },
];

/**
 * Field types understood by the Designer's form builder and the validator:
 *   text textarea number bool value color
 *   scene item itemOrAny character speaker object dialogue node var sound facing op asset
 *   actions conditions points select
 * `object` fields resolve against `sceneField` (or the current scene);
 * `node` fields resolve against `dialogueField`.
 */
export const ACTIONS = {
  say: {
    label: 'Say', group: 'Text',
    fields: [
      { key: 'speaker', type: 'speaker', label: 'Speaker', default: '' },
      { key: 'text', type: 'textarea', label: 'Text', default: '' },
    ],
    summary: (a, g) => `${a.speaker ? (g?.characters?.[a.speaker]?.name || a.speaker) + ': ' : ''}“${trim(a.text, 60)}”`,
  },
  setVar: {
    label: 'Set variable', group: 'State',
    fields: [
      { key: 'key', type: 'var', label: 'Variable', default: '' },
      { key: 'value', type: 'value', label: 'Value', default: true },
    ],
    summary: (a) => `${a.key} = ${JSON.stringify(a.value)}`,
  },
  addVar: {
    label: 'Add to variable', group: 'State',
    fields: [
      { key: 'key', type: 'var', label: 'Variable', default: '' },
      { key: 'amount', type: 'number', label: 'Amount', default: 1 },
    ],
    summary: (a) => `${a.key} += ${a.amount}`,
  },
  giveItem: {
    label: 'Give item', group: 'Inventory',
    fields: [{ key: 'item', type: 'item', label: 'Item', default: '' }],
    summary: (a, g) => `+ ${g?.items?.[a.item]?.name || a.item}`,
  },
  removeItem: {
    label: 'Remove item', group: 'Inventory',
    fields: [{ key: 'item', type: 'item', label: 'Item', default: '' }],
    summary: (a, g) => `− ${g?.items?.[a.item]?.name || a.item}`,
  },
  hide: {
    label: 'Hide object', group: 'World',
    fields: [
      { key: 'scene', type: 'scene', label: 'Scene (blank = current)', optional: true, default: '' },
      { key: 'object', type: 'object', sceneField: 'scene', label: 'Object', default: '' },
    ],
    summary: (a) => `hide ${a.scene ? a.scene + '/' : ''}${a.object}`,
  },
  show: {
    label: 'Show object', group: 'World',
    fields: [
      { key: 'scene', type: 'scene', label: 'Scene (blank = current)', optional: true, default: '' },
      { key: 'object', type: 'object', sceneField: 'scene', label: 'Object', default: '' },
    ],
    summary: (a) => `show ${a.scene ? a.scene + '/' : ''}${a.object}`,
  },
  moveObject: {
    label: 'Move object', group: 'World',
    fields: [
      { key: 'scene', type: 'scene', label: 'Scene (blank = current)', optional: true, default: '' },
      { key: 'object', type: 'object', sceneField: 'scene', label: 'Object', default: '' },
      { key: 'x', type: 'number', label: 'X', default: 160 },
      { key: 'y', type: 'number', label: 'Y', default: 150 },
    ],
    summary: (a) => `${a.object} → (${a.x}, ${a.y})`,
  },
  actorWalk: {
    label: 'Actor walks', group: 'Movement',
    fields: [
      { key: 'object', type: 'object', label: 'Actor (current scene)', default: '' },
      { key: 'x', type: 'number', label: 'X', default: 160 },
      { key: 'y', type: 'number', label: 'Y', default: 170 },
    ],
    summary: (a) => `${a.object} walks to (${a.x}, ${a.y})`,
  },
  walkTo: {
    label: 'Player walks', group: 'Movement',
    fields: [
      { key: 'x', type: 'number', label: 'X', default: 160 },
      { key: 'y', type: 'number', label: 'Y', default: 170 },
      { key: 'facing', type: 'facing', label: 'Then face', optional: true, default: '' },
    ],
    summary: (a) => `player walks to (${a.x}, ${a.y})`,
  },
  face: {
    label: 'Player faces', group: 'Movement',
    fields: [{ key: 'facing', type: 'facing', label: 'Facing', default: 'down' }],
    summary: (a) => `face ${a.facing}`,
  },
  score: {
    label: 'Award points', group: 'State',
    fields: [
      { key: 'points', type: 'number', label: 'Points', default: 1 },
      { key: 'key', type: 'text', label: 'Key (awarded once)', default: '', auto: 'uid' },
    ],
    summary: (a) => `+${a.points} points (${a.key})`,
  },
  goto: {
    label: 'Go to scene', group: 'World',
    fields: [
      { key: 'scene', type: 'scene', label: 'Scene', default: '' },
      { key: 'x', type: 'number', label: 'X (blank = scene spawn)', optional: true, default: null },
      { key: 'y', type: 'number', label: 'Y', optional: true, default: null },
      { key: 'facing', type: 'facing', label: 'Facing', optional: true, default: '' },
    ],
    summary: (a, g) => `→ ${g?.scenes?.[a.scene]?.name || a.scene}`,
  },
  dialogue: {
    label: 'Start dialogue', group: 'Text',
    fields: [
      { key: 'dialogue', type: 'dialogue', label: 'Dialogue', default: '' },
      { key: 'node', type: 'node', dialogueField: 'dialogue', label: 'Start node (blank = default)', optional: true, default: '' },
    ],
    summary: (a, g) => `💬 ${g?.dialogues?.[a.dialogue]?.name || a.dialogue}${a.node ? ' @' + a.node : ''}`,
  },
  wait: {
    label: 'Wait', group: 'Flow',
    fields: [{ key: 'ms', type: 'number', label: 'Milliseconds', default: 500 }],
    summary: (a) => `wait ${a.ms}ms`,
  },
  sound: {
    label: 'Play sound', group: 'Flow',
    fields: [{ key: 'sound', type: 'sound', label: 'Sound', default: 'beep' }],
    summary: (a) => `♪ ${a.sound}`,
  },
  if: {
    label: 'If / else', group: 'Flow',
    fields: [
      { key: 'if', type: 'conditions', label: 'If all of', default: [] },
      { key: 'then', type: 'actions', label: 'Then', default: [] },
      { key: 'else', type: 'actions', label: 'Else', default: [] },
    ],
    summary: (a) => `if (${(a.if || []).length} cond) then ${(a.then || []).length} else ${(a.else || []).length}`,
  },
  gameOver: {
    label: 'Game over (death)', group: 'Flow',
    fields: [
      { key: 'title', type: 'text', label: 'Title', default: 'You have died' },
      { key: 'text', type: 'textarea', label: 'Text', default: '' },
    ],
    summary: (a) => `☠ ${a.title}`,
  },
  win: {
    label: 'Win game', group: 'Flow',
    fields: [
      { key: 'title', type: 'text', label: 'Title', default: 'Congratulations!' },
      { key: 'text', type: 'textarea', label: 'Text', default: '' },
    ],
    summary: (a) => `🏆 ${a.title}`,
  },
};

export const CONDITIONS = {
  var: {
    label: 'Variable',
    fields: [
      { key: 'key', type: 'var', label: 'Variable', default: '' },
      { key: 'op', type: 'op', label: 'Op', default: '==' },
      { key: 'value', type: 'value', label: 'Value', default: true },
    ],
    summary: (c) => `${c.key} ${c.op || '=='} ${JSON.stringify(c.value)}`,
  },
  has: {
    label: 'Has item',
    fields: [
      { key: 'item', type: 'item', label: 'Item', default: '' },
      { key: 'value', type: 'bool', label: 'Has it', default: true },
    ],
    summary: (c, g) => `${c.value === false ? "doesn't have" : 'has'} ${g?.items?.[c.item]?.name || c.item}`,
  },
  visited: {
    label: 'Visited scene',
    fields: [
      { key: 'scene', type: 'scene', label: 'Scene', default: '' },
      { key: 'value', type: 'bool', label: 'Visited', default: true },
    ],
    summary: (c) => `${c.value === false ? 'not visited' : 'visited'} ${c.scene}`,
  },
  hidden: {
    label: 'Object hidden',
    fields: [
      { key: 'scene', type: 'scene', label: 'Scene (blank = current)', optional: true, default: '' },
      { key: 'object', type: 'object', sceneField: 'scene', label: 'Object', default: '' },
      { key: 'value', type: 'bool', label: 'Is hidden', default: true },
    ],
    summary: (c) => `${c.object} is ${c.value === false ? 'visible' : 'hidden'}`,
  },
  scene: {
    label: 'In scene',
    fields: [
      { key: 'scene', type: 'scene', label: 'Scene', default: '' },
      { key: 'value', type: 'bool', label: 'Is current', default: true },
    ],
    summary: (c) => `${c.value === false ? 'not in' : 'in'} ${c.scene}`,
  },
  any: {
    label: 'Any of (OR)',
    fields: [{ key: 'conditions', type: 'conditions', label: 'Any of', default: [] }],
    summary: (c) => `any of ${(c.conditions || []).length}`,
  },
};

const C = { type: 'color' };
const BOX = [{ key: 'x', type: 'number' }, { key: 'y', type: 'number' }, { key: 'w', type: 'number' }, { key: 'h', type: 'number' }];
const FILL = [
  { key: 'fill', ...C, label: 'Fill' },
  { key: 'fill2', ...C, label: 'Gradient to', optional: true },
  { key: 'grad', type: 'select', options: GRADIENTS, label: 'Gradient direction', optional: true },
  { key: 'texture', type: 'select', options: TEXTURES, label: 'Texture', optional: true },
  { key: 'texColor', ...C, label: 'Texture colour (default: darker fill)', optional: true },
  { key: 'texAlpha', type: 'number', label: 'Texture strength (0–1)', step: 0.05, optional: true },
  { key: 'stroke', ...C, label: 'Stroke', optional: true },
  { key: 'lw', type: 'number', label: 'Line width' },
];
const LIGHT = [
  { key: 'color', ...C, label: 'Colour' },
  { key: 'intensity', type: 'number', label: 'Intensity (0–1)', step: 0.05 },
  { key: 'blend', type: 'select', options: BLENDS, label: 'Blend (multiply darkens)' },
];
export const SHAPES = {
  rect: { label: 'Rectangle', box: true, fields: [...BOX, ...FILL] },
  ellipse: { label: 'Ellipse', box: true, fields: [...BOX, ...FILL] },
  poly: { label: 'Polygon', points: true, fields: [{ key: 'points', type: 'points', label: 'Points' }, ...FILL] },
  line: {
    label: 'Line', points: true,
    fields: [
      { key: 'points', type: 'points', label: 'Points' },
      { key: 'stroke', ...C, label: 'Stroke' }, { key: 'lw', type: 'number', label: 'Line width' },
    ],
  },
  text: {
    label: 'Text',
    fields: [
      { key: 'x', type: 'number' }, { key: 'y', type: 'number' },
      { key: 'text', type: 'text', label: 'Text' }, { key: 'size', type: 'number', label: 'Size' },
      { key: 'fill', ...C, label: 'Colour' },
      { key: 'align', type: 'select', options: ['left', 'center', 'right'], label: 'Align' },
      { key: 'font', type: 'select', options: FONTS, label: 'Font' },
    ],
  },
  grid: {
    label: 'Grid / floor', box: true,
    fields: [
      ...BOX,
      { key: 'cols', type: 'number', label: 'Columns' }, { key: 'rows', type: 'number', label: 'Rows' },
      { key: 'vanish', type: 'number', label: 'Perspective (0–0.9)', step: 0.05 },
      { key: 'stroke', ...C, label: 'Lines' }, { key: 'lw', type: 'number', label: 'Line width' },
    ],
  },
  image: { label: 'Image', box: true, fields: [...BOX, { key: 'src', type: 'asset', label: 'Asset' }] },
  light: {
    label: 'Light (glow)', box: true, light: true,
    fields: [
      ...BOX, ...LIGHT,
      { key: 'flicker', type: 'number', label: 'Flicker (0–1)', step: 0.05, optional: true },
      { key: 'pulse', type: 'number', label: 'Pulse period ms (0 = steady)', optional: true },
    ],
  },
  beam: {
    label: 'Light beam', points: true, light: true,
    fields: [
      { key: 'points', type: 'points', label: 'Points' }, ...LIGHT,
      { key: 'fade', type: 'select', options: ['down', 'up', 'left', 'right'], label: 'Fades towards' },
    ],
  },
  shadow: {
    label: 'Soft shadow', box: true,
    fields: [...BOX, { key: 'color', ...C, label: 'Colour' }, { key: 'intensity', type: 'number', label: 'Darkness (0–1)', step: 0.05 }],
  },
  particles: {
    label: 'Particles', box: true,
    fields: [
      ...BOX,
      { key: 'kind', type: 'select', options: PARTICLE_KINDS, label: 'Kind' },
      { key: 'count', type: 'number', label: 'Count' },
      { key: 'color', ...C, label: 'Colour' },
      { key: 'speed', type: 'number', label: 'Speed', step: 0.1 },
      { key: 'size', type: 'number', label: 'Size (px)' },
    ],
  },
};
export const SHAPE_COMMON_FIELDS = [
  { key: 'name', type: 'text', label: 'Layer name', optional: true },
  { key: 'alpha', type: 'number', label: 'Opacity (0–1)', step: 0.05, optional: true },
  { key: 'blink', type: 'number', label: 'Blink period ms (0 = off)', optional: true },
  { key: 'phase', type: 'number', label: 'Blink phase (0–1)', step: 0.05, optional: true },
];

// ---------------------------------------------------------------- factories

let uidCounter = 0;
export function uid(prefix = 'k') {
  uidCounter = (uidCounter + 1) % 1296;
  return `${prefix}${Date.now().toString(36).slice(-5)}${uidCounter.toString(36).padStart(2, '0')}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
}

function cloneDefault(v) {
  return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
}

export function defaultAction(type) {
  const spec = ACTIONS[type];
  const a = { type };
  for (const f of spec.fields) {
    if (f.auto === 'uid') a[f.key] = uid('s');
    else if (f.default !== undefined && f.default !== null && f.default !== '') a[f.key] = cloneDefault(f.default);
    else if (f.type === 'actions' || f.type === 'conditions') a[f.key] = [];
  }
  if (type === 'say') a.text = '';
  return a;
}

export function defaultCondition(type) {
  const spec = CONDITIONS[type];
  const c = { type };
  for (const f of spec.fields) {
    if (f.default !== undefined && f.default !== null && f.default !== '') c[f.key] = cloneDefault(f.default);
  }
  return c;
}

export function defaultShape(type, x = 10, y = 10, w = 40, h = 30) {
  switch (type) {
    case 'rect': return { type, x, y, w, h, fill: '#8a8f99' };
    case 'ellipse': return { type, x, y, w, h, fill: '#c0a060' };
    case 'poly': return { type, points: [[x, y + h], [x + w / 2, y], [x + w, y + h]], fill: '#6a8f5a' };
    case 'line': return { type, points: [[x, y], [x + w, y + h]], stroke: '#ffffff', lw: 1 };
    case 'text': return { type, x, y, text: 'TEXT', size: 5, fill: '#ffffff', align: 'left', font: 'pixel' };
    case 'grid': return { type, x, y, w, h, cols: 8, rows: 4, vanish: 0.3, stroke: '#00000055', lw: 1 };
    case 'image': return { type, x, y, w, h, src: '' };
    case 'light': return { type, x, y, w, h, color: '#ffe7b0', intensity: 0.6, blend: 'screen' };
    case 'beam': return { type, points: [[x, y], [x + w, y], [x + w * 1.5, y + h], [x - w * 0.5, y + h]], color: '#fff1c8', intensity: 0.3, blend: 'screen', fade: 'down' };
    case 'shadow': return { type, x, y, w, h, color: '#000000', intensity: 0.45 };
    case 'particles': return { type, x, y, w, h, kind: 'dust', count: 24, color: '#fff4d6', speed: 1, size: 1 };
    default: throw new Error(`unknown shape ${type}`);
  }
}

export function defaultAppearance() {
  return {
    skin: '#e0ac69', hair: '#3b2a1a', hairStyle: 'short',
    shirt: '#3a7bd5', pants: '#2b2b3a', shoes: '#151515', outfit: 'sweater', jacket: '#3d4452', extras: [],
  };
}

export function defaultObject(kind, id, x, y, w = 24, h = 24) {
  const base = {
    id, name: titleCase(id), kind, x: Math.round(x), y: Math.round(y),
    layer: 'sort', description: '', interactions: [],
  };
  if (kind === 'actor') return { ...base, character: '', dir: 'down', w: 0, h: 0 };
  if (kind === 'hotspot') return { ...base, w: Math.round(w), h: Math.round(h), layer: 'back', art: [] };
  return {
    ...base, w: Math.round(w), h: Math.round(h),
    art: [{ type: 'rect', x: 0, y: 0, w: Math.round(w), h: Math.round(h), fill: '#a0a4ad', stroke: '#30343c', lw: 1 }],
  };
}

export function defaultScene(name = 'New Scene') {
  return {
    name,
    description: 'An empty room.',
    bgColor: '#101018',
    background: [
      { type: 'rect', name: 'Wall', x: 0, y: 0, w: 320, h: 120, fill: '#5d6b7a', fill2: '#46525f' },
      { type: 'rect', name: 'Floor', x: 0, y: 120, w: 320, h: 80, fill: '#6e5f4f', fill2: '#8a7762' },
      { type: 'grid', name: 'Floor tiles', x: 0, y: 120, w: 320, h: 80, cols: 10, rows: 5, vanish: 0.35, stroke: '#00000033', lw: 1 },
      { type: 'line', name: 'Skirting', points: [[0, 120], [320, 120]], stroke: '#2a2f36', lw: 2 },
    ],
    walkArea: { polygon: [[4, 126], [316, 126], [318, 198], [2, 198]], blockers: [] },
    scale: { farY: 126, far: 0.75, nearY: 196, near: 1 },
    spawn: { x: 160, y: 175, facing: 'down' },
    onFirstEnter: [],
    onEnter: [],
    objects: [],
    exits: [],
  };
}

export function createBlankGame({ id, title }) {
  const scene = defaultScene('Start Room');
  scene.objects.push({
    id: 'sign', name: 'Sign', kind: 'prop', x: 140, y: 40, w: 40, h: 26, layer: 'back',
    description: 'A sign on the wall.',
    art: [
      { type: 'rect', x: 0, y: 0, w: 40, h: 26, fill: '#f2e6c9', stroke: '#5a4630', lw: 2 },
      { type: 'text', x: 20, y: 6, text: 'HELLO', size: 6, fill: '#5a4630', align: 'center', font: 'pixel' },
      { type: 'text', x: 20, y: 15, text: 'WORLD', size: 6, fill: '#5a4630', align: 'center', font: 'pixel' },
    ],
    interactions: [
      { verb: 'look', actions: [{ type: 'say', text: 'The sign says: "Welcome to your new adventure!"' }] },
      { verb: 'take', actions: [{ type: 'say', text: "It's screwed to the wall." }] },
    ],
  });
  return {
    format: FORMAT,
    id,
    meta: {
      title: title || 'Untitled Adventure', subtitle: '', author: '', description: '',
      maxScore: 0, ranks: cloneDefault(DEFAULT_RANKS),
    },
    settings: { startScene: 'start', player: 'player', walkSpeed: 64, onStart: [], hud: [] },
    defaults: { ...DEFAULT_RESPONSES },
    variables: {},
    characters: { player: { name: 'Hero', color: '#9fd8ff', appearance: defaultAppearance() } },
    items: {},
    dialogues: {},
    scenes: { start: scene },
  };
}

// ---------------------------------------------------------------- helpers

export function trim(s, n) {
  s = String(s ?? '').replace(/\s+/g, ' ');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function titleCase(id) {
  return String(id).replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export function slugify(s, fallback = 'item') {
  const out = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return out || fallback;
}

/** Return `base`, or `base-2`, `base-3`… so that `taken(id)` is false. */
export function uniqueId(base, taken) {
  if (!taken(base)) return base;
  for (let i = 2; i < 10000; i++) if (!taken(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now()}`;
}

/** Coerce a designer-typed string into bool / number / string. */
export function parseValue(text) {
  if (typeof text !== 'string') return text;
  const t = text.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t !== '' && !Number.isNaN(Number(t))) return Number(t);
  return text;
}
