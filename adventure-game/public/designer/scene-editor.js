// Scene editor: WYSIWYG canvas (shared renderer) + layout/art tools + outline + inspector.

import { h, confirmButton, isTyping, toast } from './dom.js';
import { renderScene, shapeBounds, objectRect, objectBaseline, SCREEN_W, SCREEN_H } from '../shared/render.js';
import {
  SHAPES, SHAPE_COMMON_FIELDS, LAYERS, OBJECT_KINDS, FACINGS, ARROWS, LOCAL_ID_RE,
  defaultShape, defaultObject, uniqueId,
} from '../shared/schema.js';
import { renameRef, findUsages } from '../shared/walk.js';
import { distToSegment, rectContains } from '../shared/geometry.js';
import * as F from './forms.js';

// Remembered across scene switches.
const prefs = { mode: 'layout', tool: 'select', zoom: 'fit', snap: 1, showWalk: true, showHotspots: true, showSpawn: true, showLighting: true };

const LAYOUT_TOOLS = [
  ['select', '⬚ Select', 'V'], ['walk', '⬡ Walk area', 'W'], ['blocker', '⛔ Blocker', ''],
  ['object', '＋ Prop', ''], ['hotspot', '＋ Hotspot', ''], ['actor', '＋ Actor', ''], ['exit', '＋ Exit', ''],
];
const ART_TOOLS = [
  ['select', '⬚ Select', 'V'], ['rect', '▭ Rect', ''], ['ellipse', '◯ Ellipse', ''], ['poly', '⬠ Polygon', ''],
  ['line', '╱ Line', ''], ['text', 'T Text', ''], ['grid', '▦ Grid', ''], ['image', '🖼 Image', ''],
  ['light', '💡 Light', ''], ['beam', '◣ Beam', ''], ['shadow', '◐ Shadow', ''], ['particles', '✨ Particles', ''],
];
const SHAPE_ICON = { rect: '▭', ellipse: '◯', poly: '⬠', line: '╱', text: 'T', grid: '▦', image: '🖼', light: '💡', beam: '◣', shadow: '◐', particles: '✨' };
/** Shapes that are hard to see on their own: outlined in Art mode so they can be found. */
const SUBTLE = new Set(['light', 'beam', 'shadow', 'particles']);
const HINTS = {
  'layout:select': 'Click to select · drag to move · drag corners to resize · double-click a prop to edit its art · Del deletes · arrows nudge',
  'layout:walk': 'Drag corners · click an edge to add a corner · right-click a corner to delete it',
  'layout:blocker': 'Click to add points · double-click or Enter to finish · Esc cancels',
  'layout:object': 'Drag a rectangle for the new prop', 'layout:hotspot': 'Drag a rectangle: an invisible clickable area',
  'layout:exit': 'Drag a rectangle over a door or edge', 'layout:actor': 'Click where the character\'s feet go',
  'art:select': 'Click a shape to select · drag to move · drag handles or corners · Del deletes · arrows nudge',
  'art:poly': 'Click points · double-click or Enter to finish', 'art:line': 'Click points · double-click or Enter to finish',
  'art:text': 'Click to place text', 'art:rect': 'Drag to draw', 'art:ellipse': 'Drag to draw', 'art:grid': 'Drag to draw a grid / floor', 'art:image': 'Drag to place an image (pick the asset after)',
  'art:light': 'Drag the area a glow covers (lamps, screens, LEDs). Lights brighten everything under them, actors included',
  'art:beam': 'Click the corners of a light shaft (window or lamp light) · double-click or Enter to finish',
  'art:shadow': 'Drag a soft shadow under furniture', 'art:particles': 'Drag the area for dust, steam, bubbles, blinking LEDs, mist, rain or snow',
};
const KIND_ICON = { prop: '📦', actor: '🧑', hotspot: '🎯' };

export function mountSceneEditor({ main, side, sceneId, store, app, initialSelection }) {
  let sel = initialSelection || null; // {kind:'object'|'exit', id} | {kind:'shape', index}
  let artTarget = null; // null = background, else object id
  let drag = null;
  let draft = null;
  let hover = null;
  let raf = 0;
  if (sel?.kind === 'shape') sel = null;

  const scene = () => store.game.scenes[sceneId];
  const lctx = {
    get game() { return store.game; },
    sceneId,
    commit: (k) => store.commit(k),
    rerender: () => renderSide(),
    get assets() { return app.assets; },
    navigate: app.navigate,
  };

  // Fill in what the editor relies on. Deliberately not committed: a commit here
  // would clear the redo stack every time undo remounts this editor. The
  // defaults ride along with the next real edit.
  {
    const sc = scene();
    sc.walkArea ||= { polygon: [[4, 126], [316, 126], [318, 198], [2, 198]], blockers: [] };
    sc.walkArea.polygon ||= [[4, 126], [316, 126], [318, 198], [2, 198]];
    sc.scale ||= { farY: 126, far: 0.75, nearY: 196, near: 1 };
    sc.spawn ||= { x: 160, y: 175, facing: 'down' };
    sc.lighting ||= { ambient: '#000000', strength: 0, vignette: 0 };
  }

  // ---------------------------------------------------------------- DOM
  const canvas = h('canvas', { class: 'scene-canvas', tabindex: '0' });
  const dctx = canvas.getContext('2d');
  const off = document.createElement('canvas');
  off.width = SCREEN_W;
  off.height = SCREEN_H;
  const octx = off.getContext('2d');
  const toolbar = h('div', { class: 'toolbar' });
  const statusEl = h('div', { class: 'canvas-status' });
  const outline = h('div', { class: 'outline' });
  const inspector = h('div', { class: 'inspector' });
  main.replaceChildren(toolbar, h('div', { class: 'canvas-wrap' }, canvas), statusEl);
  side.replaceChildren(outline, inspector);

  // ---------------------------------------------------------------- helpers
  let zoomNow = 3;
  const z = () => zoomNow;
  const snapV = (v) => Math.round(v / prefs.snap) * prefs.snap;
  const snap = (p) => ({ x: snapV(p.x), y: snapV(p.y) });
  const tol = (px) => px / z();
  const near = (p, q, px = 6) => q && Math.hypot(p.x - q.x, p.y - q.y) <= tol(px);
  const toLogical = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * SCREEN_W, y: ((e.clientY - r.top) / r.height) * SCREEN_H };
  };
  const findObj = (id) => (scene().objects || []).find((o) => o.id === id);
  const findExit = (id) => (scene().exits || []).find((e) => e.id === id);
  const target = () => (artTarget ? findObj(artTarget) : null);
  const targetOffset = () => { const t = target(); return t ? { x: t.x, y: t.y } : { x: 0, y: 0 }; };
  const targetShapes = (create = false) => {
    const t = target();
    if (artTarget && !t) { artTarget = null; }
    const owner = t || scene();
    const key = t ? 'art' : 'background';
    if (create && !owner[key]) owner[key] = [];
    return owner[key] || [];
  };
  const selectedEntity = () => {
    if (!sel) return null;
    if (sel.kind === 'object') return findObj(sel.id);
    if (sel.kind === 'exit') return findExit(sel.id);
    if (sel.kind === 'shape') return targetShapes()[sel.index] || null;
    return null;
  };
  const selRect = () => {
    const e = selectedEntity();
    if (!e) return null;
    if (sel.kind === 'object') return objectRect(scene(), e, e);
    if (sel.kind === 'exit') return { x: e.x, y: e.y, w: e.w, h: e.h };
    if (sel.kind === 'shape') { const b = shapeBounds(e); const o = targetOffset(); return { x: b.x + o.x, y: b.y + o.y, w: b.w, h: b.h }; }
    return null;
  };
  const corners = (r) => ({ nw: { x: r.x, y: r.y }, ne: { x: r.x + r.w, y: r.y }, sw: { x: r.x, y: r.y + r.h }, se: { x: r.x + r.w, y: r.y + r.h } });
  const handleAt = (r, p) => {
    if (!r) return null;
    for (const [k, c] of Object.entries(corners(r))) if (near(p, c, 6)) return k;
    return null;
  };

  function select(next, { side: rerender = true } = {}) {
    sel = next;
    if (rerender) renderSide();
  }

  // ---------------------------------------------------------------- hit tests
  function drawOrder() {
    const objs = scene().objects || [];
    const back = objs.filter((o) => (o.layer || 'sort') === 'back');
    const sorted = objs.filter((o) => (o.layer || 'sort') === 'sort').map((o) => ({ o, y: objectBaseline(o, o) })).sort((a, b) => a.y - b.y).map((x) => x.o);
    const front = objs.filter((o) => (o.layer || 'sort') === 'front');
    return [...back, ...sorted, ...front];
  }

  function artBounds(o) {
    let r = null;
    for (const s of o.art || []) {
      const b = shapeBounds(s);
      const bb = { x: b.x + o.x, y: b.y + o.y, w: b.w, h: b.h };
      if (!r) r = bb;
      else {
        const x0 = Math.min(r.x, bb.x), y0 = Math.min(r.y, bb.y);
        r = { x: x0, y: y0, w: Math.max(r.x + r.w, bb.x + bb.w) - x0, h: Math.max(r.y + r.h, bb.y + bb.h) - y0 };
      }
    }
    return r;
  }

  function hitLayout(p) {
    const order = drawOrder();
    const sized = order.filter((o) => o.kind === 'actor' || (o.w > 0 && o.h > 0));
    for (let i = sized.length - 1; i >= 0; i--) {
      if (rectContains(objectRect(scene(), sized[i], sized[i]), p.x, p.y)) return { kind: 'object', id: sized[i].id };
    }
    for (const e of [...(scene().exits || [])].reverse()) if (rectContains(e, p.x, p.y)) return { kind: 'exit', id: e.id };
    const zero = order.filter((o) => !(o.kind === 'actor' || (o.w > 0 && o.h > 0)));
    for (let i = zero.length - 1; i >= 0; i--) {
      const r = artBounds(zero[i]);
      if (r && rectContains(r, p.x, p.y)) return { kind: 'object', id: zero[i].id };
    }
    return null;
  }

  function polygons() {
    const wa = scene().walkArea;
    return [wa.polygon, ...(wa.blockers || [])].filter(Boolean);
  }
  function vertexAt(p) {
    for (const poly of polygons()) {
      for (let i = 0; i < poly.length; i++) if (near(p, { x: poly[i][0], y: poly[i][1] }, 6)) return { poly, i };
    }
    return null;
  }
  function edgeAt(p) {
    for (const poly of polygons()) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        if (distToSegment(p.x, p.y, a[0], a[1], b[0], b[1]).d <= tol(5)) return { poly, i };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- mouse
  function onDown(e) {
    canvas.focus();
    const p = toLogical(e);
    const sp = snap(p);
    if (e.button === 2) { onRightClick(p); return; }
    if (e.button !== 0) return;
    if (draft) {
      if (e.detail >= 2) finishDraft();
      else draft.points.push([sp.x, sp.y]);
      return;
    }
    if (prefs.mode === 'layout') layoutDown(p, sp);
    else artDown(p, sp);
  }

  function layoutDown(p, sp) {
    const sc = scene();
    switch (prefs.tool) {
      case 'select': {
        const ent = selectedEntity();
        if (ent && (sel.kind === 'exit' || (sel.kind === 'object' && ent.kind !== 'actor'))) {
          const hnd = handleAt(selRect(), p);
          if (hnd) { drag = { type: 'resize', ent, handle: hnd, orig: { x: ent.x, y: ent.y, w: ent.w, h: ent.h } }; return; }
        }
        if (ent?.walkTo && near(p, ent.walkTo, 6)) { drag = { type: 'point', target: ent.walkTo }; return; }
        if (prefs.showSpawn && near(p, sc.spawn, 7)) { drag = { type: 'point', target: sc.spawn }; return; }
        const hit = hitLayout(p);
        if (hit) {
          if (!sel || sel.kind !== hit.kind || sel.id !== hit.id) select(hit);
          const ent2 = selectedEntity();
          drag = { type: 'move', ent: ent2, start: p, orig: { x: ent2.x, y: ent2.y }, walkTo: ent2.walkTo ? { ...ent2.walkTo } : null };
          return;
        }
        if (sel) select(null);
        return;
      }
      case 'walk': {
        const v = vertexAt(p);
        if (v) { drag = { type: 'vertex', poly: v.poly, i: v.i }; return; }
        const ed = edgeAt(p);
        if (ed) {
          ed.poly.splice(ed.i + 1, 0, [sp.x, sp.y]);
          drag = { type: 'vertex', poly: ed.poly, i: ed.i + 1, moved: true };
        }
        return;
      }
      case 'blocker':
        draft = { kind: 'blocker', points: [[sp.x, sp.y]] };
        return;
      case 'object': case 'hotspot': case 'exit':
        drag = { type: 'create', kind: prefs.tool, x0: sp.x, y0: sp.y, x1: sp.x, y1: sp.y };
        return;
      case 'actor': {
        const id = uniqueId('actor', (x) => !!findObj(x));
        const o = defaultObject('actor', id, sp.x, sp.y);
        o.character = Object.keys(store.game.characters || {}).find((c) => c !== store.game.settings?.player) || store.game.settings?.player || '';
        o.name = store.game.characters?.[o.character]?.name || 'New Character';
        (sc.objects ||= []).push(o);
        setTool('select');
        store.commit(null);
        select({ kind: 'object', id });
        return;
      }
      default:
    }
  }

  function artDown(p, sp) {
    const shapes = targetShapes();
    const o = targetOffset();
    switch (prefs.tool) {
      case 'select': {
        const s = sel?.kind === 'shape' ? shapes[sel.index] : null;
        if (s) {
          if (SHAPES[s.type]?.points) {
            const vi = (s.points || []).findIndex(([x, y]) => near(p, { x: x + o.x, y: y + o.y }, 6));
            if (vi >= 0) { drag = { type: 'shapeVertex', s, i: vi }; return; }
          } else if (SHAPES[s.type]?.box) {
            const hnd = handleAt(selRect(), p);
            if (hnd) { drag = { type: 'shapeResize', s, handle: hnd, orig: { x: s.x, y: s.y, w: s.w, h: s.h } }; return; }
          }
        }
        for (let i = shapes.length - 1; i >= 0; i--) {
          const b = shapeBounds(shapes[i]);
          const pad = tol(3);
          if (rectContains({ x: b.x + o.x - pad, y: b.y + o.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }, p.x, p.y)) {
            if (!(sel?.kind === 'shape' && sel.index === i)) select({ kind: 'shape', index: i });
            drag = { type: 'shapeMove', s: shapes[i], start: p, orig: JSON.parse(JSON.stringify(shapes[i])) };
            return;
          }
        }
        if (sel) select(null);
        return;
      }
      case 'rect': case 'ellipse': case 'grid': case 'image': case 'light': case 'shadow': case 'particles':
        drag = { type: 'create', kind: prefs.tool, x0: sp.x, y0: sp.y, x1: sp.x, y1: sp.y };
        return;
      case 'poly': case 'line': case 'beam':
        draft = { kind: prefs.tool, points: [[sp.x, sp.y]] };
        return;
      case 'text': {
        const list = targetShapes(true);
        list.push(defaultShape('text', sp.x - o.x, sp.y - o.y));
        setTool('select');
        store.commit(null);
        select({ kind: 'shape', index: list.length - 1 });
        return;
      }
      default:
    }
  }

  function onRightClick(p) {
    if (draft) { draft = null; return; }
    if (prefs.mode === 'layout' && prefs.tool === 'walk') {
      const v = vertexAt(p);
      if (!v) return;
      const wa = scene().walkArea;
      if (v.poly === wa.polygon) {
        if (v.poly.length <= 3) { toast('A walk area needs at least 3 corners.', 'warn'); return; }
        v.poly.splice(v.i, 1);
      } else if (v.poly.length <= 3) {
        wa.blockers.splice(wa.blockers.indexOf(v.poly), 1);
      } else v.poly.splice(v.i, 1);
      store.commit(null);
      renderSide();
    }
  }

  function onMove(e) {
    const p = toLogical(e);
    const inside = p.x >= 0 && p.y >= 0 && p.x <= SCREEN_W && p.y <= SCREEN_H;
    hover = inside || drag ? p : null;
    if (inside || drag) statusEl.firstChild.textContent = `x ${Math.round(p.x)}  y ${Math.round(p.y)}`;
    if (!drag) return;
    const sp = snap(p);
    drag.moved = true;
    switch (drag.type) {
      case 'move': {
        const { ent } = drag;
        ent.x = snapV(drag.orig.x + (p.x - drag.start.x));
        ent.y = snapV(drag.orig.y + (p.y - drag.start.y));
        if (drag.walkTo && ent.walkTo) {
          ent.walkTo.x = drag.walkTo.x + (ent.x - drag.orig.x);
          ent.walkTo.y = drag.walkTo.y + (ent.y - drag.orig.y);
        }
        break;
      }
      case 'resize':
      case 'shapeResize': {
        const o = drag.type === 'shapeResize' ? targetOffset() : { x: 0, y: 0 };
        const tgt = drag.type === 'shapeResize' ? drag.s : drag.ent;
        const r = drag.orig;
        let x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
        const px = sp.x - o.x, py = sp.y - o.y;
        if (drag.handle.includes('w')) x0 = px; else x1 = px;
        if (drag.handle.includes('n')) y0 = py; else y1 = py;
        tgt.x = Math.min(x0, x1); tgt.y = Math.min(y0, y1);
        tgt.w = Math.max(1, Math.abs(x1 - x0)); tgt.h = Math.max(1, Math.abs(y1 - y0));
        break;
      }
      case 'vertex':
        drag.poly[drag.i] = [sp.x, sp.y];
        break;
      case 'point':
        drag.target.x = sp.x;
        drag.target.y = sp.y;
        break;
      case 'create':
        drag.x1 = sp.x;
        drag.y1 = sp.y;
        break;
      case 'shapeMove': {
        const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        const s = drag.s, o = drag.orig;
        if (Array.isArray(o.points)) s.points = o.points.map(([x, y]) => [snapV(x + dx), snapV(y + dy)]);
        else { s.x = snapV(o.x + dx); s.y = snapV(o.y + dy); }
        break;
      }
      case 'shapeVertex': {
        const o = targetOffset();
        drag.s.points[drag.i] = [sp.x - o.x, sp.y - o.y];
        break;
      }
      default:
    }
  }

  function onUp() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.type === 'create') { finishCreate(d); return; }
    if (d.moved) {
      store.commit(null);
      renderSide();
    }
  }

  function onDblClick(e) {
    if (prefs.mode !== 'layout' || prefs.tool !== 'select') return;
    const hit = hitLayout(toLogical(e));
    if (hit?.kind === 'object') {
      const o = findObj(hit.id);
      if (o && o.kind !== 'actor') enterArt(o.id);
    }
  }

  function finishCreate(d) {
    const sc = scene();
    let x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
    let w = Math.abs(d.x1 - d.x0), hh = Math.abs(d.y1 - d.y0);
    const tiny = w < 3 || hh < 3;
    if (d.kind === 'object' || d.kind === 'hotspot') {
      if (tiny) { w = 24; hh = 24; }
      const id = uniqueId(d.kind === 'hotspot' ? 'hotspot' : 'prop', (q) => !!findObj(q));
      const o = defaultObject(d.kind === 'hotspot' ? 'hotspot' : 'prop', id, x, y, w, hh);
      o.name = d.kind === 'hotspot' ? 'New Hotspot' : 'New Prop';
      (sc.objects ||= []).push(o);
      setTool('select');
      store.commit(null);
      select({ kind: 'object', id });
    } else if (d.kind === 'exit') {
      if (tiny) { w = 24; hh = 48; }
      const id = uniqueId('exit', (q) => !!findExit(q));
      const other = Object.keys(store.game.scenes).find((s) => s !== sceneId) || sceneId;
      (sc.exits ||= []).push({ id, name: store.game.scenes[other]?.name || 'Exit', x, y, w, h: hh, to: other, spawn: { ...(store.game.scenes[other]?.spawn || { x: 160, y: 175, facing: 'down' }) }, arrow: '', description: '' });
      setTool('select');
      store.commit(null);
      select({ kind: 'exit', id });
    } else {
      if (tiny) { w = 30; hh = 20; }
      const o = targetOffset();
      const list = targetShapes(true);
      list.push(defaultShape(d.kind, x - o.x, y - o.y, w, hh));
      setTool('select');
      store.commit(null);
      select({ kind: 'shape', index: list.length - 1 });
    }
  }

  function finishDraft() {
    const d = draft;
    draft = null;
    if (!d) return;
    // drop consecutive duplicates (double-click adds the last point twice on some devices)
    const pts = d.points.filter((p, i) => i === 0 || p[0] !== d.points[i - 1][0] || p[1] !== d.points[i - 1][1]);
    if (d.kind === 'blocker') {
      if (pts.length >= 3) { (scene().walkArea.blockers ||= []).push(pts); store.commit(null); }
      else toast('A blocker needs at least 3 points.', 'warn');
    } else {
      const min = d.kind === 'line' ? 2 : 3;
      if (pts.length >= min) {
        const o = targetOffset();
        const s = defaultShape(d.kind);
        s.points = pts.map(([x, y]) => [x - o.x, y - o.y]);
        const list = targetShapes(true);
        list.push(s);
        store.commit(null);
        sel = { kind: 'shape', index: list.length - 1 };
      } else toast(`A ${d.kind === 'line' ? 'line' : d.kind === 'beam' ? 'beam' : 'polygon'} needs at least ${min} points.`, 'warn');
    }
    setTool('select');
    renderSide();
  }

  // ---------------------------------------------------------------- keyboard
  function onKey(e) {
    if (isTyping() || !main.isConnected) return;
    if (document.querySelector('.modal-back')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      if (draft) draft = null;
      else if (drag) drag = null;
      else if (sel) select(null);
      else if (prefs.mode === 'art') exitArt();
      return;
    }
    if (e.key === 'Enter' && draft) { e.preventDefault(); finishDraft(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); deleteSelection(); return; }
    if (mod && e.key.toLowerCase() === 'd' && sel) { e.preventDefault(); duplicateSelection(); return; }
    if (e.key.startsWith('Arrow') && sel) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      nudge(dx, dy);
      return;
    }
    if (mod || e.altKey) return;
    if (e.key === 'v') setTool('select');
    if (e.key === 'w' && prefs.mode === 'layout') setTool('walk');
    if (e.key === 'm') setMode(prefs.mode === 'layout' ? 'art' : 'layout');
  }

  function nudge(dx, dy) {
    const ent = selectedEntity();
    if (!ent) return;
    if (sel.kind === 'shape' && Array.isArray(ent.points)) ent.points = ent.points.map(([x, y]) => [x + dx, y + dy]);
    else {
      ent.x += dx; ent.y += dy;
      if (ent.walkTo && sel.kind !== 'shape') { ent.walkTo.x += dx; ent.walkTo.y += dy; }
    }
    store.commit('nudge');
    renderInspector();
  }

  function deleteSelection() {
    const sc = scene();
    if (sel.kind === 'object') {
      const uses = findUsages(store.game, 'object', sel.id, { scene: sceneId });
      sc.objects = (sc.objects || []).filter((o) => o.id !== sel.id);
      if (artTarget === sel.id) artTarget = null;
      if (uses.length) toast(`Deleted "${sel.id}". It was referenced in ${uses.length} place(s); see the validation panel.`, 'warn', 4500);
    } else if (sel.kind === 'exit') {
      sc.exits = (sc.exits || []).filter((x) => x.id !== sel.id);
    } else if (sel.kind === 'shape') {
      targetShapes().splice(sel.index, 1);
    }
    sel = null;
    store.commit(null);
    renderSide();
  }

  function duplicateSelection() {
    const sc = scene();
    const ent = selectedEntity();
    if (!ent) return;
    const copy = JSON.parse(JSON.stringify(ent));
    if (sel.kind === 'shape') {
      if (Array.isArray(copy.points)) copy.points = copy.points.map(([x, y]) => [x + 4, y + 4]);
      else { copy.x += 4; copy.y += 4; }
      const list = targetShapes();
      list.splice(sel.index + 1, 0, copy);
      sel = { kind: 'shape', index: sel.index + 1 };
    } else {
      copy.x += 8; copy.y += 8;
      if (copy.walkTo) { copy.walkTo.x += 8; copy.walkTo.y += 8; }
      const list = sel.kind === 'object' ? sc.objects : sc.exits;
      copy.id = uniqueId(ent.id.replace(/-\d+$/, ''), (q) => list.some((x) => x.id === q));
      list.splice(list.indexOf(ent) + 1, 0, copy);
      sel = { kind: sel.kind, id: copy.id };
    }
    store.commit(null);
    renderSide();
  }

  // ---------------------------------------------------------------- modes / tools
  function setMode(mode) {
    prefs.mode = mode;
    prefs.tool = 'select';
    draft = null;
    if (mode === 'layout') { artTarget = null; if (sel?.kind === 'shape') sel = null; }
    else if (sel?.kind !== 'shape') {
      if (sel?.kind === 'object' && findObj(sel.id)?.kind !== 'actor') artTarget = sel.id;
      sel = null;
    }
    renderToolbar();
    renderSide();
  }
  function enterArt(objId) {
    prefs.mode = 'art';
    prefs.tool = 'select';
    artTarget = objId;
    sel = null;
    renderToolbar();
    renderSide();
  }
  function exitArt() {
    const t = artTarget;
    prefs.mode = 'layout';
    prefs.tool = 'select';
    artTarget = null;
    sel = t ? { kind: 'object', id: t } : null;
    renderToolbar();
    renderSide();
  }
  function setTool(tool) {
    prefs.tool = tool;
    draft = null;
    renderToolbar();
  }

  function renderToolbar() {
    const tools = prefs.mode === 'layout' ? LAYOUT_TOOLS : ART_TOOLS;
    const t = target();
    toolbar.replaceChildren(...[
      h('div', { class: 'seg' },
        h('button', { type: 'button', class: prefs.mode === 'layout' ? 'on' : '', onclick: () => setMode('layout'), title: 'Place things, walk areas and exits (M)' }, '🧭 Layout'),
        h('button', { type: 'button', class: prefs.mode === 'art' ? 'on' : '', onclick: () => setMode('art'), title: 'Draw background or object art (M)' }, '🎨 Art')),
      h('div', { class: 'seg tools' }, tools.map(([id, label, key]) => h('button', {
        type: 'button', class: prefs.tool === id ? 'on' : '', title: key ? `${label} (${key})` : label, onclick: () => setTool(id),
      }, label))),
      prefs.mode === 'art' ? h('span', { class: 'art-target' }, 'Drawing into: ', h('b', {}, t ? `${t.name || t.id} (object)` : 'Background'),
        t ? h('button', { type: 'button', class: 'mini', onclick: exitArt }, '✓ Done') : null) : null,
      h('span', { class: 'spacer' }),
      h('label', { class: 'tb-opt' }, 'Zoom ', h('select', { onchange: (e) => { prefs.zoom = e.target.value === 'fit' ? 'fit' : Number(e.target.value); sizeCanvas(); } },
        h('option', { value: 'fit', selected: prefs.zoom === 'fit' }, 'Fit'),
        [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: prefs.zoom === n }, `${n}×`)))),
      h('label', { class: 'tb-opt' }, 'Snap ', h('select', { onchange: (e) => { prefs.snap = Number(e.target.value); } },
        [1, 2, 4, 8].map((n) => h('option', { value: n, selected: prefs.snap === n }, `${n}px`)))),
      ...[['showWalk', 'Walk'], ['showHotspots', 'Hotspots'], ['showSpawn', 'Spawn'], ['showLighting', 'Lighting']].map(([k, label]) => h('label', { class: 'tb-opt' },
        h('input', { type: 'checkbox', checked: prefs[k], onchange: (e) => { prefs[k] = e.target.checked; } }), label)),
      h('button', { type: 'button', class: 'primary', onclick: () => app.playtest(sceneId), title: 'Save and play from this scene' }, '▶ Test scene'),
    ].filter(Boolean));
    statusEl.replaceChildren(h('span', { class: 'coords' }, 'x –  y –'), h('span', { class: 'hint' }, HINTS[`${prefs.mode}:${prefs.tool}`] || ''));
  }

  function sizeCanvas() {
    if (prefs.zoom === 'fit') {
      const wrap = canvas.parentElement;
      const w = (wrap?.clientWidth || 960) - 32;
      const hgt = (wrap?.clientHeight || 600) - 32;
      // quarter steps: big enough to edit comfortably, pixels stay nearly square
      const fit = Math.min(w / SCREEN_W, hgt / SCREEN_H);
      zoomNow = Math.max(1, Math.floor(fit * 4) / 4);
    } else zoomNow = prefs.zoom;
    canvas.width = SCREEN_W * zoomNow;
    canvas.height = SCREEN_H * zoomNow;
    canvas.style.width = `${canvas.width}px`;
    canvas.style.height = `${canvas.height}px`;
  }

  // ---------------------------------------------------------------- drawing
  function frame(t) {
    raf = requestAnimationFrame(frame);
    const sc = scene();
    if (!sc) return;
    const g = store.game;
    renderScene(octx, g, sceneId, {
      time: t, getImage: app.getImage, editor: true, isHidden: (o) => !!o.hidden, lighting: prefs.showLighting,
      player: prefs.showSpawn && sc.spawn ? {
        x: sc.spawn.x, y: sc.spawn.y, dir: sc.spawn.facing || 'down', frame: 0, talking: false,
        appearance: g.characters?.[g.settings?.player]?.appearance,
      } : null,
    });
    dctx.imageSmoothingEnabled = false;
    dctx.clearRect(0, 0, canvas.width, canvas.height);
    dctx.drawImage(off, 0, 0, canvas.width, canvas.height);
    drawOverlays(sc);
  }

  function drawOverlays(sc) {
    const Z = z();
    const c = dctx;
    const rect = (r, colour, dash = null, lw = 1) => {
      c.save(); c.strokeStyle = colour; c.lineWidth = lw; if (dash) c.setLineDash(dash);
      c.strokeRect(Math.round(r.x * Z) + 0.5, Math.round(r.y * Z) + 0.5, Math.round(r.w * Z), Math.round(r.h * Z));
      c.restore();
    };
    const poly = (pts, stroke, fill, closed = true, dots = false) => {
      if (!pts?.length) return;
      c.save();
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x * Z, y * Z) : c.moveTo(x * Z, y * Z)));
      if (closed) c.closePath();
      if (fill) { c.fillStyle = fill; c.fill(); }
      c.strokeStyle = stroke; c.lineWidth = 1.5; c.stroke();
      if (dots) { c.fillStyle = stroke; for (const [x, y] of pts) c.fillRect(x * Z - 3, y * Z - 3, 6, 6); }
      c.restore();
    };
    const handles = (r) => {
      c.save(); c.fillStyle = '#fff'; c.strokeStyle = '#ff9f1c';
      for (const p of Object.values(corners(r))) { c.fillRect(p.x * Z - 4, p.y * Z - 4, 8, 8); c.strokeRect(p.x * Z - 4 + 0.5, p.y * Z - 4 + 0.5, 7, 7); }
      c.restore();
    };
    const label = (text, x, y, colour) => {
      c.save(); c.font = '11px ui-monospace, monospace'; const w = c.measureText(text).width + 6;
      c.fillStyle = 'rgba(0,0,0,0.7)'; c.fillRect(x * Z, y * Z - 14, w, 14); c.fillStyle = colour; c.fillText(text, x * Z + 3, y * Z - 3); c.restore();
    };
    const diamond = (p, colour) => {
      c.save(); c.translate(p.x * Z, p.y * Z); c.rotate(Math.PI / 4); c.fillStyle = colour; c.strokeStyle = '#000';
      c.fillRect(-4, -4, 8, 8); c.strokeRect(-4, -4, 8, 8); c.restore();
    };

    if (prefs.mode === 'layout') {
      const editingWalk = prefs.tool === 'walk' || prefs.tool === 'blocker';
      if (prefs.showWalk || editingWalk) {
        poly(sc.walkArea?.polygon, '#ffe66d', editingWalk ? 'rgba(255,230,109,0.12)' : null, true, editingWalk);
        for (const b of sc.walkArea?.blockers || []) poly(b, '#ff5c5c', 'rgba(255,92,92,0.15)', true, editingWalk);
      }
      if (prefs.showHotspots) {
        for (const e of sc.exits || []) { rect(e, '#5cff8a', [5, 3]); label(`🚪 ${e.name || e.id}`, e.x, e.y, '#5cff8a'); }
        for (const o of sc.objects || []) {
          if (o.kind === 'actor') rect(objectRect(sc, o, o), '#ff6bff');
          else if (o.w > 0 && o.h > 0) rect(o, o.kind === 'hotspot' ? '#ffd166' : '#5ce1ff', o.hidden ? [2, 3] : null);
        }
      }
      if (prefs.showSpawn && sc.spawn) {
        c.save(); c.fillStyle = '#3a86ff'; c.strokeStyle = '#fff'; c.beginPath(); c.arc(sc.spawn.x * Z, sc.spawn.y * Z, 7, 0, Math.PI * 2); c.fill(); c.stroke();
        c.fillStyle = '#fff'; c.font = 'bold 10px sans-serif'; c.textAlign = 'center'; c.fillText('S', sc.spawn.x * Z, sc.spawn.y * Z + 3.5); c.restore();
      }
      const ent = selectedEntity();
      if (ent) {
        const r = selRect();
        if (r) {
          rect({ x: r.x - 1 / Z, y: r.y - 1 / Z, w: r.w + 2 / Z, h: r.h + 2 / Z }, '#ff9f1c', null, 2);
          if (sel.kind === 'exit' || (sel.kind === 'object' && ent.kind !== 'actor')) handles(r);
          if (sel.kind === 'object' && !(ent.w > 0 && ent.h > 0) && ent.kind !== 'actor') {
            const ab = artBounds(ent);
            if (ab) rect(ab, '#ff9f1c', [3, 3]);
          }
        }
        if (ent.walkTo) {
          c.save(); c.strokeStyle = '#ff9f1c'; c.setLineDash([3, 3]); c.beginPath();
          c.moveTo(ent.walkTo.x * Z, ent.walkTo.y * Z); c.lineTo((r.x + r.w / 2) * Z, (r.y + r.h) * Z); c.stroke(); c.restore();
          diamond(ent.walkTo, '#ff9f1c');
        }
        if (sel.kind === 'exit' && sc.exits) label(`→ ${store.game.scenes[ent.to]?.name || ent.to || '?'}`, r.x, r.y + r.h + 1.2, '#ff9f1c');
      }
    } else {
      const t = target();
      if (t) rect(t.w > 0 && t.h > 0 ? t : (artBounds(t) || { x: t.x, y: t.y, w: 1, h: 1 }), '#5ce1ff', [4, 3]);
      const off = targetOffset();
      for (const sh of targetShapes()) {
        if (!SUBTLE.has(sh.type)) continue;
        if (SHAPES[sh.type]?.points) poly((sh.points || []).map(([x, y]) => [x + off.x, y + off.y]), '#ffe66d88', null, true);
        else { const b = shapeBounds(sh); rect({ x: b.x + off.x, y: b.y + off.y, w: b.w, h: b.h }, '#ffe66d88', [2, 3]); }
      }
      const s = selectedEntity();
      if (s && sel?.kind === 'shape') {
        const o = targetOffset();
        if (SHAPES[s.type]?.points) poly((s.points || []).map(([x, y]) => [x + o.x, y + o.y]), '#ff9f1c', null, s.type !== 'line', true);
        else {
          const r = selRect();
          rect(r, '#ff9f1c', null, 2);
          if (SHAPES[s.type]?.box) handles(r);
        }
      }
    }

    if (draft) {
      const pts = hover ? [...draft.points, [snapV(hover.x), snapV(hover.y)]] : draft.points;
      poly(pts, draft.kind === 'blocker' ? '#ff5c5c' : '#ff9f1c', null, false, true);
    }
    if (drag?.type === 'create') {
      const r = { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
      rect(r, '#ff9f1c', [4, 3], 2);
    }
  }

  // ---------------------------------------------------------------- side panels
  function renderSide() {
    renderOutline();
    renderInspector();
  }

  function outlineRow(icon, text, sub, active, onclick, extra = null) {
    return h('div', { class: `orow ${active ? 'active' : ''}`, onclick }, h('span', { class: 'oi' }, icon), h('span', { class: 'ot' }, text), sub ? h('span', { class: 'os' }, sub) : null, extra);
  }

  const setKids = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));

  function renderOutline() {
    const sc = scene();
    if (!sc) return;
    if (prefs.mode === 'layout') {
      setKids(outline,
        h('div', { class: 'otitle' }, 'Scene outline'),
        outlineRow('🎬', 'Scene settings', '', !sel, () => select(null)),
        ...(sc.objects || []).map((o) => outlineRow(KIND_ICON[o.kind] || '📦', o.name || o.id, `${o.id}${o.hidden ? ' · hidden' : ''}`, sel?.kind === 'object' && sel.id === o.id, () => select({ kind: 'object', id: o.id }))),
        ...(sc.exits || []).map((e) => outlineRow('🚪', e.name || e.id, `→ ${e.to}`, sel?.kind === 'exit' && sel.id === e.id, () => select({ kind: 'exit', id: e.id }))),
      );
    } else {
      const shapes = targetShapes();
      const targets = [{ value: '', label: '🖼 Background' }, ...(sc.objects || []).filter((o) => o.kind !== 'actor').map((o) => ({ value: o.id, label: `${KIND_ICON[o.kind]} ${o.name || o.id}` }))];
      const tsel = h('select', { onchange: (e) => { artTarget = e.target.value || null; sel = null; renderToolbar(); renderSide(); } },
        targets.map((t) => h('option', { value: t.value, selected: (artTarget || '') === t.value }, t.label)));
      setKids(outline,
        h('div', { class: 'otitle' }, 'Layers ', tsel),
        shapes.length ? null : h('p', { class: 'hint' }, 'No shapes yet. Pick a drawing tool above.'),
        ...shapes.map((s, i) => ({ s, i })).reverse().map(({ s, i }) => outlineRow(
          SHAPE_ICON[s.type] || '?',
          s.name || (s.type === 'text' ? `"${s.text}"` : SHAPES[s.type]?.label || s.type),
          s.fill || s.stroke || s.color || '',
          sel?.kind === 'shape' && sel.index === i, () => select({ kind: 'shape', index: i }),
          h('span', { class: 'swatch', style: `background:${s.fill || s.stroke || s.color || 'transparent'}` }))),
      );
    }
  }

  function renderInspector() {
    const top = inspector.scrollTop;
    let content;
    const ent = selectedEntity();
    if (!ent) { sel = null; content = scenePanel(); }
    else if (sel.kind === 'object') content = objectPanel(ent);
    else if (sel.kind === 'exit') content = exitPanel(ent);
    else content = shapePanel(ent, sel.index);
    inspector.replaceChildren(...content.flat().filter(Boolean));
    inspector.scrollTop = top;
  }

  const num = (obj, key, o) => F.numberInput(obj, key, lctx, o);
  const sect = F.section;

  function walkToEditor(ent) {
    if (!ent.walkTo) {
      return sect('Walk-to point', h('p', { class: 'hint' }, 'Where the player stands to use this. Without one, a point below it is used.'),
        h('button', { type: 'button', onclick: () => {
          const r = sel.kind === 'object' ? objectRect(scene(), ent, ent) : ent;
          ent.walkTo = { x: Math.round(r.x + r.w / 2), y: Math.round(Math.min(196, r.y + r.h + 8)), facing: 'up' };
          store.commit(null); renderInspector();
        } }, '＋ Add walk-to point'));
    }
    return sect('Walk-to point',
      F.row(F.field('X', num(ent.walkTo, 'x')), F.field('Y', num(ent.walkTo, 'y')),
        F.field('Then face', F.selectInput(ent.walkTo, 'facing', lctx, FACINGS, { allowEmpty: true, optional: true, rerender: false, onChange: () => {} }))),
      h('p', { class: 'hint' }, 'Drag the orange diamond on the canvas.'),
      h('button', { type: 'button', class: 'mini', onclick: () => { delete ent.walkTo; store.commit(null); renderInspector(); } }, 'Remove walk-to point'));
  }

  function scenePanel() {
    const sc = scene();
    const g = store.game;
    return [
      h('h2', {}, '🎬 ', sc.name || sceneId),
      F.idField(sceneId, (nid) => {
        if (!renameRef(store.game, 'scene', sceneId, nid)) return false;
        store.commit(null);
        app.navigate({ view: 'scene', id: nid });
        return true;
      }),
      F.field('Name', F.textInput(sc, 'name', lctx, { onInput: () => app.refreshNav() })),
      F.field('Description', F.textInput(sc, 'description', lctx, { multiline: true }), 'Shown when the player looks at nothing in particular.'),
      F.field('Backdrop colour', F.colorInput(sc, 'bgColor', lctx)),
      sect('Perspective',
        F.row(F.field('Far Y', num(sc.scale, 'farY')), F.field('Far scale', num(sc.scale, 'far', { step: 0.05 })),
          F.field('Near Y', num(sc.scale, 'nearY')), F.field('Near scale', num(sc.scale, 'near', { step: 0.05 }))),
        h('p', { class: 'hint' }, 'Actors are scaled between these two lines so they shrink as they walk away.')),
      sect('Lighting',
        F.row(
          F.field('Ambient tint', F.colorInput(sc.lighting, 'ambient', lctx)),
          F.field('Strength (0–1)', num(sc.lighting, 'strength', { step: 0.05, min: 0, max: 1 })),
          F.field('Vignette (0–1)', num(sc.lighting, 'vignette', { step: 0.05, min: 0, max: 1 }))),
        h('p', { class: 'hint' }, 'The ambient tint darkens and colours the whole room (try dark blue at 0.5 for night). Light and Beam shapes, drawn in 🎨 Art mode, then brighten the areas around lamps, screens and windows, actors included.')),
      sect('Player spawn',
        F.row(F.field('X', num(sc.spawn, 'x')), F.field('Y', num(sc.spawn, 'y')),
          F.field('Facing', F.selectInput(sc.spawn, 'facing', lctx, FACINGS, { rerender: false, onChange: () => {} }))),
        h('p', { class: 'hint' }, 'Default entry point. Drag the blue S marker. Exits can override it.')),
      sect('Walk area',
        h('p', { class: 'hint' }, `${sc.walkArea.polygon.length} corners, ${(sc.walkArea.blockers || []).length} blocker(s). Use the Walk area tool to drag corners, and the Blocker tool to fence off furniture.`),
        F.row(
          h('button', { type: 'button', onclick: () => { setMode('layout'); setTool('walk'); } }, '⬡ Edit walk area'),
          h('button', { type: 'button', onclick: () => { sc.walkArea.polygon = [[4, 126], [316, 126], [318, 198], [2, 198]]; store.commit(null); renderSide(); } }, 'Reset'),
          (sc.walkArea.blockers || []).length ? h('button', { type: 'button', onclick: () => { sc.walkArea.blockers = []; store.commit(null); renderSide(); } }, 'Clear blockers') : null)),
      sect('On first enter', F.actionList(sc, 'onFirstEnter', lctx)),
      sect('On every enter', F.actionList(sc, 'onEnter', lctx)),
      sect('Scene',
        F.row(
          h('button', { type: 'button', onclick: () => app.duplicateScene(sceneId) }, '⧉ Duplicate scene'),
          g.settings?.startScene === sceneId
            ? h('span', { class: 'hint' }, 'This is the start scene.')
            : confirmButton('🗑 Delete scene', () => app.deleteScene(sceneId)))),
    ];
  }

  function objectPanel(o) {
    const g = store.game;
    const charOpts = Object.entries(g.characters || {}).map(([id, c]) => ({ value: id, label: `${c.name || id} (${id})` }));
    const resizable = o.kind !== 'actor';
    return [
      h('h2', {}, KIND_ICON[o.kind] || '📦', ' ', o.name || o.id),
      F.idField(o.id, (nid) => {
        if (!renameRef(store.game, 'object', o.id, nid, { scene: sceneId })) return false;
        store.commit(null);
        sel = { kind: 'object', id: nid };
        renderSide();
        return true;
      }),
      F.field('Name', F.textInput(o, 'name', lctx, { onInput: () => renderOutline() }), 'Shown on hover: "Look at <name>".'),
      F.field('Parser aliases', F.listInput(o, 'aliases', lctx, 'e.g. screen, monitor'), 'Extra words the text parser accepts.'),
      F.row(
        F.field('Kind', F.selectInput(o, 'kind', lctx, OBJECT_KINDS, {
          onChange: () => {
            if (o.kind === 'actor') { o.character ||= charOpts[0]?.value || ''; o.dir ||= 'down'; }
            else if (!(o.w > 0)) { o.w = 24; o.h = 24; }
            store.commit(null); renderSide();
          },
        })),
        F.field('Layer', F.selectInput(o, 'layer', lctx, LAYERS, { rerender: false, onChange: () => {} }))),
      o.kind === 'actor' ? F.row(
        F.field('Character', F.selectInput(o, 'character', lctx, charOpts, { rerender: false, onChange: () => {} })),
        F.field('Facing', F.selectInput(o, 'dir', lctx, FACINGS, { rerender: false, onChange: () => {} }))) : null,
      F.row(F.field(o.kind === 'actor' ? 'Feet X' : 'X', num(o, 'x')), F.field(o.kind === 'actor' ? 'Feet Y' : 'Y', num(o, 'y')),
        resizable ? F.field('W', num(o, 'w', { min: 0 })) : null, resizable ? F.field('H', num(o, 'h', { min: 0 })) : null),
      resizable && !(o.w > 0 && o.h > 0) ? h('p', { class: 'hint warn' }, 'Zero-size: decorative only (cannot be clicked). Give it a W and H to make it interactive.') : null,
      F.row(
        F.field('Baseline', num(o, 'baseline', { optional: true }), 'Depth line (default: bottom edge)'),
        h('div', { class: 'checks' },
          F.checkbox(o, 'hidden', lctx, { label: 'Hidden at start', removeWhenDefault: true }),
          F.checkbox(o, 'approach', lctx, { label: 'Walk to it first', default: true, removeWhenDefault: true }))),
      walkToEditor(o),
      F.field('Description', F.textInput(o, 'description', lctx, { multiline: true, rows: 2 }), 'Default text for Look when no Look interaction matches.'),
      o.kind !== 'actor' ? h('div', { class: 'art-row' },
        h('span', {}, `🎨 ${(o.art || []).length} art shape(s)`),
        h('button', { type: 'button', onclick: () => enterArt(o.id) }, '✎ Edit art')) : null,
      sect('Interactions', F.interactionList(o, 'interactions', lctx)),
      sect('Object',
        F.row(
          h('button', { type: 'button', title: 'Earlier in the list = drawn first / behind', onclick: () => moveInList(scene().objects, o, -1) }, '↑ Order'),
          h('button', { type: 'button', onclick: () => moveInList(scene().objects, o, 1) }, '↓ Order'),
          h('button', { type: 'button', onclick: duplicateSelection }, '⧉ Duplicate'),
          confirmButton('🗑 Delete', deleteSelection))),
    ];
  }

  function moveInList(list, ent, dir) {
    const i = list.indexOf(ent);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    store.commit(null);
    renderSide();
  }

  function exitPanel(ex) {
    const g = store.game;
    return [
      h('h2', {}, '🚪 ', ex.name || ex.id),
      F.idField(ex.id, (nid) => {
        if ((scene().exits || []).some((x) => x.id === nid) || !LOCAL_ID_RE.test(nid)) return false;
        ex.id = nid;
        store.commit(null);
        sel = { kind: 'exit', id: nid };
        renderSide();
        return true;
      }),
      F.field('Name', F.textInput(ex, 'name', lctx, { onInput: () => renderOutline() }), 'Hover label: "Walk to <name>".'),
      F.row(
        F.field('Leads to', F.selectInput(ex, 'to', lctx, Object.entries(g.scenes).map(([id, s]) => ({ value: id, label: `${s.name || id} (${id})` })))),
        F.field('Cursor arrow', F.selectInput(ex, 'arrow', lctx, ARROWS.map((a) => ({ value: a, label: a || '(none)' })), { rerender: false, onChange: () => {} }))),
      F.row(F.field('X', num(ex, 'x')), F.field('Y', num(ex, 'y')), F.field('W', num(ex, 'w', { min: 1 })), F.field('H', num(ex, 'h', { min: 1 }))),
      ex.spawn
        ? sect('Arrive at (in the destination)',
          F.row(F.field('X', num(ex.spawn, 'x')), F.field('Y', num(ex.spawn, 'y')),
            F.field('Facing', F.selectInput(ex.spawn, 'facing', lctx, FACINGS, { allowEmpty: true, optional: true, rerender: false, onChange: () => {} }))),
          h('button', { type: 'button', class: 'mini', onclick: () => { delete ex.spawn; store.commit(null); renderInspector(); } }, "Use the destination's spawn instead"))
        : sect('Arrive at (in the destination)', h('p', { class: 'hint' }, "The destination scene's spawn point."),
          h('button', { type: 'button', onclick: () => { ex.spawn = { ...(g.scenes[ex.to]?.spawn || { x: 160, y: 175, facing: 'down' }) }; store.commit(null); renderInspector(); } }, '＋ Custom arrival point')),
      walkToEditor(ex),
      F.field('Description', F.textInput(ex, 'description', lctx, { multiline: true, rows: 2 }), 'Shown when the player looks at the exit.'),
      sect('Only passable if', F.conditionList(ex, 'if', lctx)),
      sect('When blocked', h('p', { class: 'hint' }, 'Runs instead of leaving when the conditions above fail.'), F.actionList(ex, 'blocked', lctx)),
      sect('Exit', F.row(h('button', { type: 'button', onclick: duplicateSelection }, '⧉ Duplicate'), confirmButton('🗑 Delete', deleteSelection))),
    ];
  }

  function shapePanel(s, index) {
    const spec = SHAPES[s.type];
    if (!spec) return [h('p', {}, `Unknown shape "${s.type}".`)];
    const boxKeys = ['x', 'y', 'w', 'h'];
    const boxFields = spec.fields.filter((f) => boxKeys.includes(f.key));
    const rest = spec.fields.filter((f) => !boxKeys.includes(f.key));
    const list = targetShapes();
    const t = target();
    return [
      h('h2', {}, '🎨 ', spec.label, h('small', { class: 'muted' }, ` #${index + 1} in ${t ? t.name || t.id : 'background'}`)),
      boxFields.length ? F.row(...boxFields.map((f) => F.field(f.key.toUpperCase(), num(s, f.key)))) : null,
      ...rest.map((f) => F.fieldFor(f, s, lctx)),
      sect('Effects', ...SHAPE_COMMON_FIELDS.map((f) => F.fieldFor(f, s, lctx))),
      sect('Layer', F.row(
        h('button', { type: 'button', title: 'Draw later (in front)', disabled: index === list.length - 1, onclick: () => { [list[index], list[index + 1]] = [list[index + 1], list[index]]; sel = { kind: 'shape', index: index + 1 }; store.commit(null); renderSide(); } }, '↑ Forward'),
        h('button', { type: 'button', title: 'Draw earlier (behind)', disabled: index === 0, onclick: () => { [list[index], list[index - 1]] = [list[index - 1], list[index]]; sel = { kind: 'shape', index: index - 1 }; store.commit(null); renderSide(); } }, '↓ Back'),
        h('button', { type: 'button', onclick: duplicateSelection }, '⧉ Duplicate'),
        confirmButton('🗑 Delete', deleteSelection))),
    ];
  }

  // ---------------------------------------------------------------- lifecycle
  canvas.addEventListener('mousedown', onDown);
  canvas.addEventListener('dblclick', onDblClick);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mouseleave', () => { if (!drag) hover = null; });
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('keydown', onKey);

  const ro = new ResizeObserver(() => { if (prefs.zoom === 'fit') sizeCanvas(); });
  ro.observe(canvas.parentElement);
  renderToolbar();
  renderSide();
  sizeCanvas();
  raf = requestAnimationFrame(frame);

  return {
    sceneId,
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey);
    },
    getSelection: () => (sel && sel.kind !== 'shape' ? { ...sel } : null),
    select: (s) => { if (prefs.mode !== 'layout') { prefs.mode = 'layout'; artTarget = null; renderToolbar(); } select(s); },
    onModelChange: () => renderOutline(),
  };
}
