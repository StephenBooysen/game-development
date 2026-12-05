import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameCore } from '../public/engine/core.js';
import { parseCommand } from '../public/engine/parser.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadSample() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'games', 'five-nines', 'game.json'), 'utf8'));
}

/**
 * A scripted host: records everything said, answers dialogue choices from a
 * queue (substring match), or picks the last option (usually "bye").
 */
export function makeHost(choices = []) {
  const host = {
    lines: [],
    choicesSeen: [],
    dead: null,
    won: null,
    say({ text, name }) { host.lines.push(name ? `${name}: ${text}` : text); },
    choose(opts) {
      host.choicesSeen.push(opts);
      const want = choices.shift();
      if (want === undefined) return opts.length - 1;
      const i = opts.findIndex((o) => o.includes(want));
      if (i < 0) throw new Error(`choice "${want}" not offered: ${JSON.stringify(opts)}`);
      return i;
    },
    gameOver(info) { host.dead = info; },
    win(info) { host.won = info; },
  };
  return host;
}

export function makeCore(game, choices) {
  const host = makeHost(choices);
  return { core: new GameCore(game, host), host };
}

/** Run a typed command through the parser and the core. */
export async function cmd(core, text) {
  const r = parseCommand(text, core.parserWorld());
  if (r.kind !== 'verb') throw new Error(`"${text}" did not parse to a verb: ${JSON.stringify(r)}`);
  await core.perform({ verb: r.verb, target: r.target, item: r.item });
  return r;
}
