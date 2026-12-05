// Player save slots: <dataDir>/saves/<gameId>/<slot>.json

import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError, assertId } from './game-store.js';

const SLOT_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

function assertSlot(slot) {
  if (typeof slot !== 'string' || !SLOT_RE.test(slot)) throw new HttpError(400, 'invalid save slot');
  return slot;
}

export function createSaveStore({ dataDir }) {
  const dir = (gameId) => path.join(dataDir, 'saves', assertId(gameId));
  const file = (gameId, slot) => path.join(dir(gameId), `${assertSlot(slot)}.json`);

  async function list(gameId) {
    try {
      const names = (await fs.readdir(dir(gameId))).filter((n) => n.endsWith('.json'));
      const out = [];
      for (const n of names) {
        try {
          const data = JSON.parse(await fs.readFile(path.join(dir(gameId), n), 'utf8'));
          out.push({ slot: n.slice(0, -5), name: data.name || '', savedAt: data.savedAt, scene: data.sceneName || '', score: data.score ?? 0 });
        } catch {
          // ignore corrupt slots
        }
      }
      return out.sort((a, b) => a.slot.localeCompare(b.slot, undefined, { numeric: true }));
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }

  async function read(gameId, slot) {
    try {
      return JSON.parse(await fs.readFile(file(gameId, slot), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') throw new HttpError(404, 'empty slot');
      throw e;
    }
  }

  async function write(gameId, slot, body) {
    if (!body || typeof body !== 'object' || !body.state || typeof body.state !== 'object') {
      throw new HttpError(400, 'save must be an object with a "state"');
    }
    const data = {
      name: String(body.name || '').slice(0, 60),
      sceneName: String(body.sceneName || '').slice(0, 60),
      score: Number(body.score) || 0,
      savedAt: new Date().toISOString(),
      state: body.state,
    };
    const f = file(gameId, slot);
    await fs.mkdir(path.dirname(f), { recursive: true });
    const tmp = `${f}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data));
    await fs.rename(tmp, f);
    return { slot, savedAt: data.savedAt };
  }

  async function remove(gameId, slot) {
    await fs.rm(file(gameId, slot), { force: true });
  }

  return { list, read, write, remove };
}
