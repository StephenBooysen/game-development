// Game documents on disk:
//   <gamesDir>/<id>/game.json
//   <gamesDir>/<id>/assets/<name>
//   <dataDir>/history/<id>/<timestamp>.json   (rolling, last HISTORY_LIMIT)
//   <dataDir>/trash/<id>-<timestamp>/          (deleted games)

import fs from 'node:fs/promises';
import path from 'node:path';
import { ID_RE, createBlankGame } from '../public/shared/schema.js';
import { assertGameShape } from '../public/shared/validate.js';

export const ASSET_RE = /^[a-z0-9][a-z0-9._-]{0,80}\.(png|jpe?g|gif|webp)$/;
const HISTORY_LIMIT = 30;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function assertId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) {
    throw new HttpError(400, 'invalid game id (use lowercase letters, digits and dashes)');
  }
  return id;
}

export function assertAssetName(name) {
  if (typeof name !== 'string' || !ASSET_RE.test(name) || name.includes('..')) {
    throw new HttpError(400, 'invalid asset name (lowercase, png/jpg/gif/webp)');
  }
  return name;
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

export function createGameStore({ gamesDir, dataDir }) {
  const gameDir = (id) => path.join(gamesDir, assertId(id));
  const gameFile = (id) => path.join(gameDir(id), 'game.json');
  const assetsDir = (id) => path.join(gameDir(id), 'assets');
  const historyDir = (id) => path.join(dataDir, 'history', assertId(id));

  async function get(id) {
    try {
      return JSON.parse(await fs.readFile(gameFile(id), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') throw new HttpError(404, `no game "${id}"`);
      if (e instanceof SyntaxError) throw new HttpError(500, `game "${id}" is not valid JSON: ${e.message}`);
      throw e;
    }
  }

  async function list() {
    await fs.mkdir(gamesDir, { recursive: true });
    const out = [];
    for (const ent of await fs.readdir(gamesDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || !ID_RE.test(ent.name)) continue;
      try {
        const file = path.join(gamesDir, ent.name, 'game.json');
        const [raw, stat] = await Promise.all([fs.readFile(file, 'utf8'), fs.stat(file)]);
        const g = JSON.parse(raw);
        out.push({
          id: ent.name,
          title: g.meta?.title || ent.name,
          subtitle: g.meta?.subtitle || '',
          description: g.meta?.description || '',
          author: g.meta?.author || '',
          scenes: Object.keys(g.scenes || {}).length,
          updatedAt: stat.mtime.toISOString(),
        });
      } catch {
        // skip unreadable games
      }
    }
    return out.sort((a, b) => a.title.localeCompare(b.title));
  }

  async function snapshotHistory(id) {
    const file = gameFile(id);
    if (!(await exists(file))) return;
    const dir = historyDir(id);
    await fs.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fs.copyFile(file, path.join(dir, `${stamp}.json`));
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort();
    for (const old of files.slice(0, Math.max(0, files.length - HISTORY_LIMIT))) {
      await fs.rm(path.join(dir, old), { force: true });
    }
  }

  async function put(id, game) {
    assertId(id);
    try {
      assertGameShape(game);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    game.id = id;
    await snapshotHistory(id);
    await writeAtomic(gameFile(id), JSON.stringify(game, null, 2) + '\n');
    return game;
  }

  async function create(id, { title, from } = {}) {
    assertId(id);
    if (await exists(gameFile(id))) throw new HttpError(409, `game "${id}" already exists`);
    let game;
    if (from) {
      game = await get(assertId(from));
      game.meta = { ...game.meta, title: title || `${game.meta?.title || from} (copy)` };
      if (await exists(assetsDir(from))) {
        await fs.cp(assetsDir(from), assetsDir(id), { recursive: true });
      }
    } else {
      game = createBlankGame({ id, title });
    }
    game.id = id;
    await writeAtomic(gameFile(id), JSON.stringify(game, null, 2) + '\n');
    return game;
  }

  async function remove(id) {
    const dir = gameDir(id);
    if (!(await exists(dir))) throw new HttpError(404, `no game "${id}"`);
    const trash = path.join(dataDir, 'trash', `${id}-${Date.now()}`);
    await fs.mkdir(path.dirname(trash), { recursive: true });
    await fs.rename(dir, trash);
  }

  async function history(id) {
    try {
      const files = (await fs.readdir(historyDir(id))).filter((f) => f.endsWith('.json')).sort().reverse();
      return files.map((f) => ({ name: f }));
    } catch {
      return [];
    }
  }

  async function listAssets(id) {
    await get(id); // 404 if the game is missing
    try {
      const dir = assetsDir(id);
      const names = (await fs.readdir(dir)).filter((n) => ASSET_RE.test(n)).sort();
      return Promise.all(names.map(async (name) => {
        const st = await fs.stat(path.join(dir, name));
        return { name, size: st.size, url: `/games/${id}/assets/${name}` };
      }));
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }

  async function putAsset(id, name, buffer) {
    assertAssetName(name);
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new HttpError(400, 'empty upload (send the raw image bytes with an image/* content type)');
    await get(id);
    await writeAtomic(path.join(assetsDir(id), name), buffer);
    return { name, size: buffer.length, url: `/games/${id}/assets/${name}` };
  }

  async function removeAsset(id, name) {
    assertAssetName(name);
    await fs.rm(path.join(assetsDir(id), name), { force: true });
  }

  function assetPath(id, name) {
    assertAssetName(name);
    return path.join(assetsDir(id), name);
  }

  return { get, list, put, create, remove, history, listAssets, putAsset, removeAsset, assetPath };
}
