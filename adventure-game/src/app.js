// Express application factory. Kept separate from server.js so tests can
// mount it on an ephemeral port with temporary directories.

import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameStore, HttpError, assertId } from './game-store.js';
import { createSaveStore } from './save-store.js';
import { validateGame } from '../public/shared/validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

export function createApp({
  gamesDir = path.join(ROOT, 'games'),
  dataDir = path.join(ROOT, '.application'),
  logger = null,
} = {}) {
  const app = express();
  const games = createGameStore({ gamesDir, dataDir });
  const saves = createSaveStore({ dataDir });

  app.disable('x-powered-by');
  app.set('json spaces', 0);

  if (logger) {
    app.use((req, res, next) => {
      const t0 = Date.now();
      res.on('finish', () => logger(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - t0}ms`));
      next();
    });
  }

  // Wrap async handlers so rejections reach the error middleware.
  const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ------------------------------------------------------------- static

  app.use(express.static(PUBLIC_DIR, {
    setHeaders(res) {
      // Source changes constantly while authoring; always revalidate.
      res.setHeader('Cache-Control', 'no-cache');
    },
  }));

  const page = (file) => (_req, res) => res.sendFile(path.join(PUBLIC_DIR, file));
  app.get('/play/:id', page('play/index.html'));
  app.get('/designer', page('designer/index.html'));
  app.get('/designer/:id', page('designer/index.html'));

  app.get('/games/:id/assets/:name', h(async (req, res) => {
    assertId(req.params.id);
    res.sendFile(games.assetPath(req.params.id, req.params.name), { headers: { 'Cache-Control': 'no-cache' } }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'no such asset' });
    });
  }));

  // ------------------------------------------------------------- API

  const api = express.Router();
  api.use(express.json({ limit: '10mb' }));

  api.get('/health', (_req, res) => res.json({ ok: true, uptime: process.uptime() }));

  api.get('/games', h(async (_req, res) => {
    res.json(await games.list());
  }));

  api.post('/games', h(async (req, res) => {
    const { id, title, from } = req.body || {};
    const game = await games.create(id, { title, from });
    res.status(201).json({ id: game.id, title: game.meta?.title });
  }));

  api.get('/games/:id', h(async (req, res) => {
    res.json(await games.get(req.params.id));
  }));

  api.put('/games/:id', h(async (req, res) => {
    const game = await games.put(req.params.id, req.body);
    const report = validateGame(game);
    res.json({
      ok: true,
      savedAt: new Date().toISOString(),
      errors: report.errors.length,
      warnings: report.warnings.length,
    });
  }));

  api.delete('/games/:id', h(async (req, res) => {
    await games.remove(req.params.id);
    res.json({ ok: true });
  }));

  api.get('/games/:id/validate', h(async (req, res) => {
    res.json(validateGame(await games.get(req.params.id)));
  }));

  api.get('/games/:id/history', h(async (req, res) => {
    res.json(await games.history(req.params.id));
  }));

  api.get('/games/:id/assets', h(async (req, res) => {
    res.json(await games.listAssets(req.params.id));
  }));

  api.put(
    '/games/:id/assets/:name',
    express.raw({ type: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'], limit: '8mb' }),
    h(async (req, res) => {
      res.status(201).json(await games.putAsset(req.params.id, req.params.name, req.body));
    }),
  );

  api.delete('/games/:id/assets/:name', h(async (req, res) => {
    await games.removeAsset(req.params.id, req.params.name);
    res.json({ ok: true });
  }));

  api.get('/saves/:id', h(async (req, res) => {
    res.json(await saves.list(req.params.id));
  }));
  api.get('/saves/:id/:slot', h(async (req, res) => {
    res.json(await saves.read(req.params.id, req.params.slot));
  }));
  api.put('/saves/:id/:slot', h(async (req, res) => {
    res.json(await saves.write(req.params.id, req.params.slot, req.body));
  }));
  api.delete('/saves/:id/:slot', h(async (req, res) => {
    await saves.remove(req.params.id, req.params.slot);
    res.json({ ok: true });
  }));

  api.use((_req, res) => res.status(404).json({ error: 'not found' }));

  app.use('/api', api);

  // ------------------------------------------------------------- errors

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'request body too large' });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'malformed JSON body' });
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: err.message || 'internal error' });
  });

  return app;
}
