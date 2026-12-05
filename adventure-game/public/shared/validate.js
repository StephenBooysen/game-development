// Game document validation. Runs in the Designer (live), on the server and in tests.
// Errors break play; warnings are suspicious but playable.

import {
  ACTIONS, CONDITIONS, SHAPES, INTERACTION_VERBS, FACINGS, OPS, SOUNDS, LAYERS,
  OBJECT_KINDS, LOCAL_ID_RE, HAIR_STYLES,
} from './schema.js';
import { walkGame, collectScoreKeys, computeMaxScore } from './walk.js';
import { inWalkArea } from './geometry.js';

/** Minimal structural check used by the server before saving. Throws on failure. */
export function assertGameShape(game) {
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(game)) throw new Error('game must be a JSON object');
  for (const key of ['meta', 'settings', 'scenes']) {
    if (!isObj(game[key])) throw new Error(`game.${key} must be an object`);
  }
  for (const key of ['characters', 'items', 'dialogues', 'variables', 'defaults']) {
    if (game[key] !== undefined && !isObj(game[key])) throw new Error(`game.${key} must be an object`);
  }
  for (const [sid, sc] of Object.entries(game.scenes)) {
    if (!isObj(sc)) throw new Error(`scene "${sid}" must be an object`);
    for (const key of ['objects', 'exits', 'background']) {
      if (sc[key] !== undefined && !Array.isArray(sc[key])) throw new Error(`scene "${sid}".${key} must be an array`);
    }
  }
}

export function validateGame(game) {
  const errors = [];
  const warnings = [];
  const err = (path, msg, nav) => errors.push({ path, msg, nav });
  const warn = (path, msg, nav) => warnings.push({ path, msg, nav });

  try {
    assertGameShape(game);
  } catch (e) {
    return { errors: [{ path: '', msg: e.message }], warnings, stats: {} };
  }

  const scenes = game.scenes;
  const items = game.items || {};
  const chars = game.characters || {};
  const dialogues = game.dialogues || {};
  const vars = game.variables || {};
  const settingsNav = { view: 'settings' };

  // ---- meta / settings
  if (!game.meta.title) warn('meta.title', 'The game has no title.', settingsNav);
  if (!scenes[game.settings.startScene]) {
    err('settings.startScene', `Start scene "${game.settings.startScene ?? ''}" does not exist.`, settingsNav);
  }
  if (!chars[game.settings.player]) {
    err('settings.player', `Player character "${game.settings.player ?? ''}" does not exist.`, settingsNav);
  }
  if (!Object.keys(scenes).length) err('scenes', 'The game has no scenes.', settingsNav);
  (game.settings.hud || []).forEach((h, i) => {
    if (!h.var) err(`settings.hud[${i}]`, 'HUD entry has no variable.', settingsNav);
    else if (!(h.var in vars)) warn(`settings.hud[${i}]`, `HUD variable "${h.var}" is not declared.`, settingsNav);
  });

  // ---- characters
  for (const [cid, ch] of Object.entries(chars)) {
    const nav = { view: 'character', id: cid };
    if (!ch || typeof ch !== 'object') { err(`characters.${cid}`, 'Character must be an object.', nav); continue; }
    if (!ch.name) warn(`characters.${cid}.name`, `Character "${cid}" has no name.`, nav);
    if (ch.appearance?.hairStyle && !HAIR_STYLES.includes(ch.appearance.hairStyle)) {
      warn(`characters.${cid}.appearance.hairStyle`, `Unknown hair style "${ch.appearance.hairStyle}".`, nav);
    }
  }

  // ---- items
  for (const [iid, it] of Object.entries(items)) {
    const nav = { view: 'item', id: iid };
    if (!it || typeof it !== 'object') { err(`items.${iid}`, 'Item must be an object.', nav); continue; }
    if (!it.name) warn(`items.${iid}.name`, `Item "${iid}" has no name.`, nav);
    checkInteractions(it.interactions, `items.${iid}.interactions`, nav);
  }

  // ---- scenes
  const checkShapes = (shapes, path, nav) => {
    (shapes || []).forEach((s, i) => {
      if (!s || !SHAPES[s.type]) err(`${path}[${i}]`, `Unknown shape type "${s?.type}".`, nav);
      else if (SHAPES[s.type].points && (!Array.isArray(s.points) || s.points.length < 2)) {
        err(`${path}[${i}]`, `${SHAPES[s.type].label} needs at least 2 points.`, nav);
      } else {
        // pick-list fields: an unknown value just draws plainly, so it is a warning
        for (const f of SHAPES[s.type].fields) {
          if (f.type !== 'select' || s[f.key] === undefined || s[f.key] === '') continue;
          if (!f.options.includes(s[f.key])) warn(`${path}[${i}].${f.key}`, `${SHAPES[s.type].label}: unknown ${f.label.toLowerCase()} "${s[f.key]}".`, nav);
        }
      }
    });
  };

  function checkInteractions(list, path, nav) {
    if (list === undefined) return;
    if (!Array.isArray(list)) { err(path, 'Interactions must be a list.', nav); return; }
    list.forEach((it, i) => {
      if (!INTERACTION_VERBS.includes(it?.verb)) err(`${path}[${i}]`, `Invalid verb "${it?.verb}".`, nav);
      if (it?.item && it.item !== '*' && !items[it.item]) err(`${path}[${i}].item`, `Unknown item "${it.item}".`, nav);
      if (it?.item && it.verb !== 'use') warn(`${path}[${i}]`, `Only "use" interactions can name an item (verb is "${it.verb}").`, nav);
      if (!Array.isArray(it?.actions) || !it.actions.length) warn(`${path}[${i}]`, `A "${it?.verb}" interaction has no actions.`, nav);
    });
  }

  for (const [sid, sc] of Object.entries(scenes)) {
    const nav = { view: 'scene', id: sid };
    const base = `scenes.${sid}`;
    if (!sc.name) warn(`${base}.name`, `Scene "${sid}" has no name.`, nav);
    const poly = sc.walkArea?.polygon;
    if (!Array.isArray(poly) || poly.length < 3) err(`${base}.walkArea`, 'Walk area needs at least 3 points.', nav);
    else if (sc.spawn && !inWalkArea(sc.walkArea, sc.spawn.x, sc.spawn.y)) {
      warn(`${base}.spawn`, 'Spawn point is outside the walk area (the player will snap to the nearest walkable spot).', nav);
    }
    if (!sc.spawn) warn(`${base}.spawn`, 'Scene has no spawn point.', nav);
    checkShapes(sc.background, `${base}.background`, nav);
    if (sc.lighting !== undefined) {
      const L = sc.lighting;
      if (!L || typeof L !== 'object') err(`${base}.lighting`, 'Lighting must be an object.', nav);
      else for (const k of ['strength', 'vignette']) {
        if (L[k] !== undefined && !(typeof L[k] === 'number' && L[k] >= 0 && L[k] <= 1)) warn(`${base}.lighting.${k}`, `Lighting ${k} should be a number from 0 to 1.`, nav);
      }
    }

    const seen = new Set();
    (sc.objects || []).forEach((o, i) => {
      const onav = { ...nav, select: { kind: 'object', id: o?.id } };
      const p = `${base}.objects.${o?.id ?? i}`;
      if (!o || typeof o !== 'object') { err(p, 'Object must be an object.', nav); return; }
      if (!o.id || !LOCAL_ID_RE.test(o.id)) err(p, `Object id "${o.id}" is invalid.`, onav);
      if (seen.has(o.id)) err(p, `Duplicate object id "${o.id}".`, onav);
      seen.add(o.id);
      if (!o.name) warn(p, `Object "${o.id}" has no name.`, onav);
      if (o.kind && !OBJECT_KINDS.includes(o.kind)) err(p, `Unknown object kind "${o.kind}".`, onav);
      if (o.layer && !LAYERS.includes(o.layer)) err(p, `Unknown layer "${o.layer}".`, onav);
      if (o.kind === 'actor' && !chars[o.character]) err(p, `Actor "${o.id}" uses unknown character "${o.character ?? ''}".`, onav);
      checkShapes(o.art, `${p}.art`, onav);
      checkInteractions(o.interactions, `${p}.interactions`, onav);
    });

    const seenExits = new Set();
    (sc.exits || []).forEach((e, i) => {
      const enav = { ...nav, select: { kind: 'exit', id: e?.id } };
      const p = `${base}.exits.${e?.id ?? i}`;
      if (!e.id || !LOCAL_ID_RE.test(e.id)) err(p, `Exit id "${e.id}" is invalid.`, enav);
      if (seenExits.has(e.id)) err(p, `Duplicate exit id "${e.id}".`, enav);
      seenExits.add(e.id);
      if (!scenes[e.to]) err(`${p}.to`, `Exit "${e.name || e.id}" leads to unknown scene "${e.to ?? ''}".`, enav);
      else if (e.spawn && !inWalkArea(scenes[e.to].walkArea, e.spawn.x, e.spawn.y)) {
        warn(`${p}.spawn`, `Exit "${e.name || e.id}" lands outside the walk area of "${e.to}".`, enav);
      }
    });
  }

  // ---- dialogues
  for (const [did, d] of Object.entries(dialogues)) {
    const nav = { view: 'dialogue', id: did };
    const nodes = d?.nodes || {};
    if (!Object.keys(nodes).length) { err(`dialogues.${did}`, `Dialogue "${did}" has no nodes.`, nav); continue; }
    if (!nodes[d.start]) err(`dialogues.${did}.start`, `Start node "${d.start ?? ''}" does not exist.`, nav);
    for (const [nid, n] of Object.entries(nodes)) {
      const nnav = { ...nav, node: nid };
      const p = `dialogues.${did}.nodes.${nid}`;
      (n.lines || []).forEach((l, i) => {
        if (l.speaker && !chars[l.speaker]) err(`${p}.lines[${i}]`, `Unknown speaker "${l.speaker}".`, nnav);
        if (!l.text) warn(`${p}.lines[${i}]`, 'Empty dialogue line.', nnav);
      });
      if (n.next && !nodes[n.next]) err(`${p}.next`, `Next node "${n.next}" does not exist.`, nnav);
      const ids = new Set();
      (n.choices || []).forEach((ch, i) => {
        if (!ch.text) warn(`${p}.choices[${i}]`, 'Choice has no text.', nnav);
        if (ch.goto && !nodes[ch.goto]) err(`${p}.choices[${i}].goto`, `Choice goes to unknown node "${ch.goto}".`, nnav);
        if (ch.once) {
          if (!ch.id) err(`${p}.choices[${i}]`, 'A once-only choice needs an id.', nnav);
          else if (ids.has(ch.id)) err(`${p}.choices[${i}]`, `Duplicate choice id "${ch.id}".`, nnav);
        }
        if (ch.id) ids.add(ch.id);
      });
    }
  }

  // ---- actions & conditions (reference checks driven by the schema)
  const usedVars = new Set();
  const objectExists = (sceneId, objId) => (scenes[sceneId]?.objects || []).some((o) => o.id === objId);
  const checkFields = (spec, obj, ctx, what) => {
    for (const f of spec.fields) {
      const v = obj[f.key];
      const empty = v === undefined || v === null || v === '';
      const label = `${what} "${spec.label}"`;
      switch (f.type) {
        case 'scene':
          if (empty) { if (!f.optional) err(ctx.path, `${label} has no scene.`, ctx.nav); }
          else if (!scenes[v]) err(ctx.path, `${label} references unknown scene "${v}".`, ctx.nav);
          break;
        case 'item':
          if (empty) err(ctx.path, `${label} has no item.`, ctx.nav);
          else if (!items[v]) err(ctx.path, `${label} references unknown item "${v}".`, ctx.nav);
          break;
        case 'speaker':
          if (!empty && !chars[v]) err(ctx.path, `${label} has unknown speaker "${v}".`, ctx.nav);
          break;
        case 'character':
          if (empty || !chars[v]) err(ctx.path, `${label} references unknown character "${v ?? ''}".`, ctx.nav);
          break;
        case 'dialogue':
          if (empty || !dialogues[v]) err(ctx.path, `${label} references unknown dialogue "${v ?? ''}".`, ctx.nav);
          break;
        case 'node':
          if (!empty && !dialogues[obj[f.dialogueField]]?.nodes?.[v]) {
            err(ctx.path, `${label} references unknown node "${v}".`, ctx.nav);
          }
          break;
        case 'object': {
          if (empty) { err(ctx.path, `${label} has no object.`, ctx.nav); break; }
          const sc = (f.sceneField && obj[f.sceneField]) || ctx.scene;
          if (sc) {
            if (!objectExists(sc, v)) err(ctx.path, `${label} references unknown object "${v}" in scene "${sc}".`, ctx.nav);
          } else if (!Object.keys(scenes).some((s) => objectExists(s, v))) {
            err(ctx.path, `${label} references object "${v}", which exists in no scene.`, ctx.nav);
          } else {
            warn(ctx.path, `${label} names object "${v}" without a scene; it resolves against the current scene at runtime.`, ctx.nav);
          }
          break;
        }
        case 'var':
          if (empty) err(ctx.path, `${label} has no variable.`, ctx.nav);
          else usedVars.add(v);
          break;
        case 'sound':
          if (!SOUNDS.includes(v)) err(ctx.path, `${label} has unknown sound "${v}".`, ctx.nav);
          break;
        case 'facing':
          if (!empty && !FACINGS.includes(v)) err(ctx.path, `${label} has invalid facing "${v}".`, ctx.nav);
          break;
        case 'op':
          if (!empty && !OPS.includes(v)) err(ctx.path, `${label} has invalid operator "${v}".`, ctx.nav);
          break;
        case 'textarea':
          if (obj.type === 'say' && empty) warn(ctx.path, 'A "Say" action has no text.', ctx.nav);
          break;
        case 'text':
          if (f.auto === 'uid' && empty) err(ctx.path, `${label} needs a key.`, ctx.nav);
          break;
        default:
      }
    }
  };

  const reachable = new Set([game.settings.startScene]);
  walkGame(game, {
    action(a, ctx) {
      const spec = ACTIONS[a.type];
      if (!spec) { err(ctx.path, `Unknown action type "${a.type}".`, ctx.nav); return; }
      checkFields(spec, a, ctx, 'Action');
      if (a.type === 'goto' && a.scene) reachable.add(a.scene);
    },
    condition(c, ctx) {
      const spec = CONDITIONS[c.type];
      if (!spec) { err(ctx.path, `Unknown condition type "${c.type}".`, ctx.nav); return; }
      checkFields(spec, c, ctx, 'Condition');
    },
  });

  for (const v of usedVars) {
    if (!(v in vars)) warn(`variables.${v}`, `Variable "${v}" is used but not declared (it starts out empty).`, { view: 'variables' });
  }
  for (const k of Object.keys(vars)) {
    if (!usedVars.has(k) && !(game.settings.hud || []).some((h) => h.var === k)) {
      warn(`variables.${k}`, `Variable "${k}" is declared but never used.`, { view: 'variables' });
    }
  }

  for (const sc of Object.values(scenes)) for (const e of sc.exits || []) if (e.to) reachable.add(e.to);
  for (const sid of Object.keys(scenes)) {
    if (!reachable.has(sid)) warn(`scenes.${sid}`, `Scene "${sid}" cannot be reached (no exit or "Go to scene" leads there).`, { view: 'scene', id: sid });
  }

  for (const c of collectScoreKeys(game).conflicts) {
    warn(c.path, `Score key "${c.key}" is reused with different points; only the first award counts.`, c.nav);
  }

  let objects = 0;
  for (const sc of Object.values(scenes)) objects += (sc.objects || []).length;
  return {
    errors,
    warnings,
    stats: {
      scenes: Object.keys(scenes).length,
      objects,
      items: Object.keys(items).length,
      characters: Object.keys(chars).length,
      dialogues: Object.keys(dialogues).length,
      maxScore: computeMaxScore(game),
    },
  };
}
