// Non-scene editors: overview, dialogues, characters, items, variables, settings, assets.
//
// Every mount function has the signature
//   mountX({ main, side, id, nav, store, app }) -> { destroy(), focus?(nav), onModelChange?() }
// and re-renders its own panels after structural edits. Typing never re-renders.

import { h, confirmButton, toast } from './dom.js';
import * as F from './forms.js';
import {
  HAIR_STYLES, EXTRAS, OUTFITS, VAR_TYPES, LOCAL_ID_RE, DEFAULT_RESPONSES,
  defaultAppearance, uniqueId, uid, titleCase,
} from '../shared/schema.js';
import { renameRef, findUsages, computeMaxScore, collectScoreKeys, walkGame } from '../shared/walk.js';
import { drawActor, renderScene, SCREEN_W, SCREEN_H } from '../shared/render.js';

// ----------------------------------------------------------------- shared bits

function makeCtx(store, app, rerender, sceneId = null) {
  return {
    get game() { return store.game; },
    sceneId,
    commit: (k) => store.commit(k),
    rerender,
    get assets() { return app.assets; },
    navigate: app.navigate,
  };
}

/** Re-render a panel without losing its scroll position. */
function paint(el, kids) {
  const top = el.scrollTop;
  el.replaceChildren(...kids.flat(Infinity).filter(Boolean));
  el.scrollTop = top;
}

function navLabel(nav, game) {
  if (!nav) return '?';
  switch (nav.view) {
    case 'scene': {
      const sc = game.scenes?.[nav.id];
      const o = nav.select?.kind === 'object' ? (sc?.objects || []).find((x) => x.id === nav.select.id) : null;
      const e = nav.select?.kind === 'exit' ? (sc?.exits || []).find((x) => x.id === nav.select.id) : null;
      return `🎬 ${sc?.name || nav.id}${o ? ` › ${o.name || o.id}` : ''}${e ? ` › 🚪 ${e.name || e.id}` : ''}`;
    }
    case 'dialogue': return `💬 ${game.dialogues?.[nav.id]?.name || nav.id}${nav.node ? ` › ${nav.node}` : ''}`;
    case 'item': return `🎒 ${game.items?.[nav.id]?.name || nav.id}`;
    case 'character': return `🧑 ${game.characters?.[nav.id]?.name || nav.id}`;
    case 'settings': return '⚙️ Game settings';
    case 'variables': return '🔢 Variables';
    default: return nav.view;
  }
}

function usageList(title, uses, app, game, empty = 'Not referenced anywhere yet.') {
  const seen = new Set();
  const rows = [];
  for (const u of uses) {
    const key = JSON.stringify(u.nav);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(h('li', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); app.navigate(u.nav); } }, navLabel(u.nav, game))));
  }
  return h('section', { class: 'usage' }, h('h3', {}, title, h('span', { class: 'count' }, String(rows.length))),
    rows.length ? h('ul', {}, rows) : h('p', { class: 'hint' }, empty));
}

function sideHelp(title, ...paras) {
  return h('section', { class: 'side-help' }, h('h3', {}, title), paras.map((p) => h('p', { class: 'hint' }, p)));
}

// ----------------------------------------------------------------- overview

export function mountOverview({ main, side, store, app }) {
  let raf = 0;
  const thumbs = [];
  function render() {
    const g = store.game;
    const scenes = Object.entries(g.scenes || {});
    const stats = {
      scenes: scenes.length,
      objects: scenes.reduce((n, [, sc]) => n + (sc.objects || []).length, 0),
      items: Object.keys(g.items || {}).length,
      characters: Object.keys(g.characters || {}).length,
      dialogues: Object.keys(g.dialogues || {}).length,
      maxScore: computeMaxScore(g),
    };
    thumbs.length = 0;
    paint(main, [h('div', { class: 'view overview' },
      h('h1', {}, g.meta?.title || 'Untitled'),
      g.meta?.subtitle ? h('p', { class: 'subtitle' }, g.meta.subtitle) : null,
      h('div', { class: 'stat-row' },
        [['Scenes', stats.scenes], ['Objects', stats.objects], ['Items', stats.items],
          ['Characters', stats.characters], ['Dialogues', stats.dialogues], ['Max score', stats.maxScore]].map(([k, v]) => h('div', { class: 'stat' }, h('b', {}, String(v)), h('span', {}, k)))),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'primary', onclick: () => app.playtest() }, '▶ Play from the start'),
        h('button', { type: 'button', onclick: () => app.addScene() }, '＋ New scene'),
        h('button', { type: 'button', onclick: () => app.navigate({ view: 'settings' }) }, '⚙️ Game settings')),
      h('h2', {}, 'Scenes'),
      h('div', { class: 'scene-grid' }, scenes.map(([sid, sc]) => {
        const c = h('canvas', { width: SCREEN_W, height: SCREEN_H });
        thumbs.push({ c, sid });
        const exits = (sc.exits || []).map((e) => g.scenes[e.to]?.name || e.to);
        return h('a', { class: 'scene-card', href: `#scene/${encodeURIComponent(sid)}` },
          c,
          h('div', { class: 'scene-card-body' },
            h('b', {}, sc.name || sid, g.settings?.startScene === sid ? h('span', { class: 'tag' }, 'start') : null),
            h('small', {}, `${(sc.objects || []).length} objects · ${exits.length ? `exits to ${[...new Set(exits)].join(', ')}` : 'no exits'}`)));
      })),
      h('h2', {}, 'How it fits together'),
      h('ol', { class: 'howto' },
        h('li', {}, h('b', {}, 'Scenes'), ' are rooms: draw the background in 🎨 Art mode, then place objects, exits and the walk area in 🧭 Layout mode.'),
        h('li', {}, h('b', {}, 'Objects'), ' (props, hotspots and actors) carry ', h('b', {}, 'interactions'), ': a verb (Look, Use, Take, Talk, or Use with an item), optional conditions, and a list of actions.'),
        h('li', {}, h('b', {}, 'Variables'), ' remember progress (a door unlocked, a person met). Conditions read them, actions change them.'),
        h('li', {}, h('b', {}, 'Items'), ' go in the inventory. Use an item on an object by adding a "Use item on" interaction to the object.'),
        h('li', {}, h('b', {}, 'Dialogues'), ' are conversation trees of nodes, lines and choices, started by a "Start dialogue" action.'),
        h('li', {}, 'Press ', h('kbd', {}, 'Ctrl+S'), ' to save and ', h('b', {}, '▶ Test'), ' to play. In the player, F3 shows walk areas and hotspots.')),
    )]);
    paint(side, [
      h('section', { class: 'side-help' }, h('h3', {}, 'About'),
        F.field('Title', F.textInput(g.meta, 'title', makeCtx(store, app, render), { onInput: () => app.refreshNav() })),
        F.field('Description', F.textInput(g.meta, 'description', makeCtx(store, app, render), { multiline: true, rows: 5 }))),
      health,
    ]);
    renderHealth();
  }
  const health = h('section', { class: 'side-help' });
  function renderHealth() {
    const report = app.lastReport;
    health.replaceChildren(h('h3', {}, 'Health'), report
      ? h('p', {}, report.errors.length ? h('span', { class: 'bad' }, `⛔ ${report.errors.length} error(s)`) : h('span', { class: 'good' }, '✔ No errors'),
        ' · ', report.warnings.length ? h('span', { class: 'warn' }, `⚠ ${report.warnings.length} warning(s)`) : '0 warnings')
      : h('p', { class: 'hint' }, 'Checking…'),
    h('button', { type: 'button', onclick: () => app.openProblems() }, 'Show problems'));
  }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (Math.floor(t / 250) === Math.floor((t - 17) / 250)) return; // ~4 fps is plenty for thumbnails
    for (const { c, sid } of thumbs) {
      if (!store.game.scenes[sid]) continue;
      renderScene(c.getContext('2d'), store.game, sid, { time: t, getImage: app.getImage, isHidden: (o) => !!o.hidden });
    }
  }
  render();
  raf = requestAnimationFrame(frame);
  return { destroy: () => cancelAnimationFrame(raf), onModelChange: () => {}, onReport: renderHealth };
}

// ----------------------------------------------------------------- dialogues

export function mountDialogue({ main, side, id, nav, store, app }) {
  let focusNode = nav?.node || null;
  const ctx = makeCtx(store, app, () => render());
  const d = () => store.game.dialogues[id];

  function speakerOptions() {
    return [{ value: '', label: '(narrator)' }, ...Object.entries(store.game.characters || {}).map(([cid, c]) => ({ value: cid, label: c.name || cid }))];
  }
  function nodeOptions(emptyLabel) {
    return [{ value: '', label: emptyLabel }, ...Object.keys(d().nodes || {}).map((n) => ({ value: n, label: n }))];
  }

  /** Create a node; when `owner` is given, point owner[key] at it (a choice's goto or a node's next). */
  function addNode(owner = null, key = 'goto') {
    const dl = d();
    dl.nodes ||= {};
    const nid = uniqueId('node', (x) => x in dl.nodes);
    dl.nodes[nid] = { lines: [{ speaker: '', text: '' }] };
    if (owner) owner[key] = nid;
    F.setExpanded(dl.nodes[nid], true);
    focusNode = nid;
    store.commit(null);
    render();
    return nid;
  }

  function lineRows(node) {
    const lines = node.lines || [];
    return h('div', { class: 'lines' },
      lines.map((l, i) => h('div', { class: 'line-row' },
        F.selectInput(l, 'speaker', ctx, speakerOptions(), { rerender: false, onChange: () => {} }),
        F.textInput(l, 'text', ctx, { multiline: true, rows: 2, placeholder: 'What is said…' }),
        h('span', { class: 'tools' },
          h('button', { type: 'button', class: 'mini', disabled: i === 0, title: 'Move up', onclick: () => { [lines[i - 1], lines[i]] = [lines[i], lines[i - 1]]; store.commit(null); render(); } }, '↑'),
          h('button', { type: 'button', class: 'mini danger', title: 'Delete line', onclick: () => { lines.splice(i, 1); store.commit(null); render(); } }, '✕')))),
      h('button', {
        type: 'button', class: 'mini',
        onclick: () => {
          const last = lines[lines.length - 1];
          // alternate speakers by default: reply to whoever spoke last
          const chars = Object.keys(store.game.characters || {});
          const player = store.game.settings?.player;
          const npc = chars.find((c) => c !== player) || '';
          const speaker = !last ? npc : last.speaker === player ? (lines.find((x) => x.speaker && x.speaker !== player)?.speaker || npc) : player;
          (node.lines ||= lines).push({ speaker, text: '' });
          store.commit(null);
          render();
        },
      }, '＋ Line'));
  }

  function choiceCard(node, list, i) {
    const ch = list[i];
    const open = F.isExpanded(ch);
    const head = h('div', { class: 'card-head', onclick: () => { F.setExpanded(ch, !open); render(); } },
      h('span', { class: 'caret' }, open ? '▾' : '▸'),
      h('span', { class: 'badge g-choice' }, `${i + 1}`),
      h('span', { class: 'summary' }, ch.text || '(no text)'),
      ch.once ? h('span', { class: 'tag' }, 'once') : null,
      (ch.if || []).length ? h('span', { class: 'tag' }, `if ${(ch.if || []).length}`) : null,
      h('span', { class: 'goto' }, ch.goto ? `→ ${ch.goto}` : '→ end'),
      h('span', { class: 'tools' },
        h('button', { type: 'button', class: 'mini', disabled: i === 0, onclick: (e) => { e.stopPropagation(); [list[i - 1], list[i]] = [list[i], list[i - 1]]; store.commit(null); render(); } }, '↑'),
        h('button', { type: 'button', class: 'mini', disabled: i === list.length - 1, onclick: (e) => { e.stopPropagation(); [list[i + 1], list[i]] = [list[i], list[i + 1]]; store.commit(null); render(); } }, '↓'),
        h('button', { type: 'button', class: 'mini danger', onclick: (e) => { e.stopPropagation(); list.splice(i, 1); store.commit(null); render(); } }, '✕')));
    const card = h('div', { class: `card choice ${open ? 'open' : ''}` }, head);
    if (open) {
      const gotoSel = F.selectInput(ch, 'goto', ctx, nodeOptions('(end conversation)'), {});
      card.append(h('div', { class: 'card-body' },
        F.field('Choice text', F.textInput(ch, 'text', ctx, { onInput: (v) => { head.querySelector('.summary').textContent = v || '(no text)'; } })),
        F.row(
          F.field('Then go to', h('span', { class: 'inline' }, gotoSel,
            h('button', { type: 'button', class: 'mini', title: 'Create a new node and go there', onclick: () => addNode(ch) }, '＋ new node'),
            ch.goto && d().nodes[ch.goto] ? h('button', { type: 'button', class: 'mini', onclick: () => focus({ node: ch.goto }) }, 'open') : null)),
          F.field('Choice ID', F.textInput(ch, 'id', ctx), 'Used to remember once-only choices.')),
        h('div', { class: 'checks' },
          F.checkbox(ch, 'once', ctx, { label: 'Only offer once' }),
          F.checkbox(ch, 'say', ctx, { label: 'Player says the choice aloud', default: true, removeWhenDefault: true })),
        h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, 'Only show if all of'), F.conditionList(ch, 'if', ctx)),
        h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, 'When picked, do'), F.actionList(ch, 'actions', ctx))));
    }
    return card;
  }

  function nodeCard(nid, node) {
    const dl = d();
    const open = F.isExpanded(node) || focusNode === nid;
    if (focusNode === nid) F.setExpanded(node, true);
    const isStart = dl.start === nid;
    const firstLine = (node.lines || []).find((l) => l.text)?.text || '';
    const choices = node.choices || [];
    const head = h('div', { class: 'card-head node-head', onclick: () => { F.setExpanded(node, !open); if (open && focusNode === nid) focusNode = null; render(); } },
      h('span', { class: 'caret' }, open ? '▾' : '▸'),
      h('span', { class: 'node-id mono' }, nid),
      isStart ? h('span', { class: 'tag start' }, 'start') : null,
      h('span', { class: 'summary' }, firstLine ? `“${firstLine}”` : choices.length ? `${choices.length} choice(s)` : '(empty)'),
      h('span', { class: 'goto' }, choices.length ? `${choices.length} choices` : node.next ? `→ ${node.next}` : '→ end'));
    const card = h('div', { class: `card node ${open ? 'open' : ''} ${focusNode === nid ? 'focused' : ''}`, dataset: { node: nid } }, head);
    if (!open) return card;
    card.append(h('div', { class: 'card-body' },
      F.row(
        F.idField(nid, (nn) => {
          if (!renameRef(store.game, 'node', nid, nn, { dialogue: id })) return false;
          if (focusNode === nid) focusNode = nn;
          store.commit(null);
          render();
          return true;
        }),
        h('div', { class: 'checks' },
          isStart ? h('span', { class: 'hint' }, 'Conversation starts here.') : h('button', { type: 'button', class: 'mini', onclick: () => { dl.start = nid; store.commit(null); render(); } }, '⚑ Make start node'),
          confirmButton('🗑 Delete node', () => { delete dl.nodes[nid]; if (dl.start === nid) dl.start = Object.keys(dl.nodes)[0] || ''; store.commit(null); render(); }, { cls: 'mini danger' }))),
      h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, 'Lines'), lineRows(node)),
      h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, 'Then do'), F.actionList(node, 'actions', ctx)),
      h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, 'Player choices'),
        choices.length ? null : h('p', { class: 'hint' }, 'No choices: the conversation continues to the "Next" node, or ends.'),
        h('div', { class: 'clist' }, choices.map((_, i) => choiceCard(node, choices, i))),
        h('button', {
          type: 'button', class: 'mini',
          onclick: () => {
            const c = { id: uid('c'), text: '', once: false, goto: '' };
            (node.choices ||= []).push(c);
            F.setExpanded(c, true);
            store.commit(null);
            render();
          },
        }, '＋ Choice')),
      choices.length ? null : F.field('Next node', h('span', { class: 'inline' }, F.selectInput(node, 'next', ctx, nodeOptions('(end conversation)'), { optional: true }),
        h('button', { type: 'button', class: 'mini', onclick: () => addNode(node, 'next') }, '＋ new node'))),
    ));
    return card;
  }

  function render() {
    const dl = d();
    if (!dl) { app.navigate({ view: 'overview' }); return; }
    dl.nodes ||= {};
    paint(main, [h('div', { class: 'view' },
      h('h1', {}, '💬 ', dl.name || id),
      F.row(
        F.idField(id, (nid) => {
          if (!renameRef(store.game, 'dialogue', id, nid)) return false;
          store.commit(null);
          app.navigate({ view: 'dialogue', id: nid });
          return true;
        }),
        F.field('Name', F.textInput(dl, 'name', ctx, { onInput: () => app.refreshNav() })),
        F.field('Start node', F.selectInput(dl, 'start', ctx, Object.keys(dl.nodes).map((n) => ({ value: n, label: n }))))),
      h('div', { class: 'nodes' }, Object.entries(dl.nodes).map(([nid, n]) => nodeCard(nid, n))),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', onclick: () => addNode() }, '＋ Add node'),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', onclick: () => app.duplicateEntity('dialogues', id) }, '⧉ Duplicate dialogue'),
        confirmButton('🗑 Delete dialogue', () => app.deleteEntity('dialogues', id))),
    )]);
    renderSide();
  }

  function renderSide() {
    const dl = d();
    const flow = Object.entries(dl.nodes || {}).map(([nid, n]) => {
      const targets = (n.choices || []).length ? (n.choices || []).map((c) => c.goto || 'end') : [n.next || 'end'];
      return h('li', { class: focusNode === nid ? 'active' : '' },
        h('a', { href: '#', onclick: (e) => { e.preventDefault(); focus({ node: nid }); } }, nid),
        dl.start === nid ? h('span', { class: 'tag start' }, 'start') : null,
        h('span', { class: 'arrows' }, ' → ', [...new Set(targets)].map((t, i) => [i ? ', ' : '', t === 'end' ? h('i', {}, 'end') : !dl.nodes[t] ? h('span', { class: 'bad' }, `${t}?`) : t])));
    });
    paint(side, [
      h('section', { class: 'usage' }, h('h3', {}, 'Flow'), h('ul', { class: 'flow' }, flow)),
      usageList('Started by', findUsages(store.game, 'dialogue', id), app, store.game, 'Nothing starts this dialogue yet. Add a "Start dialogue" action to a Talk interaction.'),
      sideHelp('Tips',
        'Each node shows its lines, runs its actions, then offers the choices whose conditions pass. With no choices it moves to "Next".',
        'A choice that goes nowhere ends the conversation. Mark questions "Only offer once" so the menu shrinks as the player asks them.'),
    ]);
  }

  function focus(n) {
    if (n?.node && d()?.nodes?.[n.node]) {
      focusNode = n.node;
      F.setExpanded(d().nodes[n.node], true);
      render();
      main.querySelector(`[data-node="${CSS.escape(n.node)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  render();
  if (focusNode) setTimeout(() => focus({ node: focusNode }), 0);
  return { destroy() {}, focus, onModelChange: () => renderSide() };
}

// ----------------------------------------------------------------- characters

export function mountCharacter({ main, side, id, store, app }) {
  let raf = 0;
  let talking = false;
  const preview = h('canvas', { class: 'char-preview', width: 104, height: 50 });
  const pctx = preview.getContext('2d');
  const ctx = makeCtx(store, app, () => render());
  const ch = () => store.game.characters[id];

  function render() {
    const c = ch();
    if (!c) { app.navigate({ view: 'overview' }); return; }
    c.appearance ||= defaultAppearance();
    const a = c.appearance;
    a.extras ||= [];
    const isPlayer = store.game.settings?.player === id;
    paint(main, [h('div', { class: 'view' },
      h('h1', {}, '🧑 ', c.name || id, isPlayer ? h('span', { class: 'tag start' }, 'player') : null),
      h('div', { class: 'char-layout' },
        h('div', { class: 'char-form' },
          F.idField(id, (nid) => {
            if (!renameRef(store.game, 'character', id, nid)) return false;
            store.commit(null);
            app.navigate({ view: 'character', id: nid });
            return true;
          }),
          F.row(F.field('Name', F.textInput(c, 'name', ctx, { onInput: () => app.refreshNav() })),
            F.field('Speech colour', F.colorInput(c, 'color', ctx))),
          F.section('Appearance',
            F.row(F.field('Skin', F.colorInput(a, 'skin', ctx)), F.field('Hair', F.colorInput(a, 'hair', ctx))),
            F.field('Hair style', h('div', { class: 'seg' }, HAIR_STYLES.map((s) => h('button', {
              type: 'button', class: (a.hairStyle || 'short') === s ? 'on' : '',
              onclick: () => { a.hairStyle = s; store.commit(null); render(); },
            }, s)))),
            F.field('Outfit', h('div', { class: 'seg' }, OUTFITS.map((s) => h('button', {
              type: 'button', class: (a.outfit || 'sweater') === s ? 'on' : '',
              onclick: () => { a.outfit = s; store.commit(null); render(); },
            }, s)))),
            F.row(F.field(a.outfit === 'jacket' ? 'Shirt (under the jacket)' : 'Top', F.colorInput(a, 'shirt', ctx)),
              a.outfit === 'jacket' ? F.field('Jacket', F.colorInput(a, 'jacket', ctx, { fallback: '#3d4452', optional: true })) : null),
            F.row(F.field('Trousers', F.colorInput(a, 'pants', ctx)), F.field('Shoes', F.colorInput(a, 'shoes', ctx))),
            F.field('Extras', h('div', { class: 'checks' }, EXTRAS.map((x) => h('label', { class: 'check' },
              h('input', {
                type: 'checkbox', checked: a.extras.includes(x),
                onchange: (e) => { a.extras = e.target.checked ? [...a.extras, x] : a.extras.filter((y) => y !== x); store.commit(null); },
              }), x)))),
            h('button', {
              type: 'button', class: 'mini', title: 'Random look',
              onclick: () => {
                const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
                Object.assign(a, {
                  skin: pick(['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#5c3a21']),
                  hair: pick(['#1b1b1b', '#3b2a1a', '#a0522d', '#d4a017', '#b22222', '#7f7f7f', '#f5f5f5', '#6a0dad']),
                  hairStyle: pick(HAIR_STYLES),
                  outfit: pick(OUTFITS),
                  jacket: pick(['#2d2a3e', '#3d4452', '#4a3b2a', '#1f3b57', '#5a2a2a']),
                  shirt: hslHex(Math.floor(Math.random() * 360), 0.55, 0.45),
                  pants: pick(['#222222', '#2b2b3a', '#3a3a5a', '#4a3b2a', '#1f3b57']),
                  extras: EXTRAS.filter(() => Math.random() < 0.18),
                });
                store.commit(null);
                render();
              },
            }, '🎲 Randomise')),
          F.section('Character',
            F.row(
              isPlayer ? h('span', { class: 'hint' }, 'This is the player character.') : h('button', { type: 'button', onclick: () => { store.game.settings.player = id; store.commit(null); render(); } }, '🎮 Make this the player'),
              h('button', { type: 'button', onclick: () => app.duplicateEntity('characters', id) }, '⧉ Duplicate'),
              isPlayer ? null : confirmButton('🗑 Delete', () => app.deleteEntity('characters', id))))),
        h('div', { class: 'char-side' },
          preview,
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: talking, onchange: (e) => { talking = e.target.checked; } }), 'Talking'),
          h('p', { class: 'hint' }, 'Sprites are drawn from these settings at 16×40 pixels, so any colour works.'))),
    )]);
    renderSide();
  }

  function renderSide() {
    const g = store.game;
    const placed = [];
    for (const [sid, sc] of Object.entries(g.scenes || {})) {
      for (const o of sc.objects || []) if (o.kind === 'actor' && o.character === id) placed.push({ nav: { view: 'scene', id: sid, select: { kind: 'object', id: o.id } } });
    }
    const lines = [];
    for (const [did, dl] of Object.entries(g.dialogues || {})) {
      for (const [nid, n] of Object.entries(dl.nodes || {})) if ((n.lines || []).some((l) => l.speaker === id)) lines.push({ nav: { view: 'dialogue', id: did, node: nid } });
    }
    paint(side, [
      usageList('Placed in scenes', placed, app, g, 'Not placed in any scene. Add an Actor in a scene\'s Layout mode.'),
      usageList('Speaks in dialogue', lines, app, g, 'No dialogue lines yet.'),
      usageList('Used by actions', findUsages(g, 'character', id), app, g, 'No actions mention this character.'),
    ]);
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const c = ch();
    if (!c) return;
    pctx.clearRect(0, 0, preview.width, preview.height);
    const fi = [1, 0, 2, 0][Math.floor(t / 160) % 4];
    ['down', 'left', 'up', 'right'].forEach((dir, i) => {
      drawActor(pctx, c.appearance, 13 + i * 26, 46, 1, dir, fi, talking && Math.floor(t / 140) % 2 === 0);
    });
  }

  render();
  raf = requestAnimationFrame(frame);
  return { destroy: () => cancelAnimationFrame(raf), onModelChange: () => renderSide() };
}

function hslHex(hue, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + hue / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// ----------------------------------------------------------------- items

const EMOJI = ['📦', '🔑', '🗝️', '💳', '🪪', '☕', '🍵', '🫘', '📝', '🎫', '💾', '🖥️', '💻', '📱', '🔌', '🔋', '🧰', '🔧', '🪛', '📎', '📄', '📋', '🦆', '🍕', '🥪', '🍩', '🧯', '🔦', '📡', '🗂️', '🔒', '💡'];

export function mountItem({ main, side, id, store, app }) {
  const ctx = makeCtx(store, app, () => render());
  const it = () => store.game.items[id];

  function render() {
    const item = it();
    if (!item) { app.navigate({ view: 'overview' }); return; }
    const iconPreview = h('span', { class: 'icon-preview' });
    const showIcon = () => {
      iconPreview.replaceChildren(/\.(png|jpe?g|gif|webp)$/i.test(item.icon || '')
        ? h('img', { src: `/games/${store.gameId}/assets/${encodeURIComponent(item.icon)}`, alt: '' })
        : (item.icon || '📦'));
    };
    showIcon();
    const iconInput = F.textInput(item, 'icon', ctx, { placeholder: 'emoji or asset file', onInput: showIcon });
    paint(main, [h('div', { class: 'view' },
      h('h1', {}, '🎒 ', item.name || id),
      F.idField(id, (nid) => {
        if (!renameRef(store.game, 'item', id, nid)) return false;
        store.commit(null);
        app.navigate({ view: 'item', id: nid });
        return true;
      }),
      F.row(F.field('Name', F.textInput(item, 'name', ctx, { onInput: () => app.refreshNav() })),
        F.field('Parser aliases', F.listInput(item, 'aliases', ctx, 'e.g. key, keycard'))),
      F.field('Icon', h('div', { class: 'icon-edit' }, iconPreview, iconInput,
        app.assets.length ? h('select', {
          onchange: (e) => { if (e.target.value) { item.icon = e.target.value; iconInput.value = item.icon; showIcon(); store.commit(null); } e.target.value = ''; },
        }, h('option', { value: '' }, 'Use an image…'), app.assets.map((a) => h('option', { value: a }, a))) : null)),
      h('div', { class: 'emoji-pick' }, EMOJI.map((e) => h('button', { type: 'button', onclick: () => { item.icon = e; iconInput.value = e; showIcon(); store.commit(null); } }, e))),
      F.field('Description', F.textInput(item, 'description', ctx, { multiline: true, rows: 3 }), 'Shown when the player looks at the item in the inventory.'),
      F.section('Interactions',
        h('p', { class: 'hint' }, 'Item interactions run when the player uses the inventory: "Look" overrides the description, "Use" acts on the item itself, and "Use item on" with another item combines the two (either order works).'),
        F.interactionList(item, 'interactions', ctx)),
      h('div', { class: 'row-actions' },
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', onclick: () => app.duplicateEntity('items', id) }, '⧉ Duplicate item'),
        confirmButton('🗑 Delete item', () => app.deleteEntity('items', id))),
    )]);
    renderSide();
  }

  function renderSide() {
    const g = store.game;
    const uses = findUsages(g, 'item', id);
    paint(side, [
      usageList('Referenced by', uses, app, g, 'Nothing gives this item yet. Add a "Give item" action to an interaction, or to Game settings › On start.'),
      sideHelp('Starting inventory', 'The inventory starts empty. To start with an item, add a "Give item" action to Game settings › On start.'),
    ]);
  }

  render();
  return { destroy() {}, onModelChange: () => renderSide() };
}

// ----------------------------------------------------------------- variables

export function mountVariables({ main, side, store, app }) {
  const ctx = makeCtx(store, app, () => render());
  let filter = '';

  function usedVars() {
    const counts = new Map();
    const bump = (k) => k && counts.set(k, (counts.get(k) || 0) + 1);
    const g = store.game;
    // One pass over the whole document rather than findUsages per variable.
    const visit = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(visit); return; }
      if ((o.type === 'var' || o.type === 'setVar' || o.type === 'addVar') && typeof o.key === 'string') bump(o.key);
      for (const v of Object.values(o)) if (v && typeof v === 'object') visit(v);
    };
    visit(g.scenes); visit(g.items); visit(g.dialogues); visit(g.settings?.onStart);
    for (const hud of g.settings?.hud || []) bump(hud.var);
    return counts;
  }

  function render() {
    const g = store.game;
    g.variables ||= {};
    const counts = usedVars();
    const undeclared = [...counts.keys()].filter((k) => !(k in g.variables));
    const rows = Object.entries(g.variables).filter(([k, v]) => !filter || k.toLowerCase().includes(filter) || (v.description || '').toLowerCase().includes(filter));
    const filterInput = h('input', { type: 'search', placeholder: 'Filter…', value: filter });
    filterInput.addEventListener('input', () => { filter = filterInput.value.trim().toLowerCase(); render(); filterInput.focus(); });
    paint(main, [h('div', { class: 'view' },
      h('h1', {}, '🔢 Variables'),
      h('p', { class: 'hint' }, 'Variables remember what has happened. Conditions read them; "Set variable" and "Add to variable" actions change them. Text can include a value with {var:name}.'),
      h('div', { class: 'row-actions' }, filterInput, h('span', { class: 'spacer' }),
        h('button', {
          type: 'button', class: 'primary',
          onclick: () => {
            const k = uniqueId('newFlag', (x) => x in g.variables);
            g.variables[k] = { type: 'bool', initial: false, description: '' };
            store.commit(null);
            filter = '';
            render();
            main.querySelector(`[data-var="${CSS.escape(k)}"] input`)?.focus();
          },
        }, '＋ Add variable')),
      h('table', { class: 'vars' },
        h('thead', {}, h('tr', {}, ['Name', 'Type', 'Starts as', 'Description', 'Uses', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, rows.map(([k, v]) => {
          const nameInput = h('input', { type: 'text', value: k, class: 'mono', spellcheck: 'false' });
          nameInput.addEventListener('change', () => {
            const nk = nameInput.value.trim();
            if (nk === k) return;
            if (!LOCAL_ID_RE.test(nk) || !renameRef(store.game, 'var', k, nk)) { toast(`Can't rename to "${nk}".`, 'error'); nameInput.value = k; return; }
            store.commit(null);
            render();
          });
          const typeSel = h('select', {
            onchange: (e) => {
              v.type = e.target.value;
              v.initial = v.type === 'number' ? Number(v.initial) || 0 : v.type === 'text' ? String(v.initial ?? '') : !!v.initial && v.initial !== 'false';
              store.commit(null);
              render();
            },
          }, VAR_TYPES.map((t) => h('option', { value: t, selected: (v.type || 'bool') === t }, t)));
          let initial;
          if ((v.type || 'bool') === 'bool') initial = F.checkbox(v, 'initial', ctx, { label: 'true' });
          else if (v.type === 'number') initial = F.numberInput(v, 'initial', ctx);
          else initial = F.textInput(v, 'initial', ctx);
          const n = counts.get(k) || 0;
          return h('tr', { dataset: { var: k } },
            h('td', {}, nameInput), h('td', {}, typeSel), h('td', {}, initial),
            h('td', {}, F.textInput(v, 'description', ctx, { placeholder: 'What it means' })),
            h('td', { class: n ? '' : 'muted' }, String(n)),
            h('td', {}, h('button', { type: 'button', class: 'mini danger', title: n ? `Used ${n} time(s)` : 'Delete', onclick: () => { delete g.variables[k]; store.commit(null); render(); if (n) toast(`"${k}" is still used ${n} time(s); it now starts out empty.`, 'warn', 4000); } }, '✕')));
        }))),
      undeclared.length ? F.section('Used but not declared',
        h('p', { class: 'hint' }, 'These start out empty. Declare them to give them a type and starting value.'),
        h('div', { class: 'chips' }, undeclared.map((k) => h('button', {
          type: 'button',
          onclick: () => { g.variables[k] = { type: 'bool', initial: false, description: '' }; store.commit(null); render(); },
        }, `＋ ${k}`)))) : null,
    )]);
    paint(side, [sideHelp('Tips',
      'Use bool for yes/no flags (doorOpen), number for counters (coffeesDrunk) and text for things shown on screen (Game settings › HUD).',
      'Renaming a variable here updates every condition and action that uses it.')]);
  }

  render();
  return { destroy() {}, onModelChange: () => {} };
}

// ----------------------------------------------------------------- settings

export function mountSettings({ main, side, store, app }) {
  const ctx = makeCtx(store, app, () => render());

  function render() {
    const g = store.game;
    g.meta ||= {};
    g.settings ||= {};
    g.defaults ||= {};
    g.meta.ranks ||= [];
    g.settings.hud ||= [];
    const ranks = g.meta.ranks;
    const hud = g.settings.hud;
    const maxScore = computeMaxScore(g);
    const keys = collectScoreKeys(g);
    paint(main, [h('div', { class: 'view' },
      h('h1', {}, '⚙️ Game settings'),
      F.section('Title screen',
        F.row(F.field('Title', F.textInput(g.meta, 'title', ctx, { onInput: () => app.refreshNav() })), F.field('Subtitle', F.textInput(g.meta, 'subtitle', ctx))),
        F.field('Author', F.textInput(g.meta, 'author', ctx)),
        F.field('Description', F.textInput(g.meta, 'description', ctx, { multiline: true, rows: 3 }), 'Shown on the title screen and the games list.')),
      F.section('Start',
        F.row(
          F.field('Start scene', F.selectInput(g.settings, 'startScene', ctx, Object.entries(g.scenes).map(([sid, s]) => ({ value: sid, label: s.name || sid })))),
          F.field('Player character', F.selectInput(g.settings, 'player', ctx, Object.entries(g.characters || {}).map(([cid, c]) => ({ value: cid, label: c.name || cid })))),
          F.field('Walk speed', F.numberInput(g.settings, 'walkSpeed', ctx, { min: 10, max: 300 }), 'pixels per second')),
        h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, 'On start (intro)'),
          h('p', { class: 'hint' }, 'Runs once when a new game begins, before the start scene\'s own enter actions. Give starting items here.'),
          F.actionList(g.settings, 'onStart', ctx))),
      F.section('Score & ranks',
        h('p', {}, 'Maximum score: ', h('b', {}, String(maxScore)), ` from ${keys.keys.size} award(s). Each "Award points" action counts once.`),
        F.field('Override maximum', F.numberInput(g.meta, 'maxScore', ctx, { min: 0 }), '0 = work it out automatically'),
        keys.conflicts.length ? h('p', { class: 'hint warn' }, `${keys.conflicts.length} score key(s) are reused with different points.`) : null,
        h('table', { class: 'ranks' },
          h('thead', {}, h('tr', {}, h('th', {}, 'From %'), h('th', {}, 'Rank title'), h('th', {}))),
          h('tbody', {}, ranks.map((r, i) => h('tr', {},
            h('td', {}, F.numberInput(r, 'min', ctx, { min: 0, max: 100 })),
            h('td', {}, F.textInput(r, 'title', ctx)),
            h('td', {}, h('button', { type: 'button', class: 'mini danger', onclick: () => { ranks.splice(i, 1); store.commit(null); render(); } }, '✕')))))),
        h('button', { type: 'button', class: 'mini', onclick: () => { ranks.push({ min: 100, title: 'New rank' }); store.commit(null); render(); } }, '＋ Rank')),
      F.section('Status bar (HUD)',
        h('p', { class: 'hint' }, 'Show variables next to the score, e.g. "Checkout: DOWN".'),
        hud.map((entry, i) => F.row(
          F.field('Label', F.textInput(entry, 'label', ctx)),
          F.field('Variable', F.varInput(entry, 'var', ctx)),
          h('button', { type: 'button', class: 'mini danger', onclick: () => { hud.splice(i, 1); store.commit(null); render(); } }, '✕'))),
        h('button', { type: 'button', class: 'mini', onclick: () => { hud.push({ label: 'Status', var: '' }); store.commit(null); render(); } }, '＋ HUD entry')),
      F.section('Default responses',
        h('p', { class: 'hint' }, 'Used when nothing matches. {name} is replaced by the object\'s name.'),
        Object.keys(DEFAULT_RESPONSES).map((k) => F.field({
          look: 'Look (no match)', lookScene: 'Look at the room', take: 'Take (no match)', use: 'Use (no match)',
          useItem: 'Use item (no match)', talk: 'Talk (no match)', blocked: 'Exit blocked',
        }[k] || titleCase(k), F.textInput(g.defaults, k, ctx, { placeholder: DEFAULT_RESPONSES[k], optional: true })))),
    )]);
    const awards = scoreRows(g);
    paint(side, [
      h('section', { class: 'usage' }, h('h3', {}, 'Score awards', h('span', { class: 'count' }, String(awards.length))),
        awards.length
          ? h('ul', {}, awards.map((r) => h('li', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); app.navigate(r.nav); } }, `+${r.points} · ${navLabel(r.nav, g)}`))))
          : h('p', { class: 'hint' }, 'No "Award points" actions yet.')),
    ]);
  }

  render();
  return { destroy() {}, onModelChange: () => {} };
}

function scoreRows(game) {
  const out = [];
  const seen = new Set();
  walkGame(game, {
    action(a, ctx) {
      if (a.type !== 'score' || seen.has(a.key)) return;
      seen.add(a.key);
      out.push({ points: Number(a.points) || 0, nav: ctx.nav });
    },
  });
  return out;
}

// ----------------------------------------------------------------- assets

export function mountAssets({ main, side, store, app }) {
  let list = [];
  let busy = false;

  async function load() {
    try {
      list = await app.api(`/api/games/${store.gameId}/assets`);
      app.assets = list.map((a) => a.name);
    } catch (e) {
      toast(`Could not list assets: ${e.message}`, 'error');
    }
    render();
  }

  function usesOf(name) {
    const out = [];
    const g = store.game;
    const scanShapes = (shapes, nav) => { for (const s of shapes || []) if (s.type === 'image' && s.src === name) out.push({ nav }); };
    for (const [sid, sc] of Object.entries(g.scenes || {})) {
      scanShapes(sc.background, { view: 'scene', id: sid });
      for (const o of sc.objects || []) scanShapes(o.art, { view: 'scene', id: sid, select: { kind: 'object', id: o.id } });
    }
    for (const [iid, it] of Object.entries(g.items || {})) if (it.icon === name) out.push({ nav: { view: 'item', id: iid } });
    return out;
  }

  async function upload(files) {
    if (busy) return;
    busy = true;
    for (const file of files) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) { toast(`${file.name}: only PNG, JPEG, GIF or WebP.`, 'error'); continue; }
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[file.type];
      const base = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 60) || 'image';
      const name = `${base}.${ext}`;
      try {
        const res = await fetch(`/api/games/${store.gameId}/assets/${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
        toast(`Uploaded ${name}`, 'ok');
      } catch (e) {
        toast(`${file.name}: ${e.message}`, 'error');
      }
    }
    busy = false;
    await load();
  }

  function render() {
    const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', multiple: true, hidden: true, onchange: (e) => upload([...e.target.files]) });
    const drop = h('div', { class: 'dropzone', onclick: () => input.click() }, input, '⬆ Drop images here or click to upload', h('small', {}, 'PNG, JPEG, GIF or WebP, up to 8 MB. Use them in Image shapes or as item icons.'));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); upload([...e.dataTransfer.files]); });
    paint(main, [h('div', { class: 'view' },
      h('h1', {}, '🖼 Assets'),
      h('p', { class: 'hint' }, 'Everything in Scenewright can be drawn with shapes, but you can also bring in pixel art. Images are drawn with crisp, unsmoothed pixels at 320×200.'),
      drop,
      list.length ? h('div', { class: 'asset-grid' }, list.map((a) => {
        const uses = usesOf(a.name);
        return h('div', { class: 'asset' },
          h('div', { class: 'thumb' }, h('img', { src: `${a.url}?v=${a.size}`, alt: a.name })),
          h('b', { class: 'mono' }, a.name),
          h('small', {}, `${(a.size / 1024).toFixed(1)} KB · ${uses.length ? `used ${uses.length}×` : 'unused'}`),
          uses.length ? h('ul', { class: 'mini-uses' }, uses.slice(0, 4).map((u) => h('li', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); app.navigate(u.nav); } }, navLabel(u.nav, store.game))))) : null,
          confirmButton('Delete', async () => {
            try {
              await app.api(`/api/games/${store.gameId}/assets/${encodeURIComponent(a.name)}`, { method: 'DELETE' });
              toast(`Deleted ${a.name}`, 'ok');
            } catch (e) { toast(e.message, 'error'); }
            load();
          }, { cls: 'mini danger' }));
      })) : h('p', { class: 'hint' }, 'No images yet.'),
    )]);
    paint(side, [sideHelp('Using images',
      'In a scene\'s 🎨 Art mode pick the 🖼 Image tool, drag a box, then choose the file in the inspector.',
      'For an item icon, open the item and choose "Use an image…".')]);
  }

  render();
  load();
  return { destroy() {}, onModelChange: () => {} };
}

