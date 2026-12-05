// The Designer's single source of truth: the game document plus undo/redo.
//
// Mutate `store.game` directly, then call `store.commit(key)`. Commits with the
// same key within COALESCE_MS merge into one undo step (so typing a sentence is
// one undo, not forty). Undo/redo replace `store.game` wholesale and emit
// 'replace', so views must re-read store.game rather than hold on to objects.

const COALESCE_MS = 1200;
const MAX_UNDO = 100;
const listeners = new Set();

export const store = {
  gameId: null,
  game: null,
  dirty: false,
  undoStack: [],
  redoStack: [],
  last: '',
  saved: '',
  lastKey: null,
  lastTime: 0,

  load(gameId, game) {
    this.gameId = gameId;
    this.game = game;
    this.last = JSON.stringify(game);
    this.saved = this.last;
    this.undoStack = [];
    this.redoStack = [];
    this.lastKey = null;
    this.dirty = false;
    emit('replace');
  },

  commit(key = null) {
    const json = JSON.stringify(this.game);
    if (json === this.last) return;
    const now = Date.now();
    const coalesce = key && key === this.lastKey && now - this.lastTime < COALESCE_MS;
    if (!coalesce) {
      this.undoStack.push(this.last);
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    }
    this.redoStack = [];
    this.last = json;
    this.lastKey = key;
    this.lastTime = now;
    this.dirty = json !== this.saved;
    emit('change');
  },

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.last);
    this.last = this.undoStack.pop();
    this.game = JSON.parse(this.last);
    this.lastKey = null;
    this.dirty = this.last !== this.saved;
    emit('replace');
    return true;
  },

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.last);
    this.last = this.redoStack.pop();
    this.game = JSON.parse(this.last);
    this.lastKey = null;
    this.dirty = this.last !== this.saved;
    emit('replace');
    return true;
  },

  markSaved() {
    this.saved = JSON.stringify(this.game);
    this.last = this.saved;
    this.dirty = false;
    emit('saved');
  },

  on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

function emit(type) {
  for (const fn of listeners) {
    try {
      fn(type);
    } catch (e) {
      console.error(e);
    }
  }
}
