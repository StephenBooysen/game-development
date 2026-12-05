// Plays the sample game end to end through the text parser, exactly as a
// player typing commands would. If this passes, Five Nines is winnable.

import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSample, makeCore, cmd } from './helpers.js';
import { parseCommand } from '../public/engine/parser.js';

const WALKTHROUGH = [
  'look at dashboard',
  'talk to dana',
  'look at keyboard',
  'take sticky note',
  'take mug',
  'take duck',
  'use sticky note on workstation',
  'take printout',
  'go to corridor',
  'give ticket to gus',
  'use badge on reader',
  'go to break room',
  'open cupboard',
  'take beans',
  'put beans in coffee machine',
  'use mug on coffee machine',
  'go to corridor',
  'go to war room',
  'give coffee to morgan',
  'go to corridor',
  'go to break room',
  'talk to sam',
  'go to corridor',
  'go to data center',
  'use key on rack',
  'use ssd on rack',
  'use cart',
];

test('Five Nines can be completed with maximum score via the parser', async () => {
  const game = loadSample();
  const { core, host } = makeCore(game, ["I'm on it", 'spare SSD', 'Bye']);
  await core.start();
  assert.equal(core.state.scene, 'bullpen');
  assert.ok(host.lines.some((l) => l.includes('SEV-1')), 'intro plays');

  for (const line of WALKTHROUGH) {
    assert.equal(core.state.over, null, `game ended early before "${line}"`);
    await cmd(core, line);
  }

  assert.equal(core.state.over, 'won');
  assert.equal(host.won?.title, 'Incident Resolved');
  assert.equal(core.state.vars.checkoutStatus, 'UP');
  assert.equal(core.state.scene, 'bullpen', 'finale returns to the bullpen');
  assert.equal(core.maxScore, 71);
  assert.equal(core.score, core.maxScore, `score ${core.score}/${core.maxScore}; awarded ${JSON.stringify(core.state.awarded)}`);
});

test('locked doors and gated puzzles block until solved', async () => {
  const { core, host } = makeCore(loadSample());
  await core.start({ scene: 'corridor' });
  await cmd(core, 'go to data center');
  assert.equal(core.state.scene, 'corridor');
  assert.match(host.lines.at(-1), /No ticket, no entry/);

  await core.start({ scene: 'breakroom' });
  const r = parseCommand('take beans', core.parserWorld());
  assert.equal(r.kind, 'error', 'beans are hidden until the cupboard opens');
  assert.match(r.message, /don't see/);
  await cmd(core, 'use mug on coffee machine').catch(() => {});
  assert.equal(core.has('coffee'), false);
});

test('the rubber duck gives context-sensitive hints', async () => {
  const { core, host } = makeCore(loadSample());
  await core.start({ scene: 'bullpen' });
  await cmd(core, 'take duck');
  await cmd(core, 'talk to duck');
  assert.match(host.lines.at(-1), /dashboard/);
  await cmd(core, 'look at dashboard');
  await cmd(core, 'talk to duck');
  assert.match(host.lines.at(-1), /keyboards/);
});

test('pressing the EPO button is fatal and halts the action list', async () => {
  const { core, host } = makeCore(loadSample());
  await core.start({ scene: 'datacenter' });
  await cmd(core, 'press the big red button');
  assert.equal(core.state.over, 'dead');
  assert.equal(host.dead?.title, 'Region Offline');
  // further commands are ignored once the game is over
  const before = core.state.moves;
  assert.equal(await core.perform({ verb: 'look', target: null }), false);
  assert.equal(core.state.moves, before);
});

test("eating Dana's lunch is fatal; undo via snapshot restores play", async () => {
  const { core, host } = makeCore(loadSample());
  await core.start({ scene: 'breakroom' });
  await cmd(core, 'open fridge');
  const snap = core.snapshot();
  await cmd(core, 'eat lunch');
  assert.equal(core.state.over, 'dead');
  assert.equal(host.dead?.title, 'Lunch Incident');
  core.restore(snap);
  assert.equal(core.state.over, null);
  assert.equal(core.state.vars.fridgeOpen, true);
});
