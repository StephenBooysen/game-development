import test from 'node:test';
import assert from 'node:assert/strict';
import { SHAPES, defaultShape, defaultAppearance, OUTFITS, HAIR_STYLES, createBlankGame } from '../public/shared/schema.js';
import { shapeBounds, isDeferredLight } from '../public/shared/render.js';
import { validateGame } from '../public/shared/validate.js';
import { loadSample } from './helpers.js';

const blankWith = (shapes, lighting) => {
  const g = createBlankGame({ id: 'gfx', title: 'Gfx' });
  const sc = Object.values(g.scenes)[0];
  sc.background.push(...shapes);
  if (lighting !== undefined) sc.lighting = lighting;
  return g;
};

test('every shape type has a default that validates cleanly', () => {
  const shapes = Object.keys(SHAPES).map((t) => defaultShape(t, 10, 20, 40, 30));
  const r = validateGame(blankWith(shapes, { ambient: '#203060', strength: 0.5, vignette: 0.3 }));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('the new light, beam, shadow and particle shapes have sensible defaults', () => {
  const light = defaultShape('light', 0, 0, 20, 10);
  assert.equal(light.blend, 'screen');
  assert.ok(light.intensity > 0 && light.intensity <= 1);
  const beam = defaultShape('beam', 10, 10, 20, 40);
  assert.equal(beam.points.length, 4);
  assert.equal(defaultShape('shadow', 0, 0, 10, 4).color, '#000000');
  assert.equal(defaultShape('particles', 0, 0, 10, 10).kind, 'dust');
});

test('beam bounds cover all of its points, and only additive lights are deferred', () => {
  const b = shapeBounds({ type: 'beam', points: [[10, 0], [30, 0], [50, 40], [-10, 40]] });
  assert.deepEqual(b, { x: -10, y: 0, w: 60, h: 40 });
  assert.equal(isDeferredLight({ type: 'light', blend: 'screen' }), true);
  assert.equal(isDeferredLight({ type: 'beam', blend: 'add' }), true);
  assert.equal(isDeferredLight({ type: 'light', blend: 'multiply' }), false);
  assert.equal(isDeferredLight({ type: 'rect' }), false);
});

test('unknown textures, blends and particle kinds are warnings, not errors', () => {
  const r = validateGame(blankWith([
    { type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#ffffff', texture: 'plaid' },
    { type: 'light', x: 0, y: 0, w: 10, h: 10, color: '#ffffff', intensity: 0.5, blend: 'glow' },
    { type: 'particles', x: 0, y: 0, w: 10, h: 10, kind: 'confetti', count: 5, color: '#ffffff' },
  ]));
  assert.deepEqual(r.errors, []);
  const paths = r.warnings.map((w) => w.path);
  assert.ok(paths.some((p) => p.endsWith('.texture')), paths.join());
  assert.ok(paths.some((p) => p.endsWith('.blend')), paths.join());
  assert.ok(paths.some((p) => p.endsWith('.kind')), paths.join());
});

test('scene lighting values are range-checked', () => {
  const r = validateGame(blankWith([], { ambient: '#000000', strength: 2, vignette: -1 }));
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings.filter((w) => w.path.includes('.lighting.')).length, 2);
  assert.ok(validateGame(blankWith([], 'dark')).errors.some((e) => e.path.endsWith('.lighting')));
});

test('the sample game uses the new graphics features', () => {
  const g = loadSample();
  for (const sc of Object.values(g.scenes)) {
    assert.ok(sc.lighting && typeof sc.lighting.strength === 'number', `${sc.name} has lighting`);
  }
  const all = Object.values(g.scenes).flatMap((sc) => [...sc.background, ...sc.objects.flatMap((o) => o.art || [])]);
  for (const t of ['light', 'beam', 'shadow', 'particles']) assert.ok(all.some((s) => s.type === t), `uses ${t}`);
  assert.ok(all.some((s) => s.texture), 'uses textures');
  const outfits = new Set(Object.values(g.characters).map((c) => c.appearance.outfit));
  assert.ok(outfits.size >= 4, `varied outfits: ${[...outfits]}`);
  for (const c of Object.values(g.characters)) {
    assert.ok(OUTFITS.includes(c.appearance.outfit), c.name);
    assert.ok(HAIR_STYLES.includes(c.appearance.hairStyle), c.name);
  }
  assert.ok(OUTFITS.includes(defaultAppearance().outfit));
});
