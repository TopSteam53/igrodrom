import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.js';

// Отдельная папка public с двумя демо-играми, чтобы не зависеть от настоящих.
let server, base, dataDir, publicDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igrodrom-cat-'));
  publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igrodrom-pub-'));
  const mk = (slug, meta, cover) => {
    fs.mkdirSync(path.join(publicDir, 'games', slug), { recursive: true });
    fs.writeFileSync(path.join(publicDir, 'games', slug, 'index.html'), `<html>${slug}</html>`);
    fs.writeFileSync(path.join(publicDir, 'games', slug, 'meta.json'), JSON.stringify(meta));
    if (cover) fs.writeFileSync(path.join(publicDir, 'games', slug, 'cover.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    if (cover) fs.writeFileSync(path.join(publicDir, 'games', slug, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  };
  mk('alpha', { title: 'Альфа', category: 'Аркады', description: 'Про альфу', how_to_play: 'Жми', age: '6+' }, true);
  mk('beta', { title: 'Бета', category: 'Несуществующая', age: '99+' }, false);
  fs.mkdirSync(path.join(publicDir, 'games', 'no-meta'));
  fs.writeFileSync(path.join(publicDir, 'games', 'no-meta', 'index.html'), '<html>');

  server = createApp({ dataDir, publicDir, adminEmails: ['admin@test.ru'], seedDemoGames: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(publicDir, { recursive: true, force: true });
});

function client() {
  let jar = {};
  return async (method, url, json, raw) => {
    const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    const type = json ? 'application/json' : raw ? 'text/html' : null;
    const res = await fetch(base + url, {
      method,
      headers: { 'user-agent': 'Mozilla/5.0 Chrome/130', ...(cookie && { cookie }), ...(type && { 'content-type': type }) },
      body: json ? JSON.stringify(json) : raw,
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';');
      jar[kv.slice(0, kv.indexOf('='))] = kv.slice(kv.indexOf('=') + 1);
    }
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}

test('демо-игры заводятся в каталог из meta.json', async () => {
  const { games } = (await client()('GET', '/api/games')).data;
  const titles = games.map((g) => g.title).sort();
  assert.deepEqual(titles, ['Альфа', 'Бета'], 'папка без meta.json пропущена');
  const alpha = games.find((g) => g.title === 'Альфа');
  assert.equal(alpha.genre, 'Аркады');
  assert.equal(alpha.age, '6+');
  assert.equal(alpha.cover, 'cover.svg');
  assert.equal(alpha.icon, 'icon.svg');
  assert.equal(alpha.author, 'Gamely');
  assert.equal(alpha.demo, 1, 'демо-игры помечены — «Новинкой» они не показываются');
  const beta = games.find((g) => g.title === 'Бета');
  assert.equal(beta.genre, 'Прочее', 'неизвестная категория → Прочее');
  assert.equal(beta.age, '0+', 'неизвестный возраст → 0+');
  assert.equal(beta.cover, null);
  assert.equal(beta.icon, null);

  const page = await fetch(`${base}/play/${alpha.id}/`);
  assert.equal(await page.text(), '<html>alpha</html>');
  assert.equal((await fetch(`${base}/play/${alpha.id}/cover.svg`)).status, 200);
});

test('повторный запуск не плодит дубли и подтягивает новые описания', async () => {
  fs.writeFileSync(path.join(publicDir, 'games', 'alpha', 'meta.json'),
    JSON.stringify({ title: 'Альфа 2', category: 'Головоломки', description: 'Новое' }));
  const again = createApp({ dataDir, publicDir, seedDemoGames: true });
  const { games } = (await client()('GET', '/api/games')).data;
  assert.equal(games.length, 2);
  const a = games.find((g) => g.title === 'Альфа 2');
  assert.equal(a.genre, 'Головоломки');
  again.close();
});

test('страница игры и оценки', async () => {
  const { games } = (await client()('GET', '/api/games')).data;
  const id = games[0].id;
  const p1 = client();
  let r = await p1('GET', `/api/games/${id}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.game.my_vote, 0);
  assert.ok('description' in r.data.game && 'how_to_play' in r.data.game);

  r = await p1('POST', `/api/games/${id}/vote`, { value: 1 });
  assert.deepEqual(r.data, { likes: 1, dislikes: 0, my_vote: 1 });
  r = await p1('POST', `/api/games/${id}/vote`, { value: 1 });
  assert.equal(r.data.likes, 1, 'повторный лайк не удваивается');
  r = await p1('POST', `/api/games/${id}/vote`, { value: -1 });
  assert.deepEqual([r.data.likes, r.data.dislikes], [0, 1], 'передумал');
  assert.equal((await p1('GET', `/api/games/${id}`)).data.game.my_vote, -1);

  const p2 = client();
  await p2('POST', `/api/games/${id}/vote`, { value: 1 });
  r = await p2('POST', `/api/games/${id}/vote`, { value: 0 });
  assert.deepEqual([r.data.likes, r.data.dislikes], [0, 1], 'снял оценку');

  assert.equal((await p1('POST', `/api/games/${id}/vote`, { value: 5 })).status, 400);
  assert.equal((await p1('GET', '/api/games/0000000000000000')).status, 404);
  const list = (await client()('GET', '/api/games')).data.games.find((g) => g.id === id);
  assert.deepEqual([list.likes, list.dislikes], [0, 1]);
});

test('автор редактирует описание своей игры, чужую — нет', async () => {
  const author = client();
  await author('POST', '/api/register', { email: 'a@test.ru', password: 'secret123', name: 'Автор' });
  const admin = client();
  await admin('POST', '/api/register', { email: 'admin@test.ru', password: 'secret123', name: 'Модератор' });
  await author('POST', '/api/developer/application', { studio: 'Автор', about: 'Делаю небольшие браузерные игры.', contact: '@author' });
  await admin('POST', `/api/admin/developers/${(await author('GET', '/api/me')).data.user.id}`, { action: 'approve' });
  const up = await author('POST', `/api/games?title=${encodeURIComponent('Моя')}&genre=${encodeURIComponent('Спорт')}`,
    null, '<html><canvas></canvas></html>');
  const { id } = up.data.game;

  let r = await author('PATCH', `/api/games/${id}`, { description: 'Бегай и прыгай', how_to_play: 'Стрелки', age: '12+' });
  assert.equal(r.status, 200);
  const mine = (await author('GET', '/api/my/games')).data.games.find((g) => g.id === id);
  assert.deepEqual([mine.description, mine.how_to_play, mine.age, mine.genre], ['Бегай и прыгай', 'Стрелки', '12+', 'Спорт']);

  assert.equal((await author('PATCH', `/api/games/${id}`, { age: '21+' })).status, 400);
  assert.equal((await author('PATCH', `/api/games/${id}`, { genre: 'Казино' })).status, 400);
  assert.equal((await author('PATCH', `/api/games/${id}`, { description: 'x'.repeat(1501) })).status, 400);

  const other = client();
  await other('POST', '/api/register', { email: 'b@test.ru', password: 'secret123', name: 'Чужой' });
  assert.equal((await other('PATCH', `/api/games/${id}`, { description: 'взлом' })).status, 403, 'не разработчик — не может менять игры');
  assert.equal((await client()('GET', `/api/games/${id}`)).status, 404, 'неодобренная игра не видна публично');
});

test('категории и возрастные метки', async () => {
  const r = (await client()('GET', '/api/categories')).data;
  assert.ok(r.categories.includes('Три в ряд'));
  assert.deepEqual(r.ages, ['0+', '6+', '12+', '16+', '18+']);
});

test('сохранения игр: чтение, запись, лимиты, изоляция', async () => {
  const { games } = (await client()('GET', '/api/games')).data;
  const [a, b] = games;
  const p1 = client();
  let r = await p1('GET', `/api/games/${a.id}/save`);
  assert.deepEqual(r.data, { data: null, updated_at: null });

  r = await p1('PUT', `/api/games/${a.id}/save`, { data: { level: 5, coins: [1, 2] } });
  assert.equal(r.status, 200);
  assert.deepEqual((await p1('GET', `/api/games/${a.id}/save`)).data.data, { level: 5, coins: [1, 2] });
  assert.equal((await p1('GET', `/api/games/${b.id}/save`)).data.data, null, 'у другой игры своё сохранение');
  assert.equal((await client()('GET', `/api/games/${a.id}/save`)).data.data, null, 'у другого игрока своё сохранение');

  assert.equal((await p1('PUT', `/api/games/${a.id}/save`, { data: 'x'.repeat(201 * 1024) })).status, 413);
  assert.equal((await p1('PUT', `/api/games/${a.id}/save`, { nodata: 1 })).status, 400);
  assert.equal((await p1('PUT', '/api/games/0000000000000000/save', { data: 1 })).status, 404);

  await p1('DELETE', `/api/games/${a.id}/save`);
  assert.equal((await p1('GET', `/api/games/${a.id}/save`)).data.data, null);
});

test('сохранения: не больше 60 записей в минуту на игру', async () => {
  const { games } = (await client()('GET', '/api/games')).data;
  const p = client();
  let last;
  for (let i = 0; i < 61; i++) last = await p('PUT', `/api/games/${games[1].id}/save`, { data: { i } });
  assert.equal(last.status, 429);
});

test('мобильный стиль применяется только к исходному экрану 960×540 в Hungry Raccoon', async () => {
  const gameId = 'fffbecb1b701b1db';
  const dir = path.join(dataDir, 'games', gameId);
  const page = '<!doctype html><html><head></head><body><div id="gm4html5_div_id"><canvas id="canvas" width="960" height="540"></canvas></div></body></html>';
  const retinaPage = page.replace('width="960" height="540"', 'width="1920" height="1080"');
  const style = '<link rel="stylesheet" href="/game-maker-fit.css">';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), page);
  fs.writeFileSync(path.join(dir, 'other.html'), page);
  const db = new DatabaseSync(path.join(dataDir, 'igrodrom.db'));
  try {
    db.prepare(`INSERT INTO games (id, author_id, title, genre, status, size, created_at, updated_at)
      VALUES (?, (SELECT MIN(id) FROM users), 'Hungry Raccoon', 'Аркады', 'approved', ?, 0, 0)`).run(gameId, page.length);
    const url = `${base}/play/${gameId}/`;
    const r = await fetch(url);
    assert.match(r.headers.get('content-security-policy'), /^sandbox\b/);
    assert.equal(await r.text(), page.replace('<head>', '<head>' + style));
    assert.equal(await (await fetch(url + 'index.html')).text(), page.replace('<head>', '<head>' + style));
    assert.equal(await (await fetch(url + 'other.html')).text(), page);
    fs.writeFileSync(path.join(dir, 'index.html'), retinaPage);
    assert.equal(await (await fetch(url)).text(), retinaPage);
  } finally {
    db.close();
  }
});
