import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server/app.js';
import {demoGames} from '../server/demo-games.js';

test('выпуск: незавершённый экспорт не попадает в свежую базу и общий список', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'igrodrom-release-'));
  const root = path.join(dir,'public','games');
  for (const slug of ['ready','unfinished']) {
    fs.mkdirSync(path.join(root,slug),{recursive:true});
    fs.writeFileSync(path.join(root,slug,'meta.json'),JSON.stringify({title:slug,category:'Аркады'}));
    fs.writeFileSync(path.join(root,slug,'index.html'),'<html>test</html>');
  }
  fs.writeFileSync(path.join(root,'releases.json'),JSON.stringify(['ready']));
  assert.deepEqual(demoGames(root).map((g)=>g.slug),['ready']);
  const app=createApp({dataDir:path.join(dir,'data'),publicDir:path.join(dir,'public'),seedDemoGames:true});
  await new Promise(r=>app.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.close(r));fs.rmSync(dir,{recursive:true,force:true});});
  const {games}=await (await fetch(`http://127.0.0.1:${app.address().port}/api/games`)).json();
  assert.deepEqual(games.map(g=>g.title),['ready']);
  fs.writeFileSync(path.join(root,'releases.json'),'{}');
  assert.throws(()=>demoGames(root),/releases.json/);
});

test('игры Gamely переходят владельцу с историей, новые релизы и изменения из кабинета переживают перезапуск', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamely-studio-'));
  const publicDir = path.join(dir, 'public');
  const root = path.join(publicDir, 'games');
  const opts = { dataDir: path.join(dir, 'data'), publicDir, seedDemoGames: true, adminEmails: ['owner@example.test'] };
  let app;
  let base;
  let cookie;
  async function start(officialGamesOwnerId) {
    app = createApp({ ...opts, officialGamesOwnerId });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + app.address().port;
  }
  async function stop() {
    await new Promise((resolve) => app.close(resolve));
    app = null;
  }
  t.after(async () => {
    if (app) await stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  function release(slug, { author = '', title = slug, html = 'Сборка из репозитория' } = {}) {
    const src = path.join(root, slug);
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, 'meta.json'), JSON.stringify({ title, author }));
    fs.writeFileSync(path.join(src, 'index.html'), `<!doctype html><html><body>${html}</body></html>`);
  }
  const request = (route, method = 'GET', body, type = 'application/json') => fetch(base + route, {
    method,
    headers: { 'user-agent': 'Mozilla/5.0 Chrome/130', ...(cookie && { cookie }), ...(body && { 'content-type': type }) },
    body: type === 'application/json' && body ? JSON.stringify(body) : body,
  });
  const get = async (route) => {
    const r = await request(route);
    assert.equal(r.status, 200, route);
    return r.json();
  };
  release('site-game', { title: 'Игра Gamely' });
  release('external', { author: 'Сторонний автор' });
  await start();
  const original = (await get('/api/games')).games.find((g) => g.slug === 'site-game');
  const reg = await request('/api/register', 'POST', { email: 'owner@example.test', password: 'studio-test-123', name: 'Владелец' });
  assert.equal(reg.status, 201);
  cookie = reg.headers.getSetCookie()[0].split(';')[0];
  const ownerId = (await get('/api/me')).user.id;
  assert.notEqual(original.author_id, ownerId);
  assert.equal((await get('/api/my/games')).games.length, 0);
  assert.deepEqual(await (await request('/api/games/' + original.id + '/play', 'POST')).json(), { counted: true });
  await stop();

  release('future-release', { author: 'Gamely' });
  release('future-import', { author: 'Внешняя студия' });
  await start(ownerId);
  assert.deepEqual((await get('/api/my/games')).games.map((g) => g.id).includes(original.id), true);
  assert.equal((await get('/api/my/stats?game=' + original.id)).totals.plays, 1);
  const games = (await get('/api/games')).games;
  const moved = games.find((g) => g.id === original.id);
  assert.deepEqual([moved.slug, moved.author, moved.author_id, moved.demo, moved.plays],
    [original.slug, 'Gamely', ownerId, original.demo, 1]);
  assert.equal(games.find((g) => g.slug === 'future-release').author_id, ownerId);
  for (const slug of ['external', 'future-import']) assert.equal(games.find((g) => g.slug === slug).author_id, original.author_id);

  assert.equal((await request('/api/games/' + original.id, 'PATCH', { title: 'Название из кабинета' })).status, 200);
  assert.equal((await request('/api/games/' + original.id + '/build', 'POST',
    '<!doctype html><html><body>Сборка из кабинета</body></html>', 'text/html')).status, 200);
  assert.equal((await request('/api/admin/games/' + original.id + '/build', 'POST', { action: 'approve' })).status, 200);
  await stop();

  release('site-game', { title: 'Название из репозитория', html: 'Новый экспорт' });
  await start(ownerId);
  const { game } = await get('/api/games/' + original.id);
  assert.deepEqual([game.title, game.slug, game.author], ['Название из кабинета', original.slug, 'Gamely']);
  assert.match(await (await request('/play/' + original.id + '/')).text(), /Сборка из кабинета/);
  assert.equal((await get('/api/my/stats?game=' + original.id)).totals.plays, 1);
});
