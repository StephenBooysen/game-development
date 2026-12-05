// Plays "Breach at Vesper Ring" end to end through the text parser, and checks
// both deaths. If these pass, the game is winnable with maximum score.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeCore, cmd, ROOT } from './helpers.js';

const loadVesper = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'games', 'vesper-ring', 'game.json'), 'utf8'));

const WALKTHROUGH = [
  'talk to intercom',
  'go to corridor',
  'go to flight control',
  'look at ring map',
  'take coffee maker',
  'talk to iris',
  'give coffee to iris',
  'go to corridor',
  'go to engineering',
  'take spanner',
  'take sealant',
  'use spanner on plate',
  'use lockout on breaker',
  'go to corridor',
  'go to sector four airlock',
  'take locker',
  'take tether',
  'go to outer hatch',
  'use sealant on patch',
  'use patch on breach',
  'go to airlock',
  'go to corridor',
  'go to flight control',
];

test('Breach at Vesper Ring can be won with maximum score via the parser', async () => {
  const game = loadVesper();
  // briefing menu: plan, then "how are you" (trust+score), then leave; finale: get coffee
  const { core, host } = makeCore(game, ['What do I need', 'How are you', "I'm on it", 'get coffee']);
  await core.start();
  assert.equal(core.state.scene, 'quarters');
  assert.ok(host.lines.some((l) => l.includes('HULL BREACH')), 'intro plays');

  for (const line of WALKTHROUGH) {
    assert.equal(core.state.over, null, `game ended early before "${line}"`);
    await cmd(core, line);
  }

  assert.equal(host.dead, null);
  assert.ok(host.won, 'the game is won');
  const score = Object.values(core.state.awarded).reduce((a, b) => a + b, 0);
  assert.equal(score, 90, 'maximum score');
  assert.equal(core.state.vars.iris_smitten, true, 'Iris falls for Ren');
  assert.equal(core.state.vars.sealed, true);
});

test('the corridor door to Sector Four is blocked until the airlock has power', async () => {
  const game = loadVesper();
  const { core } = makeCore(game, ['Bye']);
  await core.start();
  await cmd(core, 'talk to intercom');
  await cmd(core, 'go to corridor');
  await cmd(core, 'go to sector four airlock');
  assert.equal(core.state.scene, 'corridor', 'still in the corridor');
});

// Path to the airlock with the power on, and no gear in hand yet.
const TO_AIRLOCK = [
  'talk to intercom', 'go to corridor', 'go to flight control', 'talk to iris', 'go to corridor',
  'go to engineering', 'use lockout on breaker', 'go to corridor', 'go to sector four airlock',
];

test('opening the outer hatch without a suit is fatal', async () => {
  const game = loadVesper();
  const { core, host } = makeCore(game, ["I'm on it"]);
  await core.start();
  for (const c of TO_AIRLOCK) await cmd(core, c);
  await cmd(core, 'go to outer hatch');
  assert.equal(host.dead?.title, 'Vacuum');
});

test('going outside in a suit but without the tether is fatal', async () => {
  const game = loadVesper();
  const { core, host } = makeCore(game, ["I'm on it"]);
  await core.start();
  for (const c of TO_AIRLOCK) await cmd(core, c);
  await cmd(core, 'take locker');
  await cmd(core, 'go to outer hatch');
  assert.equal(host.dead?.title, 'Adrift');
});

test('a suit without a tether is stopped at the hatch, not killed', async () => {
  const game = loadVesper();
  const { core, host } = makeCore(game, ["I'm on it"]);
  await core.start();
  for (const c of TO_AIRLOCK) await cmd(core, c);
  await cmd(core, 'take locker');
  assert.equal(core.state.scene, 'airlock');
  assert.equal(host.dead, null);
});
