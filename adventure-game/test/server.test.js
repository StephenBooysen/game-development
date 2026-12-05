import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ROOT } from './helpers.js';

let server;
let base;
let tmp;

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scenewright-'));
  const gamesDir = path.join(tmp, 'games');
  fs.mkdirSync(path.join(gamesDir, 'five-nines'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'games/five-nines/game.json'), path.join(gamesDir, 'five-nines/game.json'));
  const app = createApp({ gamesDir, dataDir: path.join(tmp, 'data') });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const json = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('pages and static modules are served', async () => {
  for (const p of ['/', '/play/five-nines', '/designer/five-nines', '/shared/schema.js', '/engine/core.js']) {
    const r = await fetch(base + p);
    assert.equal(r.status, 200, p);
  }
});

test('list, get and validate games', async () => {
  const list = await (await fetch(`${base}/api/games`)).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'five-nines');
  assert.equal(list[0].title, 'Five Nines');
  const game = await (await fetch(`${base}/api/games/five-nines`)).json();
  assert.equal(game.settings.startScene, 'bullpen');
  const report = await (await fetch(`${base}/api/games/five-nines/validate`)).json();
  assert.equal(report.errors.length, 0);
  assert.equal((await fetch(`${base}/api/games/missing`)).status, 404);
});

test('create, save (with history), copy and delete', async () => {
  let r = await fetch(`${base}/api/games`, json('POST', { id: 'my-game', title: 'Mine' }));
  assert.equal(r.status, 201);
  r = await fetch(`${base}/api/games`, json('POST', { id: 'my-game', title: 'Again' }));
  assert.equal(r.status, 409);

  const game = await (await fetch(`${base}/api/games/my-game`)).json();
  assert.equal(game.meta.title, 'Mine');
  game.meta.title = 'Renamed';
  r = await fetch(`${base}/api/games/my-game`, json('PUT', game));
  assert.equal(r.status, 200);
  const saved = await r.json();
  assert.equal(saved.errors, 0);
  const history = await (await fetch(`${base}/api/games/my-game/history`)).json();
  assert.equal(history.length, 1);
  assert.equal((await (await fetch(`${base}/api/games/my-game`)).json()).meta.title, 'Renamed');

  r = await fetch(`${base}/api/games`, json('POST', { id: 'copy', from: 'five-nines' }));
  assert.equal(r.status, 201);
  assert.match((await (await fetch(`${base}/api/games/copy`)).json()).meta.title, /copy/);

  assert.equal((await fetch(`${base}/api/games/my-game`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${base}/api/games/my-game`)).status, 404);
});

test('rejects bad ids, bad shapes and traversal', async () => {
  assert.equal((await fetch(`${base}/api/games`, json('POST', { id: '../evil' }))).status, 400);
  assert.equal((await fetch(`${base}/api/games`, json('POST', { id: 'Bad Id' }))).status, 400);
  assert.equal((await fetch(`${base}/api/games/five-nines`, json('PUT', { meta: {} }))).status, 400);
  assert.equal((await fetch(`${base}/api/games/..%2F..%2Fetc`)).status, 400);
  const bad = await fetch(`${base}/api/games/five-nines`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{nope' });
  assert.equal(bad.status, 400);
});

test('asset upload, list, serve and delete', async () => {
  // 1x1 transparent PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  let r = await fetch(`${base}/api/games/five-nines/assets/dot.png`, { method: 'PUT', headers: { 'content-type': 'image/png' }, body: png });
  assert.equal(r.status, 201);
  const list = await (await fetch(`${base}/api/games/five-nines/assets`)).json();
  assert.deepEqual(list.map((a) => a.name), ['dot.png']);
  r = await fetch(`${base}/games/five-nines/assets/dot.png`);
  assert.equal(r.status, 200);
  assert.equal(Buffer.from(await r.arrayBuffer()).length, png.length);

  r = await fetch(`${base}/api/games/five-nines/assets/evil.svg`, { method: 'PUT', headers: { 'content-type': 'image/png' }, body: png });
  assert.equal(r.status, 400, 'svg names are refused');
  r = await fetch(`${base}/api/games/five-nines/assets/x.png`, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: 'hi' });
  assert.equal(r.status, 400, 'non-image bodies are refused');

  assert.equal((await fetch(`${base}/api/games/five-nines/assets/dot.png`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${base}/games/five-nines/assets/dot.png`)).status, 404);
});

test('save slots round-trip', async () => {
  const state = { scene: 'corridor', vars: { a: 1 } };
  let r = await fetch(`${base}/api/saves/five-nines/slot-1`, json('PUT', { name: 'Before Gus', sceneName: 'Corridor', score: 9, state }));
  assert.equal(r.status, 200);
  const list = await (await fetch(`${base}/api/saves/five-nines`)).json();
  assert.equal(list[0].name, 'Before Gus');
  assert.equal(list[0].score, 9);
  const save = await (await fetch(`${base}/api/saves/five-nines/slot-1`)).json();
  assert.deepEqual(save.state, state);
  assert.equal((await fetch(`${base}/api/saves/five-nines/slot-1`, json('PUT', { name: 'x' }))).status, 400);
  assert.equal((await fetch(`${base}/api/saves/five-nines/..`)).status, 404);
  await fetch(`${base}/api/saves/five-nines/slot-1`, { method: 'DELETE' });
  assert.equal((await fetch(`${base}/api/saves/five-nines/slot-1`)).status, 404);
});
