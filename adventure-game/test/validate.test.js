import test from 'node:test';
import assert from 'node:assert/strict';
import { validateGame, assertGameShape } from '../public/shared/validate.js';
import { renameRef, findUsages, computeMaxScore } from '../public/shared/walk.js';
import { createBlankGame } from '../public/shared/schema.js';
import { loadSample } from './helpers.js';

test('the sample game validates cleanly', () => {
  const r = validateGame(loadSample());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.stats.scenes, 5);
  assert.equal(r.stats.maxScore, 71);
});

test('a blank game validates cleanly', () => {
  const r = validateGame(createBlankGame({ id: 'x', title: 'X' }));
  assert.deepEqual(r.errors, []);
});

test('broken references are reported with navigation hints', () => {
  const g = loadSample();
  g.scenes.corridor.exits[0].to = 'nowhere';
  g.scenes.bullpen.objects.find((o) => o.id === 'printout').interactions[1].actions[0].item = 'ghost-item';
  g.dialogues.dana.nodes.menu.choices[0].goto = 'missing-node';
  g.settings.startScene = 'nope';
  const r = validateGame(g);
  const msgs = r.errors.map((e) => e.msg).join('\n');
  assert.match(msgs, /unknown scene "nowhere"/);
  assert.match(msgs, /unknown item "ghost-item"/);
  assert.match(msgs, /unknown node "missing-node"/);
  assert.match(msgs, /Start scene "nope"/);
  const itemErr = r.errors.find((e) => e.msg.includes('ghost-item'));
  assert.deepEqual(itemErr.nav, { view: 'scene', id: 'bullpen', select: { kind: 'object', id: 'printout' } });
});

test('undeclared variables and unknown action types', () => {
  const g = createBlankGame({ id: 'x', title: 'X' });
  g.scenes.start.onEnter.push({ type: 'setVar', key: 'mystery', value: 1 }, { type: 'teleport' });
  const r = validateGame(g);
  assert.ok(r.warnings.some((w) => w.msg.includes('"mystery" is used but not declared')));
  assert.ok(r.errors.some((e) => e.msg.includes('Unknown action type "teleport"')));
});

test('assertGameShape rejects non-games', () => {
  assert.throws(() => assertGameShape(null), /JSON object/);
  assert.throws(() => assertGameShape({ meta: {}, settings: {} }), /scenes/);
  assert.throws(() => assertGameShape({ meta: {}, settings: {}, scenes: { a: { objects: {} } } }), /objects must be an array/);
});

test('renameRef rewrites every reference', () => {
  const g = loadSample();
  assert.ok(renameRef(g, 'item', 'ticket', 'inc-ticket'));
  assert.ok(g.items['inc-ticket'] && !g.items.ticket);
  assert.equal(findUsages(g, 'item', 'ticket').length, 0);
  assert.ok(findUsages(g, 'item', 'inc-ticket').length >= 3);

  assert.ok(renameRef(g, 'scene', 'corridor', 'hallway'));
  assert.equal(g.scenes.bullpen.exits[0].to, 'hallway');

  assert.ok(renameRef(g, 'object', 'printout', 'paper', { scene: 'bullpen' }));
  assert.ok(g.scenes.bullpen.objects.some((o) => o.id === 'paper'));

  assert.ok(renameRef(g, 'node', 'menu', 'hub', { dialogue: 'dana' }));
  assert.equal(g.dialogues.dana.nodes.root.next, 'hub');

  assert.ok(renameRef(g, 'character', 'dana', 'dana-lead'));
  assert.equal(g.scenes.bullpen.objects.find((o) => o.id === 'dana').character, 'dana-lead');

  assert.equal(renameRef(g, 'scene', 'bullpen', 'warroom'), false, 'refuses to clobber an existing id');
  assert.deepEqual(validateGame(g).errors, []);
});

test('max score honours an explicit override', () => {
  const g = loadSample();
  g.meta.maxScore = 100;
  assert.equal(computeMaxScore(g), 100);
});
