import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, tokenize } from '../public/engine/parser.js';

const o = (id, name, aliases = []) => ({ ref: { kind: 'object', id }, name, aliases });
const x = (id, name, aliases = []) => ({ ref: { kind: 'exit', id }, name, aliases });
const it = (id, name, aliases = []) => ({ ref: { kind: 'item', id }, name, aliases });

const world = {
  objects: [
    o('monitor', 'NOC Dashboard', ['dashboard', 'screen']),
    o('machine', 'Coffee Machine', ['machine']),
    o('gus', 'Gus', ['guard']),
    o('reader', 'Badge Reader', ['reader']),
    o('lamp1', 'Desk Lamp'),
    o('lamp2', 'Floor Lamp'),
  ],
  exits: [x('toCorridor', 'Corridor'), x('toBreak', 'Break Room', ['kitchen'])],
  items: [it('mug', 'Coffee Mug', ['mug', 'cup']), it('ticket', 'Incident Ticket', ['ticket']), it('badge', 'Visitor Badge')],
};

test('tokenize lowercases and strips punctuation', () => {
  assert.deepEqual(tokenize("Look at the GUARD's hat!"), ['look', 'at', 'the', 'guards', 'hat']);
});

test('verb synonyms and articles', () => {
  assert.deepEqual(parseCommand('examine the dashboard', world), { kind: 'verb', verb: 'look', target: { kind: 'object', id: 'monitor' }, item: null });
  assert.equal(parseCommand('x screen', world).target.id, 'monitor');
  assert.equal(parseCommand('grab the mug', world).verb, 'take');
  assert.equal(parseCommand('pick up mug', world).verb, 'take');
  assert.equal(parseCommand('speak to the guard', world).target.id, 'gus');
});

test('look alone describes the room', () => {
  assert.deepEqual(parseCommand('look', world), { kind: 'verb', verb: 'look', target: null, item: null });
  assert.deepEqual(parseCommand('look around', world), { kind: 'verb', verb: 'look', target: null, item: null });
});

test('use X on Y and give X to Y', () => {
  assert.deepEqual(parseCommand('use badge on reader', world), { kind: 'verb', verb: 'use', target: { kind: 'object', id: 'reader' }, item: 'badge' });
  assert.deepEqual(parseCommand('give the ticket to gus', world), { kind: 'verb', verb: 'use', target: { kind: 'object', id: 'gus' }, item: 'ticket' });
  assert.deepEqual(parseCommand('give gus the ticket', world), { kind: 'verb', verb: 'use', target: { kind: 'object', id: 'gus' }, item: 'ticket' });
  assert.deepEqual(parseCommand('put mug in coffee machine', world), { kind: 'verb', verb: 'use', target: { kind: 'object', id: 'machine' }, item: 'mug' });
});

test('using something you do not have', () => {
  const r = parseCommand('use machine on gus', world);
  assert.equal(r.kind, 'error');
  assert.match(r.message, /don't have/);
});

test('walking resolves exits by name and alias', () => {
  assert.equal(parseCommand('go to the break room', world).target.id, 'toBreak');
  assert.equal(parseCommand('enter kitchen', world).target.id, 'toBreak');
  assert.equal(parseCommand('walk to corridor', world).verb, 'walk');
});

test('meta commands', () => {
  assert.deepEqual(parseCommand('i', world), { kind: 'meta', command: 'inventory' });
  assert.deepEqual(parseCommand('save', world), { kind: 'meta', command: 'save' });
  assert.deepEqual(parseCommand('score', world), { kind: 'meta', command: 'score' });
});

test('errors: unknown verbs, unknown nouns, ambiguity, missing objects', () => {
  assert.match(parseCommand('dance wildly', world).message, /don't know how to "dance"/);
  assert.match(parseCommand('look at the unicorn', world).message, /don't see any "unicorn"/);
  assert.match(parseCommand('look at lamp', world).message, /Which "lamp"/);
  assert.equal(parseCommand('look at desk lamp', world).target.id, 'lamp1');
  assert.match(parseCommand('take', world).message, /what\?/);
});
