import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlankGame } from '../public/shared/schema.js';
import { makeCore } from './helpers.js';

function tinyGame() {
  const g = createBlankGame({ id: 'tiny', title: 'Tiny' });
  const room = g.scenes.start;
  g.items = {
    key: { name: 'Key', interactions: [] },
    lamp: { name: 'Lamp', interactions: [{ verb: 'use', item: 'key', actions: [{ type: 'say', text: 'key+lamp' }] }] },
    gem: { name: 'Gem', description: 'Shiny.', interactions: [] },
  };
  g.variables = { opened: { type: 'bool', initial: false }, count: { type: 'number', initial: 0 } };
  room.objects.push({
    id: 'box', name: 'Box', kind: 'prop', x: 10, y: 130, w: 20, h: 20,
    interactions: [
      { verb: 'use', if: [{ type: 'var', key: 'opened', value: true }], actions: [{ type: 'say', text: 'already open' }] },
      { verb: 'use', actions: [{ type: 'setVar', key: 'opened', value: true }, { type: 'say', text: 'you open it' }, { type: 'score', points: 5, key: 'openBox' }] },
      { verb: 'use', item: 'key', actions: [{ type: 'say', text: 'key on box' }] },
      { verb: 'use', item: '*', actions: [{ type: 'say', text: 'wildcard' }] },
      { verb: 'take', actions: [{ type: 'addVar', key: 'count', amount: 2 }, { type: 'if', if: [{ type: 'var', key: 'count', op: '>=', value: 4 }], then: [{ type: 'say', text: 'big' }], else: [{ type: 'say', text: 'small' }] }] },
    ],
  });
  room.objects.push({ id: 'ghost', name: 'Ghost', kind: 'prop', x: 50, y: 130, w: 10, h: 10, hidden: true, interactions: [] });
  room.exits.push({ id: 'door', name: 'Door', x: 300, y: 50, w: 20, h: 70, to: 'start', spawn: { x: 20, y: 170 }, if: [{ type: 'var', key: 'opened', value: true }], blocked: [{ type: 'say', text: 'locked' }] });
  g.dialogues = {
    chat: {
      start: 'a',
      nodes: {
        a: {
          lines: [{ speaker: 'player', text: 'hello' }],
          choices: [
            { id: 'q1', text: 'Once', once: true, goto: 'a' },
            { id: 'q2', text: 'Gated', if: [{ type: 'var', key: 'opened', value: true }], goto: 'b' },
            { id: 'bye', text: 'Bye', goto: '' },
          ],
        },
        b: { lines: [{ speaker: '', text: 'in b' }], actions: [{ type: 'giveItem', item: 'gem' }], next: '' },
      },
    },
  };
  room.objects.push({ id: 'npc', name: 'Npc', kind: 'prop', x: 80, y: 130, w: 10, h: 10, interactions: [{ verb: 'talk', actions: [{ type: 'dialogue', dialogue: 'chat' }] }] });
  return g;
}

const obj = (id) => ({ kind: 'object', id });
const last = (host) => host.lines.at(-1);

test('first matching interaction wins, conditions gate later ones', async () => {
  const { core, host } = makeCore(tinyGame());
  await core.start();
  await core.perform({ verb: 'use', target: obj('box') });
  assert.equal(last(host), 'you open it');
  await core.perform({ verb: 'use', target: obj('box') });
  assert.equal(last(host), 'already open');
});

test('use item: exact item match beats wildcard; wildcard beats default', async () => {
  const { core, host } = makeCore(tinyGame());
  await core.start();
  core.state.inventory.push('key', 'gem');
  await core.perform({ verb: 'use', target: obj('box'), item: 'key' });
  assert.equal(last(host), 'key on box');
  await core.perform({ verb: 'use', target: obj('box'), item: 'gem' });
  assert.equal(last(host), 'wildcard');
});

test('items not held are ignored for use-with', async () => {
  const { core, host } = makeCore(tinyGame());
  await core.start();
  await core.perform({ verb: 'use', target: obj('box'), item: 'key' });
  assert.equal(last(host), 'you open it');
});

test('item-on-item combination is symmetric', async () => {
  const { core, host } = makeCore(tinyGame());
  await core.start();
  core.state.inventory.push('key', 'lamp');
  await core.perform({ verb: 'use', target: { kind: 'item', id: 'lamp' }, item: 'key' });
  assert.equal(last(host), 'key+lamp');
  await core.perform({ verb: 'use', target: { kind: 'item', id: 'key' }, item: 'lamp' });
  assert.equal(last(host), 'key+lamp');
});

test('default responses interpolate {name}; look falls back to description', async () => {
  const g = tinyGame();
  g.defaults.talk = '{name} ignores you.';
  const { core, host } = makeCore(g);
  await core.start();
  await core.perform({ verb: 'talk', target: obj('box') });
  assert.equal(last(host), 'Box ignores you.');
  core.state.inventory.push('gem');
  await core.perform({ verb: 'look', target: { kind: 'item', id: 'gem' } });
  assert.equal(last(host), 'Shiny.');
});

test('score is awarded once per key', async () => {
  const { core } = makeCore(tinyGame());
  await core.start();
  assert.equal(core.maxScore, 5);
  await core.perform({ verb: 'use', target: obj('box') });
  core.state.vars.opened = false;
  await core.perform({ verb: 'use', target: obj('box') });
  assert.equal(core.score, 5);
});

test('addVar and if/else branch', async () => {
  const { core, host } = makeCore(tinyGame());
  await core.start();
  await core.perform({ verb: 'take', target: obj('box') });
  assert.equal(last(host), 'small');
  await core.perform({ verb: 'take', target: obj('box') });
  assert.equal(last(host), 'big');
  assert.equal(core.state.vars.count, 4);
});

test('hidden objects cannot be interacted with', async () => {
  const { core, host } = makeCore(tinyGame());
  await core.start();
  const n = host.lines.length;
  await core.perform({ verb: 'look', target: obj('ghost') });
  assert.equal(host.lines.length, n);
});

test('exits run blocked actions until their conditions pass', async () => {
  const { core, host } = makeCore(tinyGame());
  await core.start();
  await core.perform({ verb: 'walk', target: { kind: 'exit', id: 'door' } });
  assert.equal(last(host), 'locked');
  core.state.vars.opened = true;
  await core.perform({ verb: 'walk', target: { kind: 'exit', id: 'door' } });
  assert.deepEqual([core.state.player.x, core.state.player.y], [20, 170]);
});

test('dialogue: once-only choices disappear, gated choices appear, player speaks choices', async () => {
  const g = tinyGame();
  const { core, host } = makeCore(g, ['Once', 'Bye']);
  await core.start();
  await core.perform({ verb: 'talk', target: obj('npc') });
  assert.deepEqual(host.choicesSeen[0], ['Once', 'Bye']);
  assert.deepEqual(host.choicesSeen[1], ['Bye'], 'once-only choice is gone on loop-back');
  assert.ok(host.lines.includes('Hero: Once'), 'player speaks the chosen line');

  core.state.vars.opened = true;
  const { core: c2, host: h2 } = makeCore(g, ['Gated']);
  await c2.start();
  c2.state.vars.opened = true;
  await c2.perform({ verb: 'talk', target: obj('npc') });
  assert.ok(h2.lines.includes('in b'));
  assert.ok(c2.has('gem'), 'node actions run');
});

test('snapshot / restore round-trips state', async () => {
  const { core } = makeCore(tinyGame());
  await core.start();
  await core.perform({ verb: 'use', target: obj('box') });
  const snap = core.snapshot();
  core.state.vars.opened = false;
  core.state.inventory.push('gem');
  core.restore(snap);
  assert.equal(core.state.vars.opened, true);
  assert.deepEqual(core.state.inventory, []);
});

test('busy guard: a second perform during an interaction is ignored', async () => {
  const g = tinyGame();
  let release;
  const { core } = makeCore(g);
  core.host.say = () => new Promise((r) => { release = r; });
  await core.start();
  const p = core.perform({ verb: 'use', target: obj('box') });
  assert.equal(await core.perform({ verb: 'take', target: obj('box') }), false);
  while (!release) await new Promise((r) => setImmediate(r));
  release();
  await p;
  assert.equal(core.state.vars.count, 0);
});
