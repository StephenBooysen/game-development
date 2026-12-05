// Traversal of every action / condition / interaction in a game document,
// plus the reference renamer and score accounting built on top of it.

import { ACTIONS, CONDITIONS } from './schema.js';

/**
 * Visit everything that carries behaviour. Visitor callbacks (all optional):
 *   action(a, ctx)  condition(c, ctx)  interaction(it, ctx)
 * ctx = { path, scene, nav } where `scene` is the scene that object references
 * resolve against (null in global contexts such as item interactions) and
 * `nav` tells the Designer where to jump to show the owner.
 */
export function walkGame(game, v = {}) {
  const visitConds = (list, ctx) => {
    if (!Array.isArray(list)) return;
    list.forEach((c, i) => {
      if (!c || typeof c !== 'object') return;
      const cc = { ...ctx, path: `${ctx.path}[${i}]` };
      v.condition?.(c, cc);
      if (c.type === 'any') visitConds(c.conditions, { ...cc, path: `${cc.path}.conditions` });
    });
  };
  const visitActions = (list, ctx) => {
    if (!Array.isArray(list)) return;
    list.forEach((a, i) => {
      if (!a || typeof a !== 'object') return;
      const ac = { ...ctx, path: `${ctx.path}[${i}]` };
      v.action?.(a, ac);
      const spec = ACTIONS[a.type];
      if (!spec) return;
      for (const f of spec.fields) {
        if (f.type === 'actions') visitActions(a[f.key], { ...ac, path: `${ac.path}.${f.key}` });
        else if (f.type === 'conditions') visitConds(a[f.key], { ...ac, path: `${ac.path}.${f.key}` });
      }
    });
  };
  const visitInteractions = (list, ctx) => {
    if (!Array.isArray(list)) return;
    list.forEach((it, i) => {
      if (!it || typeof it !== 'object') return;
      const ic = { ...ctx, path: `${ctx.path}[${i}]` };
      v.interaction?.(it, ic);
      visitConds(it.if, { ...ic, path: `${ic.path}.if` });
      visitActions(it.actions, { ...ic, path: `${ic.path}.actions` });
    });
  };

  visitActions(game.settings?.onStart, { path: 'settings.onStart', scene: null, nav: { view: 'settings' } });

  for (const [sid, sc] of Object.entries(game.scenes || {})) {
    if (!sc) continue;
    const nav = { view: 'scene', id: sid };
    visitActions(sc.onFirstEnter, { path: `scenes.${sid}.onFirstEnter`, scene: sid, nav });
    visitActions(sc.onEnter, { path: `scenes.${sid}.onEnter`, scene: sid, nav });
    for (const o of sc.objects || []) {
      visitInteractions(o.interactions, {
        path: `scenes.${sid}.objects.${o.id}.interactions`, scene: sid,
        nav: { ...nav, select: { kind: 'object', id: o.id } },
      });
    }
    for (const e of sc.exits || []) {
      const enav = { ...nav, select: { kind: 'exit', id: e.id } };
      visitConds(e.if, { path: `scenes.${sid}.exits.${e.id}.if`, scene: sid, nav: enav });
      visitActions(e.blocked, { path: `scenes.${sid}.exits.${e.id}.blocked`, scene: sid, nav: enav });
    }
  }

  for (const [iid, it] of Object.entries(game.items || {})) {
    visitInteractions(it?.interactions, { path: `items.${iid}.interactions`, scene: null, nav: { view: 'item', id: iid } });
  }

  for (const [did, d] of Object.entries(game.dialogues || {})) {
    for (const [nid, n] of Object.entries(d?.nodes || {})) {
      const nav = { view: 'dialogue', id: did, node: nid };
      const base = `dialogues.${did}.nodes.${nid}`;
      visitActions(n.actions, { path: `${base}.actions`, scene: null, nav });
      (n.choices || []).forEach((ch, ci) => {
        visitConds(ch.if, { path: `${base}.choices[${ci}].if`, scene: null, nav });
        visitActions(ch.actions, { path: `${base}.choices[${ci}].actions`, scene: null, nav });
      });
    }
  }
}

/** Every score key with its points, plus keys reused with different points. */
export function collectScoreKeys(game) {
  const keys = new Map();
  const conflicts = [];
  walkGame(game, {
    action(a, ctx) {
      if (a.type !== 'score' || !a.key) return;
      const pts = Number(a.points) || 0;
      if (keys.has(a.key) && keys.get(a.key) !== pts) conflicts.push({ key: a.key, path: ctx.path, nav: ctx.nav });
      if (!keys.has(a.key)) keys.set(a.key, pts);
    },
  });
  return { keys, conflicts };
}

export function computeMaxScore(game) {
  const explicit = Number(game?.meta?.maxScore) || 0;
  if (explicit > 0) return explicit;
  let total = 0;
  for (const pts of collectScoreKeys(game).keys.values()) total += Math.max(0, pts);
  return total;
}

function renameKey(map, oldId, newId) {
  if (!map || !(oldId in map) || newId in map) return false;
  const entries = Object.entries(map);
  for (const k of Object.keys(map)) delete map[k];
  for (const [k, val] of entries) map[k === oldId ? newId : k] = val;
  return true;
}

const SIMPLE_FIELD_TYPES = {
  scene: ['scene'],
  item: ['item', 'itemOrAny'],
  character: ['speaker', 'character'],
  dialogue: ['dialogue'],
  var: ['var'],
};

/**
 * Rename an id and rewrite every reference to it.
 *   kind: scene | item | character | dialogue | var | object | node
 *   scope: { scene } for objects, { dialogue } for nodes
 * Returns false if the new id is taken (nothing changes).
 */
export function renameRef(game, kind, oldId, newId, scope = {}) {
  if (!newId || oldId === newId) return false;

  switch (kind) {
    case 'scene':
      if (!renameKey(game.scenes, oldId, newId)) return false;
      if (game.settings?.startScene === oldId) game.settings.startScene = newId;
      for (const sc of Object.values(game.scenes)) for (const e of sc.exits || []) if (e.to === oldId) e.to = newId;
      break;
    case 'item':
      if (!renameKey(game.items, oldId, newId)) return false;
      break;
    case 'character':
      if (!renameKey(game.characters, oldId, newId)) return false;
      if (game.settings?.player === oldId) game.settings.player = newId;
      for (const sc of Object.values(game.scenes || {})) {
        for (const o of sc.objects || []) if (o.character === oldId) o.character = newId;
      }
      for (const d of Object.values(game.dialogues || {})) {
        for (const n of Object.values(d.nodes || {})) for (const l of n.lines || []) if (l.speaker === oldId) l.speaker = newId;
      }
      break;
    case 'dialogue':
      if (!renameKey(game.dialogues, oldId, newId)) return false;
      break;
    case 'var':
      if (!renameKey(game.variables, oldId, newId)) {
        // Undeclared variables can still be renamed in place.
        if (game.variables && newId in game.variables) return false;
      }
      for (const h of game.settings?.hud || []) if (h.var === oldId) h.var = newId;
      break;
    case 'object': {
      const sc = game.scenes?.[scope.scene];
      if (!sc) return false;
      if ((sc.objects || []).some((o) => o.id === newId)) return false;
      const obj = (sc.objects || []).find((o) => o.id === oldId);
      if (!obj) return false;
      obj.id = newId;
      break;
    }
    case 'node': {
      const d = game.dialogues?.[scope.dialogue];
      if (!d || !renameKey(d.nodes, oldId, newId)) return false;
      if (d.start === oldId) d.start = newId;
      for (const n of Object.values(d.nodes)) {
        if (n.next === oldId) n.next = newId;
        for (const ch of n.choices || []) if (ch.goto === oldId) ch.goto = newId;
      }
      break;
    }
    default:
      return false;
  }

  const simple = SIMPLE_FIELD_TYPES[kind];
  const patch = (fields, obj, ctx) => {
    for (const f of fields || []) {
      if (obj[f.key] !== oldId) continue;
      if (simple && simple.includes(f.type)) obj[f.key] = newId;
      else if (kind === 'object' && f.type === 'object') {
        const sc = (f.sceneField && obj[f.sceneField]) || ctx.scene;
        if (sc === scope.scene || sc == null) obj[f.key] = newId;
      } else if (kind === 'node' && f.type === 'node' && obj[f.dialogueField] === scope.dialogue) {
        obj[f.key] = newId;
      }
    }
  };
  walkGame(game, {
    action: (a, ctx) => patch(ACTIONS[a.type]?.fields, a, ctx),
    condition: (c, ctx) => patch(CONDITIONS[c.type]?.fields, c, ctx),
    interaction: (it) => {
      if (kind === 'item' && it.item === oldId) it.item = newId;
    },
  });
  return true;
}

/** Find everything that references an id (used for "used by" lists and safe delete warnings). */
export function findUsages(game, kind, id, scope = {}) {
  const out = [];
  const simple = SIMPLE_FIELD_TYPES[kind];
  const check = (fields, obj, ctx) => {
    for (const f of fields || []) {
      if (obj[f.key] !== id) continue;
      if (simple && simple.includes(f.type)) out.push(ctx);
      else if (kind === 'object' && f.type === 'object') {
        const sc = (f.sceneField && obj[f.sceneField]) || ctx.scene;
        if (sc === scope.scene || sc == null) out.push(ctx);
      }
    }
  };
  walkGame(game, {
    action: (a, ctx) => check(ACTIONS[a.type]?.fields, a, ctx),
    condition: (c, ctx) => check(CONDITIONS[c.type]?.fields, c, ctx),
    interaction: (it, ctx) => {
      if (kind === 'item' && it.item === id) out.push(ctx);
    },
  });
  if (kind === 'scene') {
    for (const [sid, sc] of Object.entries(game.scenes || {})) {
      for (const e of sc.exits || []) if (e.to === id) out.push({ path: `scenes.${sid}.exits.${e.id}`, nav: { view: 'scene', id: sid, select: { kind: 'exit', id: e.id } } });
    }
  }
  return out;
}
