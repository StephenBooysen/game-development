// Designer shell: loading, routing, saving, undo/redo, navigation tree,
// problems drawer and playtest. Views live in scene-editor.js and editors.js.

import { h, toast, debounce, isTyping, confirmButton } from './dom.js';
import { store } from './store.js';
import { mountSceneEditor } from './scene-editor.js';
import {
  mountOverview, mountDialogue, mountCharacter, mountItem, mountVariables, mountSettings, mountAssets,
} from './editors.js';
import { validateGame, assertGameShape } from '../shared/validate.js';
import { findUsages } from '../shared/walk.js';
import { createImageCache } from '../shared/render.js';
import { defaultScene, defaultAppearance, uniqueId, uid, ID_RE } from '../shared/schema.js';

const $ = (sel) => document.querySelector(sel);
const els = {
  title: $('#game-title'), status: $('#save-status'), nav: $('#nav'), main: $('#main'), side: $('#side'),
  undo: $('#btn-undo'), redo: $('#btn-redo'), save: $('#btn-save'), play: $('#btn-play'),
  problems: $('#btn-problems'), drawer: $('#problems'), more: $('#btn-more'),
};

const gameId = decodeURIComponent(location.pathname.split('/')[2] || '');
let view = null; // { kind, id, inst }
let saving = false;

// ----------------------------------------------------------------- app API (used by views)

const app = {
  assets: [],
  lastReport: null,
  getImage: null,
  api,
  navigate,
  refreshNav: () => refreshNavSoon(),
  playtest,
  openProblems: () => toggleProblems(true),
  addScene,
  duplicateScene,
  deleteScene,
  duplicateEntity,
  deleteEntity,
};

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: opts.body && typeof opts.body === 'string' ? { 'Content-Type': 'application/json', ...(opts.headers || {}) } : opts.headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data;
}

// ----------------------------------------------------------------- routing

const VIEWS = {
  overview: { mount: mountOverview },
  scene: { mount: null, map: 'scenes' },
  dialogue: { mount: mountDialogue, map: 'dialogues' },
  character: { mount: mountCharacter, map: 'characters' },
  item: { mount: mountItem, map: 'items' },
  variables: { mount: mountVariables },
  settings: { mount: mountSettings },
  assets: { mount: mountAssets },
};

function parseHash() {
  const [kind, ...rest] = location.hash.replace(/^#/, '').split('/');
  const id = rest.length ? decodeURIComponent(rest.join('/')) : null;
  return VIEWS[kind] ? { view: kind, id } : { view: 'overview' };
}

function hashFor(nav) {
  return `#${nav.view}${nav.id ? '/' + encodeURIComponent(nav.id) : ''}`;
}

/** Go to a view. `nav` may carry extra focus: { select } for scenes, { node } for dialogues. */
function navigate(nav, { replace = false } = {}) {
  if (!nav || !VIEWS[nav.view]) nav = { view: 'overview' };
  const spec = VIEWS[nav.view];
  if (spec.map && !store.game[spec.map]?.[nav.id]) nav = { view: 'overview' };
  const same = view && view.kind === nav.view && (view.id || null) === (nav.id || null);
  const hash = hashFor(nav);
  if (location.hash !== hash) {
    if (replace) history.replaceState(null, '', hash);
    else history.pushState(null, '', hash);
  }
  if (same) {
    if (nav.select && view.inst.select) view.inst.select(nav.select);
    if (nav.node && view.inst.focus) view.inst.focus(nav);
  } else {
    mount(nav);
  }
  renderNav();
}
function mount(nav) {
  view?.inst?.destroy?.();
  els.main.replaceChildren();
  els.side.replaceChildren();
  els.main.scrollTop = 0;
  els.side.scrollTop = 0;
  const args = { main: els.main, side: els.side, id: nav.id, nav, store, app };
  let inst;
  try {
    inst = nav.view === 'scene'
      ? mountSceneEditor({ ...args, sceneId: nav.id, initialSelection: nav.select })
      : VIEWS[nav.view].mount(args);
  } catch (e) {
    console.error(e);
    els.main.replaceChildren(h('div', { class: 'view' }, h('h2', {}, 'This view failed to open'), h('pre', { class: 'mono' }, String(e.stack || e))));
    inst = { destroy() {} };
  }
  view = { kind: nav.view, id: nav.id || null, inst };
  document.body.dataset.view = nav.view;
}

window.addEventListener('popstate', () => {
  const nav = parseHash();
  mount(nav);
  renderNav();
});

// ----------------------------------------------------------------- navigation tree

const COLLAPSE_KEY = 'scenewright.nav.collapsed';
const collapsed = new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]'));

function renderNav() {
  const g = store.game;
  if (!g) return;
  const active = (kind, id = null) => view && view.kind === kind && (view.id || null) === id;
  const link = (nav, icon, label, extra = null) => h('a', {
    class: `nav-link ${active(nav.view, nav.id || null) ? 'active' : ''}`, href: hashFor(nav),
    onclick: (e) => { e.preventDefault(); navigate(nav); },
  }, h('span', { class: 'ni' }, icon), h('span', { class: 'nt' }, label), extra);
  const group = (key, title, entries, onAdd, addTitle) => {
    const isCollapsed = collapsed.has(key);
    return h('div', { class: `nav-group ${isCollapsed ? 'collapsed' : ''}` },
      h('div', { class: 'nav-head' },
        h('button', {
          type: 'button', class: 'nav-toggle',
          onclick: () => { if (isCollapsed) collapsed.delete(key); else collapsed.add(key); localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed])); renderNav(); },
        }, isCollapsed ? '▸' : '▾', ` ${title}`, h('span', { class: 'count' }, String(entries.length))),
        onAdd ? h('button', { type: 'button', class: 'nav-add', title: addTitle, onclick: onAdd }, '＋') : null),
      isCollapsed ? null : h('div', { class: 'nav-items' }, entries));
  };
  const report = app.lastReport;
  const errorsFor = (nav) => (report?.errors || []).filter((e) => e.nav?.view === nav.view && e.nav?.id === nav.id).length;
  const badge = (n) => (n ? h('span', { class: 'nav-err', title: `${n} error(s)` }, String(n)) : null);

  const top = els.nav.scrollTop;
  els.nav.replaceChildren(
    link({ view: 'overview' }, '🏠', 'Overview'),
    group('scenes', 'Scenes', Object.entries(g.scenes || {}).map(([id, sc]) => link({ view: 'scene', id }, g.settings?.startScene === id ? '🚩' : '🎬', sc.name || id, badge(errorsFor({ view: 'scene', id })))), addScene, 'New scene'),
    group('dialogues', 'Dialogues', Object.entries(g.dialogues || {}).map(([id, d]) => link({ view: 'dialogue', id }, '💬', d.name || id, badge(errorsFor({ view: 'dialogue', id })))), () => addEntity('dialogues'), 'New dialogue'),
    group('characters', 'Characters', Object.entries(g.characters || {}).map(([id, c]) => link({ view: 'character', id }, g.settings?.player === id ? '🎮' : '🧑', c.name || id)), () => addEntity('characters'), 'New character'),
    group('items', 'Items', Object.entries(g.items || {}).map(([id, it]) => link({ view: 'item', id }, it.icon && it.icon.length <= 4 ? it.icon : '🎒', it.name || id, badge(errorsFor({ view: 'item', id })))), () => addEntity('items'), 'New item'),
    h('div', { class: 'nav-group' },
      link({ view: 'variables' }, '🔢', 'Variables', h('span', { class: 'count' }, String(Object.keys(g.variables || {}).length))),
      link({ view: 'settings' }, '⚙️', 'Game settings', badge((report?.errors || []).filter((e) => e.nav?.view === 'settings').length)),
      link({ view: 'assets' }, '🖼', 'Assets', app.assets.length ? h('span', { class: 'count' }, String(app.assets.length)) : null)),
  );
  els.nav.scrollTop = top;
  els.title.textContent = g.meta?.title || gameId;
}
const refreshNavSoon = debounce(renderNav, 150);

// ----------------------------------------------------------------- entity operations

function addScene() {
  const g = store.game;
  const id = uniqueId('scene', (x) => x in g.scenes);
  g.scenes[id] = defaultScene(`Scene ${Object.keys(g.scenes).length + 1}`);
  store.commit(null);
  navigate({ view: 'scene', id });
  toast('New scene added. Draw it in 🎨 Art mode; link it with an Exit.', 'ok', 3500);
}

function duplicateScene(sceneId) {
  const g = store.game;
  const id = uniqueId(sceneId.replace(/-\d+$/, ''), (x) => x in g.scenes);
  const copy = JSON.parse(JSON.stringify(g.scenes[sceneId]));
  copy.name = `${copy.name || sceneId} (copy)`;
  // score keys must stay unique or the copy's awards would count as already given
  const rekey = (list) => {
    for (const a of list || []) {
      if (!a || typeof a !== 'object') continue;
      if (a.type === 'score') a.key = uid('s');
      for (const k of ['then', 'else']) rekey(a[k]);
    }
  };
  rekey(copy.onFirstEnter); rekey(copy.onEnter);
  for (const o of copy.objects || []) for (const it of o.interactions || []) rekey(it.actions);
  for (const e of copy.exits || []) rekey(e.blocked);
  g.scenes[id] = copy;
  store.commit(null);
  navigate({ view: 'scene', id });
}

function deleteScene(sceneId) {
  const g = store.game;
  if (g.settings?.startScene === sceneId) { toast("You can't delete the start scene.", 'error'); return; }
  const uses = findUsages(g, 'scene', sceneId);
  delete g.scenes[sceneId];
  store.commit(null);
  navigate({ view: 'overview' }, { replace: true });
  toast(uses.length ? `Scene deleted. ${uses.length} exit(s)/action(s) still point at it; see Problems.` : 'Scene deleted.', uses.length ? 'warn' : 'ok', 4500);
}

const NEW_ENTITY = {
  dialogues: (g) => ({
    name: 'New dialogue', start: 'root',
    nodes: {
      root: {
        lines: [{ speaker: Object.keys(g.characters || {}).find((c) => c !== g.settings?.player) || '', text: 'Hello there.' }],
        choices: [{ id: uid('c'), text: 'Goodbye.', once: false, goto: '' }],
      },
    },
  }),
  characters: () => ({ name: 'New Character', color: '#ffd166', appearance: defaultAppearance() }),
  items: () => ({ name: 'New Item', icon: '📦', aliases: [], description: '', interactions: [] }),
};
const ENTITY_VIEW = { dialogues: 'dialogue', characters: 'character', items: 'item' };
const ENTITY_KIND = { dialogues: 'dialogue', characters: 'character', items: 'item' };

function addEntity(map) {
  const g = store.game;
  g[map] ||= {};
  const base = { dialogues: 'dialogue', characters: 'character', items: 'item' }[map];
  const id = uniqueId(base, (x) => x in g[map]);
  g[map][id] = NEW_ENTITY[map](g);
  store.commit(null);
  navigate({ view: ENTITY_VIEW[map], id });
}

function duplicateEntity(map, id) {
  const g = store.game;
  const nid = uniqueId(id.replace(/-\d+$/, ''), (x) => x in g[map]);
  const copy = JSON.parse(JSON.stringify(g[map][id]));
  copy.name = `${copy.name || id} (copy)`;
  g[map][nid] = copy;
  store.commit(null);
  navigate({ view: ENTITY_VIEW[map], id: nid });
}

function deleteEntity(map, id) {
  const g = store.game;
  if (map === 'characters' && g.settings?.player === id) { toast("You can't delete the player character.", 'error'); return; }
  const uses = findUsages(g, ENTITY_KIND[map], id);
  delete g[map][id];
  store.commit(null);
  navigate({ view: 'overview' }, { replace: true });
  toast(uses.length ? `Deleted "${id}". ${uses.length} reference(s) remain; see Problems.` : `Deleted "${id}".`, uses.length ? 'warn' : 'ok', 4500);
}

// ----------------------------------------------------------------- save / status

function updateStatus() {
  els.undo.disabled = !store.undoStack.length;
  els.redo.disabled = !store.redoStack.length;
  els.save.disabled = saving || !store.dirty;
  els.status.className = `save-status ${saving ? 'saving' : store.dirty ? 'dirty' : 'saved'}`;
  els.status.textContent = saving ? 'Saving…' : store.dirty ? '● Unsaved changes' : '✓ Saved';
  document.title = `${store.dirty ? '● ' : ''}${store.game?.meta?.title || gameId} · Scenewright Designer`;
}

async function save() {
  if (saving || !store.game) return false;
  saving = true;
  updateStatus();
  try {
    const snapshot = JSON.stringify(store.game);
    const res = await api(`/api/games/${encodeURIComponent(gameId)}`, { method: 'PUT', body: snapshot });
    // only mark clean if nothing changed while the request was in flight
    if (JSON.stringify(store.game) === snapshot) store.markSaved();
    else { store.saved = snapshot; store.dirty = true; }
    toast(res.errors ? `Saved, with ${res.errors} error(s) to fix.` : 'Saved.', res.errors ? 'warn' : 'ok', 1800);
    return true;
  } catch (e) {
    toast(`Save failed: ${e.message}`, 'error', 5000);
    return false;
  } finally {
    saving = false;
    updateStatus();
  }
}

// ----------------------------------------------------------------- validation

const revalidate = debounce(() => {
  try {
    app.lastReport = validateGame(store.game);
  } catch (e) {
    console.error(e);
    app.lastReport = { errors: [{ path: '', msg: `Validator crashed: ${e.message}` }], warnings: [], stats: {} };
  }
  const { errors, warnings } = app.lastReport;
  els.problems.className = errors.length ? 'bad' : warnings.length ? 'warn' : 'good';
  els.problems.textContent = errors.length ? `⛔ ${errors.length}` : warnings.length ? `⚠ ${warnings.length}` : '✔ OK';
  els.problems.title = `${errors.length} error(s), ${warnings.length} warning(s)`;
  if (!els.drawer.hidden) renderProblems();
  view?.inst?.onReport?.();
  renderNav();
}, 400);

function renderProblems() {
  const r = app.lastReport;
  if (!r) return;
  const row = (p, kind) => h('li', { class: kind },
    h('a', { href: '#', onclick: (e) => { e.preventDefault(); if (p.nav) navigate(p.nav); } },
      h('span', { class: 'pk' }, kind === 'error' ? '⛔' : '⚠'), h('span', { class: 'pm' }, p.msg), h('small', { class: 'pp mono' }, p.path)));
  els.drawer.replaceChildren(
    h('div', { class: 'drawer-head' },
      h('b', {}, 'Problems'), ` ${r.errors.length} error(s), ${r.warnings.length} warning(s)`,
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'mini', onclick: () => toggleProblems(false) }, '✕')),
    r.errors.length || r.warnings.length
      ? h('ul', {}, r.errors.map((p) => row(p, 'error')), r.warnings.map((p) => row(p, 'warning')))
      : h('p', { class: 'hint' }, 'No problems found. Every reference resolves and every scene can be reached.'));
}

function toggleProblems(force) {
  els.drawer.hidden = force === undefined ? !els.drawer.hidden : !force;
  if (!els.drawer.hidden) renderProblems();
}

// ----------------------------------------------------------------- playtest

async function playtest(sceneId = null) {
  if (store.dirty && !(await save())) return;
  const url = `/play/${encodeURIComponent(gameId)}?debug=1&autostart=1${sceneId ? `&scene=${encodeURIComponent(sceneId)}` : ''}`;
  const frame = h('iframe', { src: url, title: 'Playtest', allow: 'autoplay' });
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape' && e.shiftKey) close(); };
  const back = h('div', { class: 'modal-back playtest' },
    h('div', { class: 'modal' },
      h('div', { class: 'modal-head' },
        h('b', {}, sceneId ? `▶ Testing from ${store.game.scenes[sceneId]?.name || sceneId}` : '▶ Playing from the start'),
        h('small', { class: 'hint' }, 'F3: walk areas & hotspots · Debug panel on the right · Shift+Esc closes'),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', onclick: () => { frame.src = url; } }, '↻ Restart'),
        h('a', { class: 'button', href: url.replace('autostart=1', 'autostart=0'), target: '_blank', rel: 'noopener' }, '↗ New tab'),
        h('button', { type: 'button', class: 'primary', onclick: close }, 'Close')),
      frame));
  document.body.append(back);
  document.addEventListener('keydown', onKey, true);
  frame.addEventListener('load', () => frame.contentWindow?.focus());
}

// ----------------------------------------------------------------- more menu

function openMore() {
  const close = () => back.remove();
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    try {
      const game = JSON.parse(await file.text());
      assertGameShape(game);
      game.id = gameId;
      store.game = game;
      store.commit(null);
      store.lastKey = null;
      remountAfterReplace();
      toast(`Imported ${file.name}. Save to keep it (Undo reverts).`, 'ok', 4000);
      close();
    } catch (e) {
      toast(`Import failed: ${e.message}`, 'error', 5000);
    }
  });
  const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back) close(); } },
    h('div', { class: 'modal small' },
      h('div', { class: 'modal-head' }, h('b', {}, 'Game file'), h('span', { class: 'spacer' }), h('button', { type: 'button', class: 'mini', onclick: close }, '✕')),
      h('div', { class: 'modal-body' },
        h('p', { class: 'hint' }, `The whole game is one JSON document: games/${gameId}/game.json. Every save also keeps a backup copy in .application/history.`),
        h('div', { class: 'stack' },
          h('button', {
            type: 'button',
            onclick: () => {
              const blob = new Blob([JSON.stringify(store.game, null, 2)], { type: 'application/json' });
              const a = h('a', { href: URL.createObjectURL(blob), download: `${gameId}.json` });
              document.body.append(a); a.click(); a.remove();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            },
          }, '⬇ Download game JSON'),
          h('button', { type: 'button', onclick: () => fileInput.click() }, '⬆ Import game JSON (replaces this game)'),
          fileInput,
          h('a', { class: 'button', href: `/play/${encodeURIComponent(gameId)}`, target: '_blank', rel: 'noopener' }, '↗ Open the player in a new tab'),
          h('a', { class: 'button', href: '/' }, '🏠 All games'),
          confirmButton('↩ Discard unsaved changes', async () => {
            const game = await api(`/api/games/${encodeURIComponent(gameId)}`);
            store.load(gameId, game);
            close();
            toast('Reloaded the saved version.', 'ok');
          }, { cls: 'danger' })))));
  document.body.append(back);
}

// ----------------------------------------------------------------- store events & keys

function remountAfterReplace() {
  const nav = view ? { view: view.kind, id: view.id, select: view.inst.getSelection?.() || undefined } : parseHash();
  const spec = VIEWS[nav.view];
  if (spec?.map && !store.game[spec.map]?.[nav.id]) navigate({ view: 'overview' }, { replace: true });
  else { mount(nav); renderNav(); }
}

store.on((type) => {
  if (type === 'replace' && view) remountAfterReplace();
  if (type === 'change') {
    view?.inst?.onModelChange?.();
    refreshNavSoon();
  }
  updateStatus();
  revalidate();
});

document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return;
  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); save(); return; }
  if (document.querySelector('.modal-back')) return;
  // inside a text field, let the browser undo the typing itself
  if ((k === 'z' || k === 'y') && isTyping() && document.activeElement.type !== 'checkbox') return;
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); store.undo(); }
  else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); store.redo(); }
});

window.addEventListener('beforeunload', (e) => {
  if (store.dirty) { e.preventDefault(); e.returnValue = ''; }
});

els.undo.addEventListener('click', () => store.undo());
els.redo.addEventListener('click', () => store.redo());
els.save.addEventListener('click', () => save());
els.play.addEventListener('click', () => playtest(view?.kind === 'scene' ? view.id : null));
els.problems.addEventListener('click', () => toggleProblems());
els.more.addEventListener('click', openMore);

// ----------------------------------------------------------------- boot

async function showPicker() {
  document.body.classList.add('picker');
  els.title.textContent = 'Choose a game';
  let games = [];
  try { games = await api('/api/games'); } catch (e) { toast(e.message, 'error'); }
  els.main.replaceChildren(h('div', { class: 'view' },
    h('h1', {}, 'Open a game'),
    games.length ? h('ul', { class: 'picker-list' }, games.map((g) => h('li', {}, h('a', { href: `/designer/${encodeURIComponent(g.id)}` }, h('b', {}, g.title || g.id), h('small', { class: 'mono' }, ` ${g.id}`))))) : h('p', {}, 'No games yet.'),
    h('p', {}, h('a', { href: '/' }, 'Create a new game on the home page →'))));
}

async function boot() {
  if (!gameId) { await showPicker(); return; }
  if (!ID_RE.test(gameId)) { els.main.textContent = 'Bad game id.'; return; }
  let game;
  try {
    game = await api(`/api/games/${encodeURIComponent(gameId)}`);
  } catch (e) {
    els.main.replaceChildren(h('div', { class: 'view' }, h('h1', {}, 'Could not open this game'), h('p', {}, e.message), h('p', {}, h('a', { href: '/' }, '← All games'))));
    return;
  }
  app.getImage = createImageCache(`/games/${encodeURIComponent(gameId)}/assets`);
  store.load(gameId, game);
  try { app.assets = (await api(`/api/games/${encodeURIComponent(gameId)}/assets`)).map((a) => a.name); } catch { app.assets = []; }
  const nav = parseHash();
  mount(nav);
  renderNav();
  updateStatus();
  revalidate.flush();
  window.scenewright = { store, app, navigate, save };
}

boot();

