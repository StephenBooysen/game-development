import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../public/designer/store.js';

const fresh = () => store.load('t', { meta: { title: 'A' }, scenes: { s: { name: 'S' } } });

test('commit records undo steps and marks the document dirty', () => {
  fresh();
  assert.equal(store.dirty, false);
  store.game.meta.title = 'B';
  store.commit(null);
  assert.equal(store.dirty, true);
  assert.equal(store.undoStack.length, 1);
  store.commit(null); // no change: no new step
  assert.equal(store.undoStack.length, 1);
});

test('undo and redo restore whole documents', () => {
  fresh();
  store.game.meta.title = 'B';
  store.commit(null);
  store.game.scenes.t = { name: 'T' };
  store.commit(null);
  assert.ok(store.undo());
  assert.equal(store.game.meta.title, 'B');
  assert.equal(store.game.scenes.t, undefined);
  assert.ok(store.undo());
  assert.equal(store.game.meta.title, 'A');
  assert.equal(store.dirty, false, 'back to the saved state');
  assert.equal(store.undo(), false);
  assert.ok(store.redo());
  assert.ok(store.redo());
  assert.equal(store.game.scenes.t.name, 'T');
  assert.equal(store.redo(), false);
});

test('commits with the same key coalesce into one undo step', () => {
  fresh();
  for (const t of ['H', 'He', 'Hel', 'Hell', 'Hello']) {
    store.game.meta.title = t;
    store.commit('title');
  }
  assert.equal(store.undoStack.length, 1);
  store.game.meta.title = 'Other';
  store.commit('other');
  assert.equal(store.undoStack.length, 2);
  store.undo();
  assert.equal(store.game.meta.title, 'Hello');
});

test('a new edit clears the redo stack', () => {
  fresh();
  store.game.meta.title = 'B';
  store.commit(null);
  store.undo();
  assert.equal(store.redoStack.length, 1);
  store.game.meta.title = 'C';
  store.commit(null);
  assert.equal(store.redoStack.length, 0);
});

test('markSaved makes the current document the clean baseline', () => {
  fresh();
  store.game.meta.title = 'B';
  store.commit(null);
  store.markSaved();
  assert.equal(store.dirty, false);
  store.undo();
  assert.equal(store.dirty, true, 'undoing past a save is a change');
});

test('listeners hear change, replace and saved events', () => {
  const seen = [];
  const off = store.on((t) => seen.push(t));
  fresh();
  store.game.meta.title = 'B';
  store.commit(null);
  store.undo();
  store.markSaved();
  off();
  store.commit(null);
  assert.deepEqual(seen, ['replace', 'change', 'replace', 'saved']);
});
