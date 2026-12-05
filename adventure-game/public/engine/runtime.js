// The Scenewright player. Owns the canvas, input and DOM overlays, and acts
// as the "host" for GameCore, which holds the actual game rules.
//
// URL: /play/<gameId>[?debug=1][&scene=<id>][&autostart=1]

import { GameCore } from './core.js';
import { parseCommand } from './parser.js';
import { buildGrid, findPath, nearestWalkable } from './pathfind.js';
import { createAudio } from './audio.js';
import {
  renderScene, scaleAt, objectRect, objectBaseline, createImageCache, SCREEN_W, SCREEN_H,
} from '../shared/render.js';
import { UI_VERBS, DEFAULT_RANKS } from '../shared/schema.js';
import { rectContains } from '../shared/geometry.js';

const params = new URLSearchParams(location.search);
const gameId = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
const DEBUG = params.has('debug');
const START_SCENE = params.get('scene');
const AUTOSTART = params.has('autostart') || !!START_SCENE;

const $ = (s) => document.querySelector(s);
const canvas = $('#screen');
const ctx = canvas.getContext('2d');
const overlay = $('#overlay');
const hoverEl = $('#hover');
const parserInput = $('#parser');
const audio = createAudio();

let game = null;
let core = null;
let grid = null;
let getImage = () => null;
let debugOverlay = DEBUG;
let lastSnapshot = null;
let titleShown = false;

const ui = {
  verb: 'walk',
  item: null,
  overlay: null, // 'message' | 'choices' | 'modal' | 'title' | 'end'
  messageDone: null,
  messageShownAt: 0,
  speaker: '',
  mouse: { x: -1, y: -1, inside: false },
};

const anim = {
  player: { path: [], resolve: null, frame: 0, step: 0, t: 0 },
  actors: new Map(),
};

// ===================================================================== helpers

const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
};

const isImage = (icon) => /\.(png|jpe?g|gif|webp)$/i.test(icon || '');
function iconEl(icon) {
  if (isImage(icon)) return h('img', { src: `/games/${gameId}/assets/${encodeURIComponent(icon)}`, alt: '' });
  return document.createTextNode(icon || '📦');
}

function emojiCursor(emoji, fallback = 'pointer') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><text x="16" y="25" font-size="24" text-anchor="middle">${emoji}</text></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") 16 16, ${fallback}`;
}
const VERB_CURSORS = { walk: 'crosshair', look: emojiCursor('👁️'), use: emojiCursor('⚙️'), take: emojiCursor('✋'), talk: emojiCursor('💬') };
const ARROW_CURSORS = { left: emojiCursor('⬅️'), right: emojiCursor('➡️'), up: emojiCursor('⬆️'), down: emojiCursor('⬇️') };

const sceneId = () => core?.state?.scene || game?.settings?.startScene;
const scene = () => game?.scenes?.[sceneId()];
const playerChar = () => game.characters?.[game.settings?.player];

function faceToward(px, py, tx, ty) {
  const dx = tx - px, dy = ty - py;
  if (Math.abs(dx) > Math.abs(dy) * 0.8) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

function toLogical(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) * SCREEN_W) / r.width, y: ((e.clientY - r.top) * SCREEN_H) / r.height };
}

// ===================================================================== layout

function layout() {
  const debugW = DEBUG ? 300 : 0;
  const availW = window.innerWidth - 24 - debugW;
  const availH = window.innerHeight - 20 - 150; // room for status, hover, verbs, parser
  let s = Math.min(availW / SCREEN_W, availH / SCREEN_H);
  s = s >= 2 ? Math.floor(s * 2) / 2 : Math.max(1, s);
  document.body.style.setProperty('--px', String(s));
  document.body.style.setProperty('--stage-w', `${Math.round(SCREEN_W * s)}px`);
}
window.addEventListener('resize', layout);

// CRT display mode: scanlines, glass glare and a curved vignette, drawn by CSS over the stage
const CRT_KEY = 'scenewright.crt';
function crtOn() { return document.body.classList.contains('crt'); }
function setCrt(on) {
  document.body.classList.toggle('crt', on);
  try { localStorage.setItem(CRT_KEY, on ? '1' : '0'); } catch { /* storage may be blocked */ }
  return on;
}
try { if (localStorage.getItem(CRT_KEY) === '1') document.body.classList.add('crt'); } catch { /* ignore */ }
const crtLabel = () => (crtOn() ? '📺 CRT display: on  (F4)' : '🖥 CRT display: off  (F4)');

// ===================================================================== animation

function walkPlayer(x, y) {
  const p = core.state.player;
  if (anim.player.resolve) { anim.player.resolve(false); anim.player.resolve = null; }
  const target = grid ? nearestWalkable(grid, x, y) : { x, y };
  if (!target) return Promise.resolve(false);
  const path = grid ? findPath(grid, p, target) : [target];
  if (!path.length) return Promise.resolve(false);
  anim.player.path = path;
  return new Promise((resolve) => { anim.player.resolve = resolve; });
}

function stopPlayer() {
  anim.player.path = [];
  anim.player.frame = 0;
  if (anim.player.resolve) { anim.player.resolve(false); anim.player.resolve = null; }
}

function walkActor(objId, x, y) {
  const a = anim.actors.get(objId);
  const o = core.findObject(sceneId(), objId);
  if (!a || !o) return Promise.resolve();
  if (!a.path.length) Object.assign(a, core.objPos(sceneId(), o));
  a.path = [{ x, y }];
  return new Promise((resolve) => { a.resolve = resolve; });
}

function approachPoint(ref) {
  const sc = scene();
  const p = core.state.player;
  if (ref.kind === 'exit') {
    const e = (sc.exits || []).find((x) => x.id === ref.id);
    if (!e) return null;
    const pt = e.walkTo || { x: e.x + e.w / 2, y: e.y + e.h + 6 };
    const face = { left: 'left', right: 'right', down: 'down' }[e.arrow] || 'up';
    return { ...pt, facing: pt.facing || face };
  }
  if (ref.kind === 'object') {
    const o = core.findObject(sceneId(), ref.id);
    if (!o) return null;
    const pos = actorPos(o);
    const r = objectRect(sc, o, pos);
    if (o.walkTo) return { ...o.walkTo, facing: o.walkTo.facing || faceToward(o.walkTo.x, o.walkTo.y, r.x + r.w / 2, r.y + r.h / 2) };
    if (o.kind === 'actor') {
      const side = p.x < pos.x ? -1 : 1;
      return { x: pos.x + side * 16 * scaleAt(sc, pos.y), y: pos.y + 2, facing: side < 0 ? 'right' : 'left' };
    }
    return { x: r.x + r.w / 2, y: r.y + r.h + 6, facing: 'up' };
  }
  return null;
}

async function approach(ref) {
  const pt = approachPoint(ref);
  if (!pt) return;
  await walkPlayer(pt.x, pt.y);
  if (pt.facing) core.state.player.facing = pt.facing;
}

function actorPos(o) {
  const a = anim.actors.get(o.id);
  if (a && a.path.length) return a;
  return core.objPos(sceneId(), o);
}

function rebuildScene() {
  const sc = scene();
  if (!sc) return;
  grid = buildGrid(sc.walkArea);
  stopPlayer();
  const p = core.state.player;
  const snap = nearestWalkable(grid, p.x, p.y);
  if (snap) { p.x = snap.x; p.y = snap.y; }
  anim.actors.clear();
  for (const o of sc.objects || []) {
    if (o.kind !== 'actor') continue;
    const pos = core.objPos(sceneId(), o);
    anim.actors.set(o.id, { x: pos.x, y: pos.y, dir: o.dir || 'down', path: [], resolve: null, frame: 0, step: 0, t: 0 });
  }
}

const WALK_CYCLE = [1, 0, 2, 0];

function stepMover(m, pos, speed, dt) {
  // returns true when the mover reached the end of its path this frame
  let budget = speed * dt;
  while (budget > 0 && m.path.length) {
    const t = m.path[0];
    const dx = t.x - pos.x, dy = t.y - pos.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.01) {
      const dir = Math.abs(dx) > Math.abs(dy) * 0.7 ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      m.setDir(dir);
    }
    if (d <= budget) {
      pos.x = t.x; pos.y = t.y; budget -= d; m.path.shift();
    } else {
      pos.x += (dx / d) * budget; pos.y += (dy / d) * budget; budget = 0;
    }
  }
  m.t += dt;
  if (m.path.length) {
    if (m.t > 0.13) { m.t = 0; m.step = (m.step + 1) % WALK_CYCLE.length; }
    m.frame = WALK_CYCLE[m.step];
    return false;
  }
  m.frame = 0;
  return true;
}

function update(dt) {
  if (!core?.state) return;
  const sc = scene();
  const baseSpeed = Number(game.settings?.walkSpeed) || 64;
  const p = core.state.player;
  const pm = anim.player;
  if (pm.path.length) {
    pm.setDir = (d) => { p.facing = d; };
    const done = stepMover(pm, p, baseSpeed * scaleAt(sc, p.y), dt);
    if (done && pm.resolve) { const r = pm.resolve; pm.resolve = null; r(true); }
  } else {
    pm.frame = 0;
  }
  for (const [id, a] of anim.actors) {
    if (!a.path.length) continue;
    a.setDir = (d) => { a.dir = d; };
    const done = stepMover(a, a, baseSpeed * 0.9 * scaleAt(sc, a.y), dt);
    if (done) {
      const o = core.findObject(sceneId(), id);
      if (o) core.setObjState(sceneId(), id, { x: a.x, y: a.y });
      if (a.resolve) { const r = a.resolve; a.resolve = null; r(); }
    }
  }
}

// ===================================================================== rendering

function render(time) {
  if (!game) return;
  const sid = sceneId();
  const sc = game.scenes[sid];
  const talkOn = Math.floor(time / 150) % 2 === 0;
  const speaking = ui.overlay === 'message' ? ui.speaker : '';
  const playing = !!core?.state;
  renderScene(ctx, game, sid, {
    time,
    getImage,
    isHidden: (o) => (playing ? core.isHidden(sid, o) : !!o.hidden),
    objPos: (o) => (playing ? actorPos(o) : { x: o.x, y: o.y }),
    actorAnim: (o) => {
      const a = anim.actors.get(o.id);
      return {
        dir: a?.dir || o.dir || 'down',
        frame: a?.frame || 0,
        talking: !!speaking && o.character === speaking && talkOn,
      };
    },
    player: playing && titleShown ? {
      x: core.state.player.x,
      y: core.state.player.y,
      dir: core.state.player.facing,
      frame: anim.player.frame,
      talking: !!speaking && speaking === game.settings.player && talkOn,
      appearance: playerChar()?.appearance,
    } : null,
  });
  if (debugOverlay && sc) drawDebug(sc, sid);
}

function drawDebug(sc, sid) {
  ctx.save();
  ctx.lineWidth = 1;
  const poly = (pts, colour) => {
    if (!pts?.length) return;
    ctx.strokeStyle = colour;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + 0.5, y + 0.5) : ctx.moveTo(x + 0.5, y + 0.5)));
    ctx.closePath();
    ctx.stroke();
  };
  poly(sc.walkArea?.polygon, '#ffe66d');
  for (const b of sc.walkArea?.blockers || []) poly(b, '#ff5c5c');
  for (const o of sc.objects || []) {
    if (!core?.state || core.isHidden(sid, o) || !core.isInteractive(o)) continue;
    const r = objectRect(sc, o, actorPos(o));
    ctx.strokeStyle = o.kind === 'actor' ? '#ff6bff' : '#5ce1ff';
    ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w) - 1, Math.round(r.h) - 1);
  }
  for (const e of sc.exits || []) {
    ctx.strokeStyle = '#5cff8a';
    ctx.setLineDash([2, 2]);
    ctx.strokeRect(e.x + 0.5, e.y + 0.5, e.w - 1, e.h - 1);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

let lastT = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  update(dt);
  render(t);
  requestAnimationFrame(frame);
}

// ===================================================================== targets

function drawOrderObjects() {
  const sc = scene();
  const sid = sceneId();
  const objs = (sc.objects || []).filter((o) => !core.isHidden(sid, o) && core.isInteractive(o));
  const back = objs.filter((o) => (o.layer || 'sort') === 'back');
  const sorted = objs.filter((o) => (o.layer || 'sort') === 'sort')
    .map((o) => ({ o, y: objectBaseline(o, actorPos(o)) }))
    .sort((a, b) => a.y - b.y).map((e) => e.o);
  const front = objs.filter((o) => (o.layer || 'sort') === 'front');
  return { back, sorted, front };
}

function targetAt(x, y) {
  if (!core?.state || !scene()) return null;
  const sc = scene();
  const { back, sorted, front } = drawOrderObjects();
  const hit = (list) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      if (rectContains(objectRect(sc, o, actorPos(o)), x, y)) return { kind: 'object', id: o.id };
    }
    return null;
  };
  return hit(front) || hit(sorted)
    || ((sc.exits || []).filter((e) => rectContains(e, x, y)).map((e) => ({ kind: 'exit', id: e.id }))[0] || null)
    || hit(back);
}

function verbInfo(id) {
  return UI_VERBS.find((v) => v.id === id) || UI_VERBS[0];
}

function describe(verb, target, item) {
  const v = verbInfo(verb);
  if (item) {
    const iname = game.items?.[item]?.name || item;
    return target ? `Use ${iname} on ${core.targetName(target)}` : `Use ${iname} on…`;
  }
  if (!target) return v.label;
  return `${v.label}${v.prep ? ' ' + v.prep : ''} ${core.targetName(target)}`;
}

function updateHover() {
  if (!core?.state || ui.overlay) { canvas.style.cursor = 'default'; return; }
  const t = ui.mouse.inside ? targetAt(ui.mouse.x, ui.mouse.y) : null;
  hoverEl.textContent = core.busy ? '…' : describe(ui.verb, t, ui.item) || ' ';
  let cursor = VERB_CURSORS[ui.verb];
  if (ui.item) cursor = isImage(game.items?.[ui.item]?.icon) ? 'pointer' : emojiCursor(game.items?.[ui.item]?.icon || '📦');
  if (t?.kind === 'exit' && ui.verb === 'walk') {
    const e = (scene().exits || []).find((x) => x.id === t.id);
    cursor = ARROW_CURSORS[e?.arrow] || 'pointer';
  }
  canvas.style.cursor = core.busy ? 'wait' : cursor;
}

// ===================================================================== commands

async function doCommand(cmd) {
  if (!core?.state || core.busy || core.state.over) return;
  lastSnapshot = core.snapshot();
  stopPlayer();
  updateHover();
  await core.perform(cmd);
  updateHover();
}

function setVerb(id) {
  ui.verb = id;
  ui.item = null;
  renderVerbs();
  updateHover();
}

function selectItem(id) {
  ui.verb = 'use';
  ui.item = id;
  renderVerbs();
  updateHover();
}

function cycleVerb() {
  const ids = UI_VERBS.map((v) => v.id);
  if (ui.item) { setVerb('walk'); return; }
  setVerb(ids[(ids.indexOf(ui.verb) + 1) % ids.length]);
}

// ===================================================================== host

const host = {
  say: (msg) => showMessage(msg),
  choose: (options) => showChoices(options),
  approach: (ref) => approach(ref),
  walkTo: async (x, y) => { await walkPlayer(x, y); },
  actorWalk: (sid, objId, x, y) => (sid === sceneId() ? walkActor(objId, x, y) : Promise.resolve()),
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  sound: (name) => audio.play(name),
  sceneChanged: () => rebuildScene(),
  stateChanged: () => { updateStatus(); if (DEBUG) renderDebug(); },
  itemRemoved: (id) => { if (ui.item === id) setVerb('walk'); },
  gameOver: (info) => { showDeath(info); },
  win: (info) => { showWin(info); },
};

// ===================================================================== overlays

function clearOverlay() {
  overlay.replaceChildren();
  ui.overlay = null;
}

function showMessage({ text, name, color, speaker }) {
  return new Promise((resolve) => {
    clearOverlay();
    ui.overlay = 'message';
    ui.speaker = speaker || '';
    ui.messageShownAt = performance.now();
    ui.messageDone = () => {
      ui.messageDone = null;
      ui.speaker = '';
      clearOverlay();
      updateHover();
      resolve();
    };
    const box = h('div', { class: 'msg', role: 'dialog', 'aria-live': 'assertive' },
      name ? h('div', { class: 'msg-name', style: `color:${color || '#1d3557'}` }, name) : null,
      h('div', { class: 'msg-text' }, text),
      h('div', { class: 'msg-more' }, '▼'));
    overlay.append(box);
    updateHover();
  });
}

function dismissMessage() {
  if (ui.overlay !== 'message' || !ui.messageDone) return;
  if (performance.now() - ui.messageShownAt < 180) return;
  ui.messageDone();
}

function showChoices(options) {
  return new Promise((resolve) => {
    clearOverlay();
    ui.overlay = 'choices';
    const done = (i) => { clearOverlay(); ui.choose = null; resolve(i); };
    ui.choose = (i) => { if (i >= 0 && i < options.length) done(i); };
    const box = h('div', { class: 'choices', role: 'menu' },
      options.map((text, i) => h('button', { type: 'button', role: 'menuitem', onclick: () => done(i) }, h('b', {}, `${i + 1}.`), text)));
    overlay.append(box);
    box.querySelector('button')?.focus();
  });
}

function modal(title, body, { cls = '', closable = true, kind = 'modal' } = {}) {
  clearOverlay();
  ui.overlay = kind;
  const close = () => {
    clearOverlay();
    // Never strand the player on an empty stage: fall back to the screen underneath.
    if (!core?.state) showTitle();
    else if (core.state.over && ui.lastEnd) ui.lastEnd();
    else updateHover();
  };
  const win = h('div', { class: `window ${cls}`, role: 'dialog' },
    h('h2', {}, h('span', {}, title), closable ? h('button', { type: 'button', onclick: close, 'aria-label': 'Close' }, '✕') : null),
    h('div', { class: 'body' }, body));
  const back = h('div', { class: 'modal-back', onclick: (e) => { if (closable && e.target === back) close(); } }, win);
  overlay.append(back);
  return { close, win };
}

function openInventory() {
  if (!core?.state || core.busy || core.state.over) return;
  const inv = core.state.inventory;
  let m;
  const pick = (id) => {
    m.close();
    if (ui.item && ui.item !== id) { const item = ui.item; setVerb('walk'); doCommand({ verb: 'use', target: { kind: 'item', id }, item }); return; }
    if (ui.verb === 'use' || ui.verb === 'walk') { selectItem(id); return; }
    doCommand({ verb: ui.verb, target: { kind: 'item', id }, item: null });
  };
  const body = inv.length
    ? h('div', {},
      h('p', { class: 'muted' }, ui.item ? `Use ${game.items[ui.item]?.name} on…` : 'Click an item to select it for "Use", or pick Look / Talk first to examine it.'),
      h('div', { class: 'inv-grid' }, inv.map((id) => {
        const it = game.items?.[id] || { name: id };
        return h('button', { type: 'button', class: ui.item === id ? 'sel' : '', onclick: () => pick(id), title: it.name },
          h('span', { class: 'ico' }, iconEl(it.icon)), it.name);
      })),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: () => { setVerb('look'); openInventory(); } }, '👁️ Look at…'),
        h('button', { class: 'btn', type: 'button', onclick: () => { setVerb('talk'); openInventory(); } }, '💬 Talk to…')))
    : h('p', {}, "You aren't carrying anything.");
  m = modal('Inventory', body);
}

const HELP_ROWS = [
  ['Left click', 'Do the current verb on whatever is under the cursor'],
  ['Right click', 'Cycle verbs: Walk → Look → Use → Take → Talk'],
  ['1 – 5', 'Pick a verb'],
  ['Tab', 'Inventory: select an item, then click on something to use it there'],
  ['Typing', 'Type a command, e.g. "look at monitor", "give ticket to gus", "go to corridor"'],
  ['F5 / F7', 'Save / Restore'],
  ['F2', 'Sound on / off'],
  ['F4', 'CRT display on / off'],
  ['Esc', 'Menu'],
];
function showHelp() {
  modal('How to play', h('div', {},
    h('table', { class: 'help-table' }, HELP_ROWS.map(([k, d]) => h('tr', {}, h('td', {}, k), h('td', {}, d)))),
    h('p', { style: 'margin-top:8px' }, 'Look at everything. Talk to everyone. Items you pick up can be used on people and things. Save often: this is that kind of game.')));
}

function showMenu() {
  if ((ui.overlay && ui.overlay !== 'modal') || core?.busy) return;
  modal('Menu', h('div', { class: 'row', style: 'flex-direction:column;align-items:stretch' },
    h('button', { class: 'btn', type: 'button', onclick: () => saveDialog() }, '💾 Save game  (F5)'),
    h('button', { class: 'btn', type: 'button', onclick: () => restoreDialog() }, '📂 Restore game  (F7)'),
    h('button', { class: 'btn', type: 'button', onclick: () => confirmRestart() }, '🔁 Restart'),
    h('button', { class: 'btn', type: 'button', onclick: () => showHelp() }, '❓ How to play'),
    h('button', { class: 'btn', type: 'button', onclick: (e) => { const m = audio.toggle(); e.target.textContent = m ? '🔇 Sound: off  (F2)' : '🔊 Sound: on  (F2)'; } }, audio.muted ? '🔇 Sound: off  (F2)' : '🔊 Sound: on  (F2)'),
    h('button', { class: 'btn', type: 'button', onclick: (e) => { setCrt(!crtOn()); e.target.textContent = crtLabel(); } }, crtLabel()),
    h('button', { class: 'btn', type: 'button', onclick: () => showTitle() }, '⏏ Quit to title')));
}

function confirmRestart() {
  modal('Restart?', h('div', {},
    h('p', {}, 'Start over from the beginning? Unsaved progress will be lost.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'button', onclick: () => newGame() }, 'Restart'),
      h('button', { class: 'btn', type: 'button', onclick: () => clearOverlay() }, 'Cancel'))));
}

const SLOTS = ['1', '2', '3', '4', '5', '6', '7', '8'];

async function fetchSaves() {
  try {
    const r = await fetch(`/api/saves/${gameId}`);
    return r.ok ? await r.json() : [];
  } catch {
    return [];
  }
}

function fmtSave(s) {
  if (!s) return h('span', { class: 'empty' }, '— empty —');
  const when = s.savedAt ? new Date(s.savedAt).toLocaleString() : '';
  return h('span', {}, `${s.name || 'Untitled'} · ${s.scene} · ${s.score} pts · ${when}`);
}

async function saveDialog() {
  if (!core?.state || core.busy || core.state.over) return;
  const saves = await fetchSaves();
  const bySlot = Object.fromEntries(saves.map((s) => [s.slot, s]));
  let chosen = SLOTS.find((s) => !bySlot[s]) || '1';
  const nameInput = h('input', { value: `${scene()?.name || ''} – ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, maxlength: 60, 'aria-label': 'Save name' });
  const rows = SLOTS.map((slot) => h('button', {
    class: `btn ${slot === chosen ? 'chosen' : ''}`, type: 'button',
    onclick: (e) => {
      chosen = slot;
      list.querySelectorAll('button').forEach((b) => { b.style.outline = ''; });
      e.currentTarget.style.outline = '2px solid #1d3557';
      if (bySlot[slot]?.name) nameInput.value = bySlot[slot].name;
    },
  }, h('span', {}, `Slot ${slot}`), fmtSave(bySlot[slot])));
  const list = h('div', { class: 'slots' }, rows);
  rows[SLOTS.indexOf(chosen)].style.outline = '2px solid #1d3557';
  const doSave = async () => {
    const body = { name: nameInput.value, sceneName: scene()?.name || '', score: core.score, state: core.state };
    const r = await fetch(`/api/saves/${gameId}/${chosen}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    clearOverlay();
    showMessage({ text: r.ok ? `Game saved in slot ${chosen}.` : 'Saving failed. Is the server running?' });
  };
  modal('Save game', h('div', {}, list,
    h('form', { class: 'save-name', onsubmit: (e) => { e.preventDefault(); doSave(); } }, nameInput, h('button', { class: 'btn', type: 'submit' }, 'Save'))));
  nameInput.focus();
  nameInput.select();
}

async function restoreDialog() {
  if (core?.busy && !core?.state?.over) return;
  const saves = await fetchSaves();
  const bySlot = Object.fromEntries(saves.map((s) => [s.slot, s]));
  const m = modal('Restore game', h('div', { class: 'slots' },
    saves.length ? SLOTS.filter((s) => bySlot[s]).map((slot) => h('button', {
      class: 'btn', type: 'button',
      onclick: async () => {
        const r = await fetch(`/api/saves/${gameId}/${slot}`);
        if (!r.ok) return;
        const data = await r.json();
        if (!core) core = new GameCore(game, host);
        core.restore(data.state);
        titleShown = true;
        m.close();
        setVerb('walk');
        showMessage({ text: `Restored "${data.name || 'save'}".` });
      },
    }, h('span', {}, `Slot ${slot}`), fmtSave(bySlot[slot]))) : h('p', {}, 'No saved games yet.')),
  { closable: true });
}

function rankFor(pct) {
  const ranks = (game.meta?.ranks?.length ? game.meta.ranks : DEFAULT_RANKS).slice().sort((a, b) => a.min - b.min);
  let r = ranks[0]?.title || '';
  for (const x of ranks) if (pct >= x.min) r = x.title;
  return r;
}

function showDeath(info) {
  const { title, text } = info;
  ui.lastEnd = () => showDeath(info);
  stopPlayer();
  clearOverlay();
  modal(title || 'You have died', h('div', {},
    h('div', { class: 'big-ico' }, '💀'),
    h('p', {}, text || ''),
    h('div', { class: 'row' },
      lastSnapshot ? h('button', { class: 'btn', type: 'button', onclick: () => { core.restore(lastSnapshot); clearOverlay(); setVerb('walk'); } }, '↶ Try again') : null,
      h('button', { class: 'btn', type: 'button', onclick: () => restoreDialog() }, 'Restore'),
      h('button', { class: 'btn', type: 'button', onclick: () => newGame() }, 'Restart'),
      h('button', { class: 'btn', type: 'button', onclick: () => showTitle() }, 'Quit'))),
  { cls: 'death', closable: false, kind: 'end' });
}

function showWin(info) {
  const { title, text } = info;
  ui.lastEnd = () => showWin(info);
  stopPlayer();
  clearOverlay();
  const pct = core.maxScore ? Math.round((core.score / core.maxScore) * 100) : 100;
  modal(title || 'You won!', h('div', {},
    h('div', { class: 'big-ico' }, '🏆'),
    h('p', {}, text || ''),
    h('p', { style: 'text-align:center' }, `Final score: ${core.score} of ${core.maxScore} in ${core.state.moves} moves.`),
    h('div', { class: 'rank' }, `Rank: ${rankFor(pct)}`),
    h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'button', onclick: () => newGame() }, 'Play again'),
      h('button', { class: 'btn', type: 'button', onclick: () => showTitle() }, 'Title screen'))),
  { cls: 'won', closable: false, kind: 'end' });
}

function showTitle() {
  stopPlayer();
  clearOverlay();
  titleShown = false;
  core = null;
  ui.overlay = 'title';
  updateStatus();
  const m = game.meta || {};
  overlay.append(h('div', { class: 'title-screen' },
    h('h1', {}, m.title || 'Untitled'),
    m.subtitle ? h('h3', {}, m.subtitle) : null,
    m.description ? h('p', {}, m.description) : null,
    h('div', { class: 'row' },
      h('div', { class: 'window', style: 'min-width:0;background:transparent;border:0;box-shadow:none' },
        h('div', { class: 'row', style: 'margin:0' },
          h('button', { class: 'btn', type: 'button', onclick: () => newGame() }, '▶ New game'),
          h('button', { class: 'btn', type: 'button', onclick: () => restoreDialog() }, 'Restore'),
          h('button', { class: 'btn', type: 'button', onclick: () => showHelp() }, 'How to play')))),
    h('small', {}, `${m.author ? 'by ' + m.author + ' · ' : ''}made with Scenewright`)));
}

async function newGame() {
  clearOverlay();
  core = new GameCore(game, host);
  titleShown = true;
  ui.item = null;
  ui.verb = 'walk';
  renderVerbs();
  lastSnapshot = null;
  const started = core.start({ scene: START_SCENE || undefined });
  updateStatus();
  await started;
  updateStatus();
  updateHover();
  if (DEBUG) renderDebug();
}

// ===================================================================== chrome

function renderVerbs() {
  const nav = $('#verbs');
  nav.replaceChildren(
    ...UI_VERBS.map((v) => h('button', {
      type: 'button', class: ui.verb === v.id && !ui.item ? 'active' : '', title: `${v.label} (${v.key})`,
      onclick: () => setVerb(v.id),
    }, h('span', { class: 'ico' }, v.icon), v.label)),
    h('span', { class: 'sep' }),
    h('button', {
      type: 'button', class: `item-slot ${ui.item ? 'active' : ''}`, title: 'Selected item',
      onclick: () => (ui.item ? setVerb('walk') : openInventory()),
    }, h('span', { class: 'ico' }, ui.item ? iconEl(game?.items?.[ui.item]?.icon) : '·'), ui.item ? (game.items?.[ui.item]?.name || '').slice(0, 12) : 'Item'),
    h('button', { type: 'button', title: 'Inventory (Tab)', onclick: () => openInventory() }, h('span', { class: 'ico' }, '🎒'), 'Inventory'),
    h('button', { type: 'button', title: 'Menu (Esc)', onclick: () => showMenu() }, h('span', { class: 'ico' }, '☰'), 'Menu'),
  );
}

function updateStatus() {
  $('#g-title').textContent = game?.meta?.title || '';
  const score = $('#score');
  const hud = $('#hud');
  if (!core?.state) { score.textContent = ''; hud.replaceChildren(); return; }
  score.textContent = `Score: ${core.score} of ${core.maxScore}`;
  hud.replaceChildren(...(game.settings?.hud || []).map((item) => {
    const val = core.state.vars[item.var];
    if (item.max) {
      const pct = Math.max(0, Math.min(100, (Number(val) / Number(item.max)) * 100));
      return h('span', { class: 'hud-item' }, item.label, h('span', { class: 'hud-meter' }, h('i', { style: `width:${pct}%` })));
    }
    const bad = /^(down|false|error|fail)/i.test(String(val));
    return h('span', { class: 'hud-item' }, `${item.label}:`, h('span', { class: `hud-val ${bad ? 'bad' : ''}` }, String(val ?? '')));
  }));
}

// ===================================================================== debug panel

function renderDebug() {
  const panel = $('#debug');
  if (!DEBUG || !game) return;
  panel.hidden = false;
  if (panel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  const st = core?.state;
  const sceneSel = h('select', {
    onchange: async (e) => {
      if (!core?.state || core.busy) return;
      clearOverlay();
      core.busy = true;
      try { await core.enterScene(e.target.value, null); } finally { core.busy = false; }
      renderDebug();
    },
  }, Object.entries(game.scenes).map(([id, s]) => h('option', { value: id, selected: st?.scene === id ? true : null }, s.name || id)));
  const vars = Object.entries(game.variables || {}).map(([k, def]) => {
    const val = st?.vars?.[k];
    let input;
    if (def.type === 'bool') input = h('input', { type: 'checkbox', checked: val ? true : null, onchange: (e) => { if (st) { st.vars[k] = e.target.checked; updateStatus(); } } });
    else input = h('input', { type: def.type === 'number' ? 'number' : 'text', value: val ?? '', onchange: (e) => { if (st) { st.vars[k] = def.type === 'number' ? Number(e.target.value) : e.target.value; updateStatus(); } } });
    return h('label', { title: def.description || '' }, h('span', {}, k), input);
  });
  const items = Object.entries(game.items || {}).map(([id, it]) => h('label', {},
    h('input', { type: 'checkbox', checked: st?.inventory.includes(id) ? true : null, onchange: (e) => {
      if (!st) return;
      const i = st.inventory.indexOf(id);
      if (e.target.checked && i < 0) st.inventory.push(id);
      if (!e.target.checked && i >= 0) st.inventory.splice(i, 1);
    } }), `${it.icon && !isImage(it.icon) ? it.icon + ' ' : ''}${it.name || id}`));
  panel.replaceChildren(
    h('h4', {}, '🐞 Debug'),
    h('label', {}, 'Scene', sceneSel),
    h('label', {}, 'Hotspot overlay (F3)', h('input', { type: 'checkbox', checked: debugOverlay ? true : null, onchange: (e) => { debugOverlay = e.target.checked; } })),
    h('label', {}, 'Score', h('span', {}, st ? `${core.score}/${core.maxScore}` : '-')),
    h('div', { style: 'display:flex;gap:6px;margin-top:4px' },
      h('button', { type: 'button', onclick: () => newGame() }, 'Restart'),
      h('button', { type: 'button', onclick: () => navigator.clipboard?.writeText(JSON.stringify(core?.state, null, 2)) }, 'Copy state')),
    h('h4', {}, 'Variables'), ...(vars.length ? vars : [h('div', { class: 'muted' }, 'none')]),
    h('h4', {}, 'Inventory'), h('div', { class: 'items' }, items.length ? items : h('div', { class: 'muted' }, 'none')),
  );
}

// ===================================================================== input

canvas.addEventListener('mousemove', (e) => {
  const p = toLogical(e);
  ui.mouse = { ...p, inside: true };
  updateHover();
});
canvas.addEventListener('mouseleave', () => { ui.mouse.inside = false; updateHover(); });
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (ui.overlay === 'message') { dismissMessage(); return; }
  if (!ui.overlay) cycleVerb();
});

canvas.addEventListener('mousedown', (e) => {
  audio.unlock();
  if (e.button !== 0) return;
  if (ui.overlay === 'message') { dismissMessage(); return; }
  if (ui.overlay || !core?.state || core.busy || core.state.over) return;
  const p = toLogical(e);
  const t = targetAt(p.x, p.y);
  if (ui.item) {
    if (t) { const item = ui.item; doCommand({ verb: 'use', target: t, item }); }
    else walkPlayer(p.x, p.y);
    return;
  }
  if (ui.verb === 'walk') {
    if (t?.kind === 'exit') doCommand({ verb: 'walk', target: t });
    else walkPlayer(p.x, p.y);
    return;
  }
  if (!t) {
    if (ui.verb === 'look') doCommand({ verb: 'look', target: null });
    else walkPlayer(p.x, p.y);
    return;
  }
  doCommand({ verb: ui.verb, target: t, item: null });
});

overlay.addEventListener('mousedown', (e) => {
  if (ui.overlay === 'message') { e.preventDefault(); dismissMessage(); }
});

$('#parser-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = parserInput.value.trim();
  if (!text || !core?.state || core.state.over) return;
  if (core.busy || ui.overlay) return;
  parserInput.value = '';
  hoverEl.textContent = `> ${text}`;
  const r = parseCommand(text, core.parserWorld());
  if (r.kind === 'error') { audio.play('error'); await showMessage({ text: r.message }); return; }
  if (r.kind === 'meta') {
    switch (r.command) {
      case 'inventory': openInventory(); break;
      case 'score': await showMessage({ text: `Your score is ${core.score} of a possible ${core.maxScore}.` }); break;
      case 'help': showHelp(); break;
      case 'save': saveDialog(); break;
      case 'restore': restoreDialog(); break;
      case 'restart': confirmRestart(); break;
      case 'quit': showMenu(); break;
      default:
    }
    return;
  }
  await doCommand({ verb: r.verb, target: r.target, item: r.item });
});

window.addEventListener('keydown', (e) => {
  const inParser = document.activeElement === parserInput;
  if (e.key === 'F2') { e.preventDefault(); audio.toggle(); return; }
  if (e.key === 'F4') { e.preventDefault(); setCrt(!crtOn()); return; }
  if (e.key === 'F3' && DEBUG) { e.preventDefault(); debugOverlay = !debugOverlay; renderDebug(); return; }
  if (e.key === 'F1') { e.preventDefault(); showHelp(); return; }
  if (e.key === 'F5') { e.preventDefault(); saveDialog(); return; }
  if (e.key === 'F7') { e.preventDefault(); restoreDialog(); return; }

  if (ui.overlay === 'message') {
    if (['Enter', ' ', 'Escape'].includes(e.key)) { e.preventDefault(); dismissMessage(); }
    return;
  }
  if (ui.overlay === 'choices') {
    const n = Number(e.key);
    if (n >= 1 && n <= 9) { e.preventDefault(); ui.choose?.(n - 1); }
    return;
  }
  if (ui.overlay === 'modal') {
    if (e.key === 'Escape' && !e.target.closest?.('input')) { e.preventDefault(); clearOverlay(); updateHover(); }
    return;
  }
  if (ui.overlay) return; // title / end screens use their buttons

  if (inParser) {
    if (e.key === 'Escape') parserInput.blur();
    return;
  }
  if (e.target.closest?.('#debug')) return;
  if (e.key === 'Escape') { e.preventDefault(); showMenu(); return; }
  if (e.key === 'Tab') { e.preventDefault(); openInventory(); return; }
  const v = UI_VERBS.find((x) => x.key === e.key);
  if (v && !e.ctrlKey && !e.metaKey && !e.altKey) { setVerb(v.id); return; }
  if (e.key.length === 1 && /[a-z?]/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && core?.state) {
    parserInput.focus(); // the keystroke lands in the parser
  }
});

window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

// ===================================================================== boot

async function boot() {
  layout();
  if (!gameId) {
    $('#g-title').textContent = 'No game selected';
    overlay.append(h('div', { class: 'title-screen' }, h('h3', {}, 'No game id in the URL.'), h('p', {}, h('a', { href: '/' }, 'Back to the game list'))));
    return;
  }
  try {
    const r = await fetch(`/api/games/${encodeURIComponent(gameId)}`);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    game = await r.json();
  } catch (err) {
    $('#g-title').textContent = 'Could not load game';
    overlay.append(h('div', { class: 'title-screen' }, h('h3', {}, `Could not load "${gameId}"`), h('p', {}, String(err.message)), h('p', {}, h('a', { href: '/' }, 'Back to the game list'))));
    return;
  }
  document.title = `${game.meta?.title || gameId} · Scenewright`;
  getImage = createImageCache(`/games/${encodeURIComponent(gameId)}/assets`);
  renderVerbs();
  requestAnimationFrame(frame);
  if (AUTOSTART) newGame();
  else showTitle();
  if (DEBUG) renderDebug();
  window.scenewright = { get game() { return game; }, get core() { return core; }, newGame, doCommand };
}

boot();
