// GameCore: every game rule, no DOM. The runtime (or a test) supplies a
// "host" object that does the presentation; every host method is optional
// and may return a Promise:
//
//   say({text, speaker, name, color})     choose([texts]) -> index
//   approach({kind, id})                  walkTo(x, y)
//   actorWalk(sceneId, objectId, x, y)    wait(ms)        sound(name)
//   sceneChanged(sceneId)                 stateChanged()  itemRemoved(id)
//   gameOver({title, text})               win({title, text})

import { DEFAULT_RESPONSES } from '../shared/schema.js';
import { computeMaxScore } from '../shared/walk.js';

/** Thrown internally to stop an action list (death, win, restore). */
export class Halt extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const clone = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);

function defaultForType(type) {
  if (type === 'number') return 0;
  if (type === 'text') return '';
  return false;
}

function normalise(v, like) {
  if (v !== undefined && v !== null) return v;
  if (typeof like === 'number') return 0;
  if (typeof like === 'string') return '';
  return false;
}

export function compare(a, op, b) {
  a = normalise(a, b);
  switch (op || '==') {
    // Loose on purpose: designers type "3" and mean 3.
    // eslint-disable-next-line eqeqeq
    case '==': return a == b;
    // eslint-disable-next-line eqeqeq
    case '!=': return a != b;
    case '>': return Number(a) > Number(b);
    case '>=': return Number(a) >= Number(b);
    case '<': return Number(a) < Number(b);
    case '<=': return Number(a) <= Number(b);
    default: return false;
  }
}

export class GameCore {
  constructor(game, host = {}) {
    this.game = game;
    this.host = host;
    this.state = null;
    this.busy = false;
    this.maxScore = computeMaxScore(game);
    this.defaults = { ...DEFAULT_RESPONSES, ...(game.defaults || {}) };
    this.log = [];
  }

  // ------------------------------------------------------------ state

  newState() {
    const g = this.game;
    const vars = {};
    for (const [k, v] of Object.entries(g.variables || {})) {
      vars[k] = clone(v?.initial ?? defaultForType(v?.type));
    }
    const sceneId = g.settings?.startScene;
    const spawn = g.scenes?.[sceneId]?.spawn || { x: 160, y: 180, facing: 'down' };
    return {
      version: 1,
      scene: sceneId,
      player: { x: spawn.x, y: spawn.y, facing: spawn.facing || 'down' },
      vars,
      inventory: [],
      objects: {},
      visited: {},
      awarded: {},
      used: {},
      over: null,
      moves: 0,
    };
  }

  /** Start a new game. `scene` jumps straight to a scene (playtest), skipping onStart. */
  async start({ scene } = {}) {
    this.state = this.newState();
    this.busy = true;
    try {
      if (scene && this.game.scenes?.[scene]) {
        await this.enterScene(scene, null);
      } else {
        await this.host.sceneChanged?.(this.state.scene);
        await this.run(this.game.settings?.onStart, {});
        await this.enterScene(this.state.scene, this.state.player, { keepPosition: true });
      }
    } catch (e) {
      if (!(e instanceof Halt)) throw e;
    } finally {
      this.busy = false;
      this.host.stateChanged?.();
    }
  }

  snapshot() {
    return JSON.stringify(this.state);
  }

  /** Replace state from a snapshot/save. Unknown scenes fall back to the start scene. */
  restore(json) {
    const s = typeof json === 'string' ? JSON.parse(json) : clone(json);
    const fresh = this.newState();
    this.state = { ...fresh, ...s, vars: { ...fresh.vars, ...(s.vars || {}) } };
    if (!this.game.scenes?.[this.state.scene]) {
      this.state.scene = fresh.scene;
      this.state.player = fresh.player;
    }
    this.busy = false;
    this.host.sceneChanged?.(this.state.scene);
    this.host.stateChanged?.();
  }

  get score() {
    let n = 0;
    for (const v of Object.values(this.state?.awarded || {})) n += Number(v) || 0;
    return n;
  }

  scene(id = this.state.scene) {
    return this.game.scenes?.[id];
  }

  has(itemId) {
    return this.state.inventory.includes(itemId);
  }

  objKey(sceneId, objId) {
    return `${sceneId}/${objId}`;
  }

  findObject(sceneId, objId) {
    return (this.scene(sceneId)?.objects || []).find((o) => o.id === objId) || null;
  }

  isHidden(sceneId, obj) {
    if (typeof obj === 'string') obj = this.findObject(sceneId, obj);
    if (!obj) return true;
    const st = this.state.objects[this.objKey(sceneId, obj.id)];
    return st && st.hidden !== undefined ? st.hidden : !!obj.hidden;
  }

  objPos(sceneId, obj) {
    const st = this.state.objects[this.objKey(sceneId, obj.id)];
    return { x: st?.x ?? obj.x, y: st?.y ?? obj.y };
  }

  setObjState(sceneId, objId, patch) {
    const key = this.objKey(sceneId, objId);
    this.state.objects[key] = { ...(this.state.objects[key] || {}), ...patch };
  }

  visibleObjects(sceneId = this.state.scene) {
    return (this.scene(sceneId)?.objects || []).filter((o) => !this.isHidden(sceneId, o));
  }

  characterName(id) {
    return this.game.characters?.[id]?.name || id || '';
  }

  /** Display name for a target ref. */
  targetName(ref) {
    if (!ref) return '';
    if (ref.kind === 'item') return this.game.items?.[ref.id]?.name || ref.id;
    if (ref.kind === 'exit') return (this.scene()?.exits || []).find((e) => e.id === ref.id)?.name || ref.id;
    return this.findObject(this.state.scene, ref.id)?.name || ref.id;
  }

  /** Can this object be clicked / named? Zero-size props are decorative overlays. */
  isInteractive(obj) {
    return obj.kind === 'actor' || ((obj.w || 0) > 0 && (obj.h || 0) > 0);
  }

  /** Nouns the parser may resolve against: visible objects, exits, inventory. */
  parserWorld() {
    const sc = this.scene();
    return {
      objects: this.visibleObjects().filter((o) => this.isInteractive(o))
        .map((o) => ({ ref: { kind: 'object', id: o.id }, name: o.name || o.id, aliases: o.aliases || [] })),
      exits: (sc?.exits || []).map((e) => ({ ref: { kind: 'exit', id: e.id }, name: e.name || e.id, aliases: [...(e.aliases || []), this.game.scenes?.[e.to]?.name || ''].filter(Boolean) })),
      items: this.state.inventory.map((id) => ({ ref: { kind: 'item', id }, name: this.game.items?.[id]?.name || id, aliases: this.game.items?.[id]?.aliases || [] })),
    };
  }

  // ------------------------------------------------------------ conditions

  check(conds) {
    if (!Array.isArray(conds) || !conds.length) return true;
    return conds.every((c) => this.cond(c));
  }

  cond(c) {
    if (!c) return true;
    const want = c.value !== false;
    switch (c.type) {
      case 'var': return compare(this.state.vars[c.key], c.op, c.value);
      case 'has': return this.has(c.item) === want;
      case 'visited': return !!this.state.visited[c.scene] === want;
      case 'hidden': return this.isHidden(c.scene || this.state.scene, c.object) === want;
      case 'scene': return (this.state.scene === c.scene) === want;
      case 'any': return (c.conditions || []).some((x) => this.cond(x));
      default:
        console.warn(`[scenewright] unknown condition "${c.type}"`);
        return false;
    }
  }

  // ------------------------------------------------------------ interactions

  match(list, verb, item) {
    if (!Array.isArray(list)) return null;
    for (const it of list) {
      if (it.verb !== verb) continue;
      if (item ? it.item !== item : it.item) continue;
      if (this.check(it.if)) return it;
    }
    if (item) {
      for (const it of list) if (it.verb === verb && it.item === '*' && this.check(it.if)) return it;
    }
    return null;
  }

  interpolate(text, ctx = {}) {
    return String(text ?? '').replace(/\{(\w+)(?::([\w-]+))?\}/g, (m, key, arg) => {
      switch (key) {
        case 'name': return ctx.name ?? m;
        case 'player': return this.characterName(this.game.settings?.player);
        case 'score': return String(this.score);
        case 'maxScore': return String(this.maxScore);
        case 'var': return String(this.state.vars[arg] ?? '');
        default: return m;
      }
    });
  }

  /**
   * Perform a command: { verb, target: {kind, id} | null, item }.
   * Returns false if ignored (busy / game over), true otherwise.
   */
  async perform(cmd) {
    if (this.busy || !this.state || this.state.over) return false;
    this.busy = true;
    try {
      await this.performInner(cmd);
    } catch (e) {
      if (!(e instanceof Halt)) throw e;
    } finally {
      this.busy = false;
      this.host.stateChanged?.();
    }
    return true;
  }

  async performInner({ verb, target, item }) {
    this.state.moves++;
    this.log.push({ verb, target, item });
    const d = this.defaults;
    if (item && !this.has(item)) item = null;

    if (!target) {
      if (verb === 'look') await this.say(this.scene()?.description || d.lookScene);
      return;
    }

    if (target.kind === 'exit') {
      const exit = (this.scene()?.exits || []).find((e) => e.id === target.id);
      if (!exit) return;
      const ctx = { name: exit.name };
      if (verb === 'look') {
        const dest = this.game.scenes?.[exit.to]?.name || exit.to;
        await this.say(exit.description || `It leads to ${dest}.`, '', ctx);
        return;
      }
      if (verb === 'take') { await this.say(d.take, '', ctx); return; }
      if (verb === 'talk') { await this.say(d.talk, '', ctx); return; }
      if (item) { await this.say(d.useItem, '', ctx); return; }
      await this.host.approach?.(target);
      if (!this.check(exit.if)) {
        await this.run(exit.blocked?.length ? exit.blocked : [{ type: 'say', text: d.blocked }], ctx);
        return;
      }
      await this.enterScene(exit.to, exit.spawn || null);
      return;
    }

    if (target.kind === 'item') {
      const it = this.game.items?.[target.id];
      if (!it || !this.has(target.id)) return;
      const ctx = { name: it.name };
      if (item && item !== target.id) {
        const other = this.game.items?.[item];
        const inter = this.match(it.interactions, 'use', item) || this.match(other?.interactions, 'use', target.id);
        if (inter) await this.run(inter.actions, ctx);
        else await this.say(d.useItem, '', ctx);
        return;
      }
      const inter = this.match(it.interactions, verb, null);
      if (inter) { await this.run(inter.actions, ctx); return; }
      if (verb === 'look') await this.say(it.description || this.interpolate(d.look, ctx));
      else if (verb === 'take') await this.say('You already have it.');
      else if (verb === 'talk') await this.say(d.talk, '', ctx);
      else await this.say(d.use, '', ctx);
      return;
    }

    // scene object / actor
    const sceneId = this.state.scene;
    const obj = this.findObject(sceneId, target.id);
    if (!obj || this.isHidden(sceneId, obj)) return;
    const ctx = { name: obj.name || obj.id, sceneId };
    if (verb === 'walk') {
      await this.host.approach?.(target);
      return;
    }
    if (verb !== 'look' && obj.approach !== false) await this.host.approach?.(target);
    const inter = this.match(obj.interactions, verb, item);
    if (inter) { await this.run(inter.actions, ctx); return; }
    switch (verb) {
      case 'look': await this.say(obj.description || d.look, '', ctx); break;
      case 'take': await this.say(d.take, '', ctx); break;
      case 'talk': await this.say(d.talk, '', ctx); break;
      default: await this.say(item ? d.useItem : d.use, '', ctx);
    }
  }

  // ------------------------------------------------------------ actions

  async say(text, speaker = '', ctx = {}) {
    const ch = speaker ? this.game.characters?.[speaker] : null;
    await this.host.say?.({
      text: this.interpolate(text, ctx),
      speaker: speaker || '',
      name: ch?.name || '',
      color: ch?.color || '',
    });
  }

  async run(actions, ctx = {}) {
    if (!Array.isArray(actions)) return;
    for (const a of actions) {
      if (this.state.over) throw new Halt(this.state.over);
      await this.exec(a, ctx);
    }
  }

  async exec(a, ctx) {
    if (!a || typeof a !== 'object') return;
    const s = this.state;
    switch (a.type) {
      case 'say':
        await this.say(a.text, a.speaker, ctx);
        break;
      case 'setVar':
        s.vars[a.key] = clone(a.value);
        this.host.stateChanged?.();
        break;
      case 'addVar':
        s.vars[a.key] = (Number(s.vars[a.key]) || 0) + (Number(a.amount) || 0);
        this.host.stateChanged?.();
        break;
      case 'giveItem':
        if (a.item && !this.has(a.item)) {
          s.inventory.push(a.item);
          this.host.sound?.('pickup');
          this.host.stateChanged?.();
        }
        break;
      case 'removeItem': {
        const i = s.inventory.indexOf(a.item);
        if (i >= 0) {
          s.inventory.splice(i, 1);
          this.host.itemRemoved?.(a.item);
          this.host.stateChanged?.();
        }
        break;
      }
      case 'hide':
      case 'show':
        this.setObjState(a.scene || s.scene, a.object, { hidden: a.type === 'hide' });
        break;
      case 'moveObject':
        this.setObjState(a.scene || s.scene, a.object, { x: Number(a.x), y: Number(a.y) });
        break;
      case 'actorWalk':
        if (this.host.actorWalk) await this.host.actorWalk(s.scene, a.object, Number(a.x), Number(a.y));
        this.setObjState(s.scene, a.object, { x: Number(a.x), y: Number(a.y) });
        break;
      case 'walkTo':
        if (this.host.walkTo) await this.host.walkTo(Number(a.x), Number(a.y));
        else { s.player.x = Number(a.x); s.player.y = Number(a.y); }
        if (a.facing) s.player.facing = a.facing;
        break;
      case 'face':
        if (a.facing) s.player.facing = a.facing;
        break;
      case 'score': {
        const key = a.key || `${ctx.sceneId || ''}:${a.points}`;
        if (!(key in s.awarded)) {
          s.awarded[key] = Number(a.points) || 0;
          this.host.sound?.('score');
          this.host.stateChanged?.();
        }
        break;
      }
      case 'goto': {
        const hasPos = a.x !== undefined && a.x !== null && a.x !== '' && a.y !== undefined && a.y !== null && a.y !== '';
        await this.enterScene(a.scene, hasPos ? { x: Number(a.x), y: Number(a.y), facing: a.facing || undefined } : null);
        break;
      }
      case 'dialogue':
        await this.runDialogue(a.dialogue, a.node);
        break;
      case 'wait':
        await this.host.wait?.(Number(a.ms) || 0);
        break;
      case 'sound':
        this.host.sound?.(a.sound);
        break;
      case 'if':
        await this.run(this.check(a.if) ? a.then : a.else, ctx);
        break;
      case 'gameOver':
        s.over = 'dead';
        this.host.sound?.('death');
        await this.host.gameOver?.({ title: this.interpolate(a.title, ctx), text: this.interpolate(a.text, ctx) });
        throw new Halt('dead');
      case 'win':
        s.over = 'won';
        this.host.sound?.('success');
        await this.host.win?.({ title: this.interpolate(a.title, ctx), text: this.interpolate(a.text, ctx) });
        throw new Halt('won');
      default:
        console.warn(`[scenewright] unknown action "${a.type}" skipped`);
    }
  }

  async enterScene(sceneId, spawn, { keepPosition = false } = {}) {
    const scene = this.game.scenes?.[sceneId];
    if (!scene) {
      console.warn(`[scenewright] goto unknown scene "${sceneId}"`);
      return;
    }
    const s = this.state;
    s.scene = sceneId;
    if (!keepPosition) {
      const sp = spawn || scene.spawn || { x: 160, y: 180 };
      s.player.x = Number(sp.x);
      s.player.y = Number(sp.y);
      if (sp.facing) s.player.facing = sp.facing;
    }
    await this.host.sceneChanged?.(sceneId);
    const first = !s.visited[sceneId];
    s.visited[sceneId] = true;
    const ctx = { sceneId };
    if (first) await this.run(scene.onFirstEnter, ctx);
    await this.run(scene.onEnter, ctx);
  }

  async runDialogue(dialogueId, startNode) {
    const d = this.game.dialogues?.[dialogueId];
    if (!d) {
      console.warn(`[scenewright] unknown dialogue "${dialogueId}"`);
      return;
    }
    let nodeId = startNode || d.start;
    const player = this.game.settings?.player;
    for (let guard = 0; nodeId && guard < 500; guard++) {
      const node = d.nodes?.[nodeId];
      if (!node) break;
      for (const line of node.lines || []) await this.say(line.text, line.speaker || '');
      await this.run(node.actions, {});
      const choices = (node.choices || []).filter(
        (c) => this.check(c.if) && !(c.once && this.state.used[`${dialogueId}/${c.id}`]),
      );
      if (!choices.length) {
        nodeId = node.next || null;
        continue;
      }
      let idx = 0;
      if (this.host.choose) idx = await this.host.choose(choices.map((c) => this.interpolate(c.text)));
      const choice = choices[idx];
      if (!choice) break;
      if (choice.once) this.state.used[`${dialogueId}/${choice.id}`] = true;
      if (choice.say !== false) await this.say(choice.text, player);
      await this.run(choice.actions, {});
      nodeId = choice.goto || null;
    }
  }
}
