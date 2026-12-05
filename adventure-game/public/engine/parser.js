// A small classic-adventure text parser. It turns sentences such as
//   "look at the monitor", "give ticket to gus", "use badge on reader",
//   "go to break room", "pick up mug", "i", "save"
// into the same commands the point-and-click interface produces.
// DOM-free so it can be unit tested.

const VERB_PHRASES = [
  // multi-word first so they win over single words
  ['pick up', 'take'], ['look at', 'look'], ['look in', 'look'], ['talk to', 'talk'], ['speak to', 'talk'],
  ['speak with', 'talk'], ['talk with', 'talk'], ['chat with', 'talk'], ['walk to', 'walk'], ['go to', 'walk'],
  ['turn on', 'use'], ['turn off', 'use'], ['switch on', 'use'], ['plug in', 'use'], ['log in', 'use'],
  ['log into', 'use'], ['wake up', 'talk'],
  ['look', 'look'], ['l', 'look'], ['examine', 'look'], ['x', 'look'], ['inspect', 'look'], ['read', 'look'],
  ['check', 'look'], ['view', 'look'], ['search', 'look'], ['watch', 'look'],
  ['take', 'take'], ['get', 'take'], ['grab', 'take'], ['steal', 'take'], ['collect', 'take'], ['pocket', 'take'],
  ['use', 'use'], ['open', 'use'], ['close', 'use'], ['push', 'use'], ['press', 'use'], ['pull', 'use'],
  ['operate', 'use'], ['insert', 'use'], ['put', 'use'], ['place', 'use'], ['drink', 'use'], ['eat', 'use'],
  ['unlock', 'use'], ['swap', 'use'], ['replace', 'use'], ['install', 'use'], ['type', 'use'], ['fill', 'use'],
  ['brew', 'use'], ['make', 'use'], ['swipe', 'use'], ['scan', 'use'], ['show', 'use'], ['hand', 'use'],
  ['offer', 'use'], ['wake', 'talk'], ['touch', 'use'], ['restart', 'use'], ['fix', 'use'], ['repair', 'use'],
  ['talk', 'talk'], ['speak', 'talk'], ['ask', 'talk'], ['chat', 'talk'], ['greet', 'talk'], ['call', 'talk'],
  ['walk', 'walk'], ['go', 'walk'], ['enter', 'walk'], ['exit', 'walk'], ['leave', 'walk'], ['move', 'walk'],
  ['head', 'walk'], ['run', 'walk'],
  ['give', 'give'],
];

const META = {
  i: 'inventory', inv: 'inventory', inventory: 'inventory', items: 'inventory',
  score: 'score', points: 'score',
  help: 'help', '?': 'help', hint: 'help',
  save: 'save', restore: 'restore', load: 'restore', restart: 'restart', 'new game': 'restart',
  quit: 'quit', menu: 'quit',
};

const STOP = new Set(['the', 'a', 'an', 'at', 'to', 'some', 'my', 'your', 'this', 'that', 'please', 'into', 'in', 'up', 'of', 'around']);
const JOINERS = ['on', 'with', 'onto', 'to', 'into', 'in', 'at', 'under', 'through', 'over', 'against'];

export function tokenize(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9?'\s-]/g, ' ')
    .replace(/'/g, '')
    .split(/\s+/)
    .filter(Boolean);
}

function words(phrase) {
  return tokenize(phrase).filter((w) => !STOP.has(w));
}

/** Score how well a noun phrase matches a candidate's name/aliases. */
function matchScore(phraseWords, cand) {
  if (!phraseWords.length) return 0;
  let best = 0;
  for (const label of [cand.name, ...(cand.aliases || [])]) {
    const lw = words(label);
    if (!lw.length) continue;
    let hits = 0;
    for (const w of phraseWords) {
      if (lw.includes(w) || lw.some((l) => (l.length > 3 && w.length > 3 && (l.startsWith(w) || w.startsWith(l))) || l === `${w}s` || w === `${l}s`)) hits++;
    }
    if (!hits) continue;
    // Prefer labels where every phrase word matched, then tighter labels.
    const s = hits * 10 + (hits === phraseWords.length ? 5 : 0) - Math.abs(lw.length - phraseWords.length);
    if (hits === phraseWords.length && lw.join(' ') === phraseWords.join(' ')) best = Math.max(best, s + 20);
    else best = Math.max(best, s);
  }
  return best;
}

/**
 * Resolve a noun phrase. `pools` is an ordered list of candidate arrays.
 * Returns { ref, name } | { error } | null (empty phrase).
 */
export function resolveNoun(phrase, pools) {
  const pw = words(phrase);
  if (!pw.length) return null;
  let best = null;
  let bestScore = 0;
  let tie = false;
  for (const pool of pools) {
    for (const cand of pool) {
      const s = matchScore(pw, cand);
      if (s > bestScore) { best = cand; bestScore = s; tie = false; }
      else if (s === bestScore && s > 0 && best && cand.ref.id !== best.ref.id) tie = true;
    }
  }
  if (!best) return { error: `You don't see any "${pw.join(' ')}" here.` };
  if (tie) return { error: `Which "${pw.join(' ')}" do you mean?` };
  return { ref: best.ref, name: best.name };
}

function splitVerb(tokens) {
  const text = tokens.join(' ');
  for (const [phrase, verb] of VERB_PHRASES) {
    if (text === phrase || text.startsWith(phrase + ' ')) {
      return { verb, phrase, rest: text.slice(phrase.length).trim() };
    }
  }
  return null;
}

function splitTwoNouns(rest, joiners = JOINERS) {
  const t = rest.split(/\s+/);
  for (let i = 1; i < t.length; i++) {
    if (joiners.includes(t[i])) return [t.slice(0, i).join(' '), t.slice(i + 1).join(' ')];
  }
  return [rest, ''];
}

/**
 * Parse a command.
 * world: { objects: [{ref,name,aliases}], exits: [...], items: [...] }
 * Returns one of:
 *   { kind: 'verb', verb, target: ref|null, item: itemId|null }
 *   { kind: 'meta', command }
 *   { kind: 'error', message }
 */
export function parseCommand(input, world) {
  const tokens = tokenize(input);
  if (!tokens.length) return { kind: 'error', message: 'Say again?' };
  const joined = tokens.join(' ');
  if (META[joined]) return { kind: 'meta', command: META[joined] };
  if (['look', 'l', 'look around'].includes(joined)) return { kind: 'verb', verb: 'look', target: null, item: null };

  const sv = splitVerb(tokens);
  if (!sv) return { kind: 'error', message: `I don't know how to "${tokens[0]}".` };
  const { objects = [], exits = [], items = [] } = world || {};
  const scenePool = [...objects, ...exits];

  if (sv.verb === 'give' || sv.verb === 'use') {
    let [a, b] = splitTwoNouns(sv.rest);
    let reversed = false;
    // "give gus the ticket" -> try both orders when there is no joiner
    if (sv.verb === 'give' && !b) {
      const t = sv.rest.split(/\s+/);
      for (let i = 1; i < t.length; i++) {
        const target = resolveNoun(t.slice(0, i).join(' '), [scenePool]);
        const item = resolveNoun(t.slice(i).join(' '), [items]);
        if (target?.ref && item?.ref) { a = t.slice(i).join(' '); b = t.slice(0, i).join(' '); reversed = true; break; }
      }
      if (!reversed) return { kind: 'error', message: 'Give what to whom?' };
    }
    if (!a) return { kind: 'error', message: sv.verb === 'give' ? 'Give what?' : 'Use what?' };
    if (b) {
      const item = resolveNoun(a, [items]);
      if (!item) return { kind: 'error', message: 'Use what?' };
      if (item.error) {
        const elsewhere = resolveNoun(a, [scenePool]);
        return { kind: 'error', message: elsewhere?.ref ? `You don't have the ${elsewhere.name}.` : item.error };
      }
      const target = resolveNoun(b, [scenePool, items]);
      if (!target || target.error) return { kind: 'error', message: target?.error || 'On what?' };
      return { kind: 'verb', verb: 'use', target: target.ref, item: item.ref.id };
    }
    const target = resolveNoun(a, [scenePool, items]);
    if (target?.error) return { kind: 'error', message: target.error };
    return { kind: 'verb', verb: 'use', target: target.ref, item: null };
  }

  if (!sv.rest) {
    if (sv.verb === 'look') return { kind: 'verb', verb: 'look', target: null, item: null };
    return { kind: 'error', message: `${sv.phrase[0].toUpperCase()}${sv.phrase.slice(1)} what?` };
  }

  const pools = sv.verb === 'walk' ? [exits, objects] : sv.verb === 'take' ? [objects, items] : [objects, exits, items];
  const target = resolveNoun(sv.rest, pools);
  if (!target) return { kind: 'error', message: 'What?' };
  if (target.error) return { kind: 'error', message: target.error };
  return { kind: 'verb', verb: sv.verb, target: target.ref, item: null };
}
