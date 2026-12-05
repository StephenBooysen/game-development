// Schema-driven form widgets. Every editor in the Designer is built from these.
//
// Conventions:
//  * widgets edit `obj[key]` in place and call ctx.commit(coalesceKey);
//  * typing never re-renders (focus is preserved); structural edits
//    (add / remove / reorder / type change) call ctx.rerender();
//  * list editors take (owner, key) and only create owner[key] when adding,
//    so rendering never mutates the document.
//
// ctx = { game, sceneId, commit(key), rerender(), assets: [names], navigate(nav) }

import { h } from './dom.js';
import {
  ACTIONS, CONDITIONS, SOUNDS, FACINGS, OPS, INTERACTION_VERBS,
  defaultAction, defaultCondition, parseValue, uid,
} from '../shared/schema.js';
import { createAudio } from '../engine/audio.js';

const expanded = new WeakMap();
const ids = new WeakMap();
let idSeq = 0;
const objId = (o) => { if (!ids.has(o)) ids.set(o, ++idSeq); return ids.get(o); };
const ck = (obj, key) => `f:${objId(obj)}:${key}`;
let audio = null;

export function isExpanded(o) { return expanded.get(o) === true; }
export function setExpanded(o, v = true) { expanded.set(o, v); }

// ----------------------------------------------------------------- layout

export function field(label, control, hint) {
  return h('label', { class: 'field' },
    label ? h('span', { class: 'flabel' }, label) : null,
    control,
    hint ? h('small', { class: 'hint' }, hint) : null);
}

export function row(...kids) {
  return h('div', { class: 'frow' }, kids);
}

export function section(title, ...kids) {
  return h('section', { class: 'fsection' }, h('h3', {}, title), kids);
}

// ----------------------------------------------------------------- widgets

export function textInput(obj, key, ctx, o = {}) {
  const el = o.multiline
    ? h('textarea', { rows: o.rows || 3, placeholder: o.placeholder || '', spellcheck: 'true' })
    : h('input', { type: 'text', placeholder: o.placeholder || '', spellcheck: o.spellcheck ? 'true' : 'false' });
  el.value = obj[key] ?? '';
  el.addEventListener('input', () => {
    if (o.optional && el.value === '') delete obj[key];
    else obj[key] = el.value;
    o.onInput?.(el.value);
    ctx.commit(ck(obj, key));
  });
  return el;
}

export function numberInput(obj, key, ctx, o = {}) {
  const el = h('input', { type: 'number', step: o.step ?? 1, placeholder: o.placeholder ?? (o.optional ? '—' : '0') });
  if (o.min !== undefined) el.min = o.min;
  if (o.max !== undefined) el.max = o.max;
  el.value = obj[key] ?? '';
  el.addEventListener('input', () => {
    if (el.value === '') {
      if (o.optional) delete obj[key];
      else return;
    } else {
      obj[key] = Number(el.value);
    }
    o.onInput?.(obj[key]);
    ctx.commit(ck(obj, key));
  });
  return el;
}

export function checkbox(obj, key, ctx, o = {}) {
  const def = o.default === true;
  const el = h('input', { type: 'checkbox', checked: def ? obj[key] !== false : !!obj[key] });
  el.addEventListener('change', () => {
    if (o.removeWhenDefault && el.checked === def) delete obj[key];
    else obj[key] = el.checked;
    ctx.commit(null);
    o.onChange?.(el.checked);
  });
  return o.label ? h('span', { class: 'check' }, el, o.label) : el;
}

/** options: [{ value, label, group? }] or plain strings. */
export function selectInput(obj, key, ctx, options, o = {}) {
  const opts = options.map((x) => (typeof x === 'string' ? { value: x, label: x || o.emptyLabel || '—' } : x));
  const cur = obj[key] ?? '';
  const el = h('select', {});
  if (o.allowEmpty && !opts.some((x) => x.value === '')) el.append(h('option', { value: '' }, o.emptyLabel || '—'));
  if (cur !== '' && !opts.some((x) => x.value === cur)) el.append(h('option', { value: cur, class: 'missing' }, `⚠ ${cur} (missing)`));
  const groups = new Map();
  for (const x of opts) {
    const opt = h('option', { value: x.value }, x.label);
    if (x.group) {
      if (!groups.has(x.group)) { const g = h('optgroup', { label: x.group }); groups.set(x.group, g); el.append(g); }
      groups.get(x.group).append(opt);
    } else el.append(opt);
  }
  el.value = cur;
  el.addEventListener('change', () => {
    const v = el.value;
    if (v === '' && o.optional) delete obj[key];
    else obj[key] = o.number ? Number(v) : v;
    ctx.commit(null);
    if (o.onChange) o.onChange(v);
    else if (o.rerender !== false) ctx.rerender();
  });
  return el;
}

function toHex6(c) {
  if (typeof c !== 'string') return '#000000';
  let s = c.trim();
  if (/^#[0-9a-f]{3,4}$/i.test(s)) s = '#' + s.slice(1, 4).split('').map((x) => x + x).join('');
  if (/^#[0-9a-f]{6}/i.test(s)) return s.slice(0, 7).toLowerCase();
  return '#000000';
}

export function colorInput(obj, key, ctx, o = {}) {
  const has = obj[key] !== undefined && obj[key] !== null && obj[key] !== '';
  const picker = h('input', { type: 'color', value: toHex6(obj[key]), disabled: !has });
  const text = h('input', { type: 'text', class: 'color-text', value: obj[key] ?? '', placeholder: o.optional ? 'none' : '#rrggbb' });
  const set = (v) => {
    if (v === '' && o.optional) delete obj[key];
    else obj[key] = v;
    ctx.commit(ck(obj, key));
  };
  picker.addEventListener('input', () => {
    // keep any alpha suffix the author typed (#rrggbbaa)
    const alpha = typeof obj[key] === 'string' && /^#[0-9a-f]{8}$/i.test(obj[key]) ? obj[key].slice(7) : '';
    text.value = picker.value + alpha;
    set(text.value);
  });
  text.addEventListener('input', () => {
    set(text.value.trim());
    picker.disabled = !text.value.trim();
    if (text.value.trim()) picker.value = toHex6(text.value);
  });
  const kids = [picker, text];
  if (o.optional) {
    kids.push(h('button', {
      type: 'button', class: 'mini', title: has ? 'Remove colour' : 'Add colour',
      onclick: () => { if (obj[key]) set(''); else set(o.fallback || '#888888'); ctx.rerender(); },
    }, has ? '✕' : '+'));
  }
  return h('span', { class: 'color' }, kids);
}

export function valueInput(obj, key, ctx) {
  const v = obj[key];
  const el = h('input', { type: 'text', value: v === undefined ? '' : typeof v === 'string' ? v : String(v) });
  const badge = h('span', { class: 'type-badge' }, typeof v === 'string' ? 'text' : typeof v === 'number' ? 'number' : 'bool');
  el.addEventListener('input', () => {
    obj[key] = parseValue(el.value);
    badge.textContent = typeof obj[key] === 'string' ? 'text' : typeof obj[key] === 'number' ? 'number' : 'bool';
    ctx.commit(ck(obj, key));
  });
  return h('span', { class: 'value-input' }, el, badge);
}

export function pointsInput(obj, key, ctx) {
  const el = h('textarea', { rows: 2, class: 'mono' });
  el.value = (obj[key] || []).map((p) => `${round(p[0])},${round(p[1])}`).join('  ');
  el.addEventListener('change', () => {
    const pts = el.value.trim().split(/\s+/).map((pair) => pair.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite));
    if (pts.length >= 2) { obj[key] = pts; ctx.commit(null); }
  });
  return el;
}

const round = (n) => Math.round(n * 10) / 10;

let dlSeq = 0;
export function varInput(obj, key, ctx) {
  const listId = `dl-vars-${++dlSeq}`;
  const vars = Object.keys(ctx.game.variables || {});
  const input = h('input', { type: 'text', list: listId, value: obj[key] ?? '', placeholder: 'variable name' });
  const declare = h('button', { type: 'button', class: 'mini', title: 'Declare this variable' }, '+ declare');
  const sync = () => {
    const v = input.value.trim();
    declare.hidden = !v || v in (ctx.game.variables || {});
  };
  declare.addEventListener('click', () => {
    const v = input.value.trim();
    if (!v) return;
    ctx.game.variables ||= {};
    const sample = obj.value;
    const type = typeof sample === 'number' ? 'number' : typeof sample === 'string' ? 'text' : 'bool';
    ctx.game.variables[v] = { type, initial: type === 'number' ? 0 : type === 'text' ? '' : false, description: '' };
    ctx.commit(null);
    sync();
  });
  input.addEventListener('input', () => {
    obj[key] = input.value.trim();
    ctx.commit(ck(obj, key));
    sync();
  });
  sync();
  return h('span', { class: 'var-input' }, input, h('datalist', { id: listId }, vars.map((v) => h('option', { value: v }))), declare);
}

function soundInput(obj, key, ctx) {
  const sel = selectInput(obj, key, ctx, SOUNDS, { rerender: false, onChange: () => {} });
  const play = h('button', { type: 'button', class: 'mini', title: 'Preview', onclick: () => { audio ||= createAudio(); audio.play(obj[key]); } }, '▶');
  return h('span', { class: 'inline' }, sel, play);
}

// ----------------------------------------------------------------- references

export function refOptions(type, ctx, obj, f = {}) {
  const g = ctx.game;
  const named = (map, fmt) => Object.entries(map || {}).map(([id, v]) => ({ value: id, label: fmt ? fmt(id, v) : (v?.name ? `${v.name} (${id})` : id) }));
  switch (type) {
    case 'scene': return named(g.scenes);
    case 'item': return named(g.items, (id, v) => `${v.icon && v.icon.length <= 4 ? v.icon + ' ' : ''}${v.name || id}`);
    case 'speaker': return [{ value: '', label: '(narrator)' }, ...named(g.characters)];
    case 'character': return named(g.characters);
    case 'dialogue': return named(g.dialogues);
    case 'node': {
      const d = g.dialogues?.[obj[f.dialogueField]];
      return Object.keys(d?.nodes || {}).map((n) => ({ value: n, label: n }));
    }
    case 'object': {
      const sid = (f.sceneField && obj[f.sceneField]) || ctx.sceneId;
      if (sid && g.scenes?.[sid]) return (g.scenes[sid].objects || []).map((o) => ({ value: o.id, label: `${o.name || o.id} (${o.id})` }));
      const out = [];
      for (const [s, sc] of Object.entries(g.scenes || {})) {
        for (const o of sc.objects || []) out.push({ value: o.id, label: `${o.name || o.id} (${o.id})`, group: sc.name || s });
      }
      return out;
    }
    case 'sound': return SOUNDS;
    case 'facing': return FACINGS.map((x) => ({ value: x, label: x }));
    case 'op': return OPS;
    case 'asset': return (ctx.assets || []).map((a) => ({ value: a, label: a }));
    case 'select': return f.options || [];
    default: return [];
  }
}

/** Build the widget for one schema field. */
export function fieldFor(f, obj, ctx) {
  const label = f.label || f.key;
  switch (f.type) {
    case 'text': return field(label, textInput(obj, f.key, ctx, { optional: f.optional }));
    case 'textarea': return field(label, textInput(obj, f.key, ctx, { multiline: true, rows: 3 }));
    case 'number': return field(label, numberInput(obj, f.key, ctx, { optional: f.optional, step: f.step }));
    case 'bool': return field(null, checkbox(obj, f.key, ctx, { default: f.default === true, label }));
    case 'value': return field(label, valueInput(obj, f.key, ctx));
    case 'color': return field(label, colorInput(obj, f.key, ctx, { optional: f.optional }));
    case 'points': return field(label, pointsInput(obj, f.key, ctx), 'x,y pairs separated by spaces');
    case 'var': return field(label, varInput(obj, f.key, ctx));
    case 'sound': return field(label, soundInput(obj, f.key, ctx));
    case 'actions': return h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, label), actionList(obj, f.key, ctx));
    case 'conditions': return h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, label), conditionList(obj, f.key, ctx));
    default: {
      const allowEmpty = !!f.optional || f.type === 'speaker';
      const emptyLabel = f.type === 'speaker' ? '(narrator)' : f.type === 'scene' ? '(current scene)' : '—';
      return field(label, selectInput(obj, f.key, ctx, refOptions(f.type, ctx, obj, f), { allowEmpty, emptyLabel, optional: f.optional }));
    }
  }
}

// ----------------------------------------------------------------- list tools

function listTools(list, i, ctx, { onDuplicate } = {}) {
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); ctx.commit(null); ctx.rerender(); };
  return h('span', { class: 'tools' },
    h('button', { type: 'button', class: 'mini', title: 'Move up', disabled: i === 0, onclick: stop(() => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; }) }, '↑'),
    h('button', { type: 'button', class: 'mini', title: 'Move down', disabled: i === list.length - 1, onclick: stop(() => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; }) }, '↓'),
    h('button', {
      type: 'button', class: 'mini', title: 'Duplicate',
      onclick: stop(() => {
        const copy = JSON.parse(JSON.stringify(list[i]));
        onDuplicate?.(copy);
        list.splice(i + 1, 0, copy);
        expanded.set(copy, true);
      }),
    }, '⧉'),
    h('button', { type: 'button', class: 'mini danger', title: 'Delete', onclick: stop(() => { list.splice(i, 1); }) }, '✕'));
}

function refreshScoreKeys(a) {
  if (!a || typeof a !== 'object') return;
  if (a.type === 'score') a.key = uid('s');
  for (const k of ['then', 'else', 'actions']) if (Array.isArray(a[k])) a[k].forEach(refreshScoreKeys);
}

// ----------------------------------------------------------------- actions

export function actionList(owner, key, ctx) {
  const list = owner[key] || [];
  const wrap = h('div', { class: 'alist' });
  list.forEach((a, i) => wrap.append(actionCard(list, i, ctx)));
  wrap.append(addSelect('+ Add action…', groupedActionOptions(), (type) => {
    const a = defaultAction(type);
    if (!owner[key]) owner[key] = list;
    list.push(a);
    expanded.set(a, true);
    ctx.commit(null);
    ctx.rerender();
  }));
  return wrap;
}

function groupedActionOptions() {
  return Object.entries(ACTIONS).map(([type, spec]) => ({ value: type, label: spec.label, group: spec.group }));
}

function addSelect(placeholder, options, onPick) {
  const sel = h('select', { class: 'add-select' }, h('option', { value: '' }, placeholder));
  const groups = new Map();
  for (const o of options) {
    const opt = h('option', { value: o.value }, o.label);
    if (o.group) {
      if (!groups.has(o.group)) { const g = h('optgroup', { label: o.group }); groups.set(o.group, g); sel.append(g); }
      groups.get(o.group).append(opt);
    } else sel.append(opt);
  }
  sel.addEventListener('change', () => { const v = sel.value; sel.value = ''; if (v) onPick(v); });
  return sel;
}

function actionCard(list, i, ctx) {
  const a = list[i];
  const spec = ACTIONS[a.type];
  const open = expanded.get(a) === true;
  const summary = h('span', { class: 'summary' }, spec ? spec.summary(a, ctx.game) : `unknown action "${a.type}"`);
  const head = h('div', {
    class: 'card-head',
    onclick: () => { expanded.set(a, !open); ctx.rerender(); },
  },
  h('span', { class: 'caret' }, open ? '▾' : '▸'),
  h('span', { class: `badge g-${(spec?.group || 'x').toLowerCase()}` }, spec?.label || a.type),
  summary,
  listTools(list, i, ctx, { onDuplicate: refreshScoreKeys }));
  const card = h('div', { class: `card action ${open ? 'open' : ''}` }, head);
  if (open && spec) {
    const body = h('div', { class: 'card-body' }, spec.fields.map((f) => fieldFor(f, a, ctx)));
    body.addEventListener('input', () => { summary.textContent = spec.summary(a, ctx.game); });
    card.append(body);
  }
  return card;
}

// ----------------------------------------------------------------- conditions

export function conditionList(owner, key, ctx) {
  const list = owner[key] || [];
  const wrap = h('div', { class: 'clist' });
  list.forEach((c, i) => wrap.append(conditionRow(list, i, ctx)));
  wrap.append(addSelect('+ Add condition…', Object.entries(CONDITIONS).map(([t, s]) => ({ value: t, label: s.label })), (type) => {
    if (!owner[key]) owner[key] = list;
    list.push(defaultCondition(type));
    ctx.commit(null);
    ctx.rerender();
  }));
  return wrap;
}

function conditionRow(list, i, ctx) {
  const c = list[i];
  const spec = CONDITIONS[c.type];
  if (!spec) return h('div', { class: 'cond bad' }, `unknown condition "${c.type}"`, listTools(list, i, ctx));
  return h('div', { class: 'cond' },
    h('div', { class: 'cond-head' }, h('span', { class: 'badge g-cond' }, spec.label), listTools(list, i, ctx)),
    h('div', { class: 'cond-body' }, spec.fields.map((f) => fieldFor(f, c, ctx))));
}

// ----------------------------------------------------------------- interactions

const VERB_ICON = { look: '👁️', use: '⚙️', take: '✋', talk: '💬' };

export function interactionList(owner, key, ctx) {
  const list = owner[key] || [];
  const wrap = h('div', { class: 'ilist' });
  wrap.append(h('p', { class: 'hint' }, 'Checked top to bottom: the first interaction whose verb, item and conditions all match runs. Put conditional ones above the fallback.'));
  list.forEach((it, i) => wrap.append(interactionCard(list, i, ctx)));
  const add = (verb, item) => {
    const it = { verb, ...(item ? { item } : {}), actions: [{ type: 'say', text: '' }] };
    if (!owner[key]) owner[key] = list;
    list.push(it);
    expanded.set(it, true);
    expanded.set(it.actions[0], true);
    ctx.commit(null);
    ctx.rerender();
  };
  wrap.append(h('div', { class: 'add-row' },
    INTERACTION_VERBS.map((v) => h('button', { type: 'button', onclick: () => add(v) }, `+ ${VERB_ICON[v]} ${v[0].toUpperCase() + v.slice(1)}`)),
    h('button', { type: 'button', onclick: () => add('use', Object.keys(ctx.game.items || {})[0] || '*') }, '+ 🎒 Use item on')));
  return wrap;
}

function interactionCard(list, i, ctx) {
  const it = list[i];
  const open = expanded.get(it) === true;
  const verbSel = selectInput(it, 'verb', ctx, INTERACTION_VERBS.map((v) => ({ value: v, label: `${VERB_ICON[v]} ${v}` })), {
    onChange: () => { if (it.verb !== 'use') delete it.item; ctx.commit(null); ctx.rerender(); },
  });
  verbSel.addEventListener('click', (e) => e.stopPropagation());
  let itemSel = null;
  if (it.verb === 'use') {
    itemSel = selectInput(it, 'item', ctx, [{ value: '*', label: '🎒 any item' }, ...refOptions('item', ctx, it)], {
      allowEmpty: true, emptyLabel: '(no item)', optional: true,
    });
    itemSel.addEventListener('click', (e) => e.stopPropagation());
  }
  const conds = (it.if || []).map((c) => CONDITIONS[c.type]?.summary(c, ctx.game) || c.type);
  // the first line of text says more about an interaction than a sound effect does
  const first = (it.actions || []).find((a) => a.type === 'say') || it.actions?.[0];
  const firstSummary = first && ACTIONS[first.type] ? ACTIONS[first.type].summary(first, ctx.game) : '';
  const head = h('div', { class: 'card-head', onclick: () => { expanded.set(it, !open); ctx.rerender(); } },
    h('span', { class: 'caret' }, open ? '▾' : '▸'),
    verbSel, itemSel,
    h('span', { class: 'summary' }, conds.length ? h('span', { class: 'cond-sum' }, `if ${conds.join(' & ')} · `) : null,
      `${(it.actions || []).length} action${(it.actions || []).length === 1 ? '' : 's'}${firstSummary ? ' · ' + firstSummary : ''}`),
    listTools(list, i, ctx, { onDuplicate: (copy) => (copy.actions || []).forEach(refreshScoreKeys) }));
  const card = h('div', { class: `card interaction ${open ? 'open' : ''}` }, head);
  if (open) {
    card.append(h('div', { class: 'card-body' },
      h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, 'Only if all of'), conditionList(it, 'if', ctx)),
      h('div', { class: 'nested' }, h('div', { class: 'nested-label' }, 'Do'), actionList(it, 'actions', ctx))));
  }
  return card;
}

/** "ID: [input] [Rename]" control. onRename(newId) returns true on success. */
export function idField(currentId, onRename, { pattern = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/ } = {}) {
  const input = h('input', { type: 'text', value: currentId, class: 'mono', spellcheck: 'false' });
  const btn = h('button', { type: 'button', class: 'mini', disabled: true }, 'Rename');
  const msg = h('small', { class: 'hint' });
  input.addEventListener('input', () => {
    const v = input.value.trim();
    btn.disabled = v === currentId || !pattern.test(v);
    msg.textContent = v && !pattern.test(v) ? 'Letters, digits, - and _ only.' : '';
  });
  const go = () => {
    const v = input.value.trim();
    if (btn.disabled) return;
    if (!onRename(v)) msg.textContent = `"${v}" is already taken.`;
  };
  btn.addEventListener('click', go);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  return h('label', { class: 'field' }, h('span', { class: 'flabel' }, 'ID'), h('span', { class: 'inline' }, input, btn), msg);
}

/** Comma-separated list of strings (aliases). */
export function listInput(obj, key, ctx, placeholder = 'comma, separated') {
  const el = h('input', { type: 'text', value: (obj[key] || []).join(', '), placeholder });
  el.addEventListener('input', () => {
    const vals = el.value.split(',').map((s) => s.trim()).filter(Boolean);
    if (vals.length) obj[key] = vals;
    else delete obj[key];
    ctx.commit(ck(obj, key));
  });
  return el;
}
