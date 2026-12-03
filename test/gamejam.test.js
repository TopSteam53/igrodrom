import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));

async function setup(t, enabled = true) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igrodrom-jam-'));
  let clock = Date.parse('2026-11-30T23:59:59+03:00');
  let server = createApp({ dataDir, publicDir, adminEmails: ['owner@example.test'], gamejamEnabled: enabled, now: () => clock });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  function browser() {
    let session;
    return async (method, route, body, headers = {}) => {
      const type = typeof body === 'string' ? 'text/html' : 'application/json';
      const response = await fetch(base + route, {
        method, body: type === 'text/html' ? body : JSON.stringify(body),
        headers: { ...(session && { cookie: session }), ...(body !== undefined && { 'content-type': type }), ...headers },
      });
      const sid = response.headers.getSetCookie().find((value) => value.startsWith('sid='));
      if (sid) session = sid.split(';', 1)[0];
      return { status: response.status, data: response.headers.get('content-type').includes('application/json') ? await response.json() : await response.text() };
    };
  }
  return {
    browser,
    at: (iso) => { clock = Date.parse(iso); },
    async restart() {
      await new Promise((resolve) => server.close(resolve));
      server = createApp({ dataDir, publicDir, adminEmails: ['owner@example.test'], gamejamEnabled: enabled, now: () => clock });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      base = `http://127.0.0.1:${server.address().port}`;
    },
    builds: () => fs.readdirSync(path.join(dataDir, 'games')),
  };
}

async function account(b, label, owner) {
  const player = b();
  const registered = await player('POST', '/api/register', { email: `${label}@example.test`, name: label, password: 'contest-fixture-123' });
  assert.equal(registered.status, 201);
  if (owner) {
    assert.equal((await player('POST', '/api/developer/application', {
      studio: label, about: 'Разрабатываю браузерные игры для конкурса.', contact: '@example',
    })).status, 201);
    assert.equal((await owner('POST', `/api/admin/developers/${registered.data.user.id}`, { action: 'approve' })).status, 200);
  }
  return { player, id: registered.data.user.id };
}
const game = '<!doctype html><html lang="ru"><body>Игра для теста</body></html>';
const jam = (title, more = {}) => '/api/games?' + new URLSearchParams({
  title, genre: 'Аркады', gamejam: '1', entry_type: 'solo', ai: 'none', eligible: '1', ...more,
});
const vote = (id) => `/api/gamejam/games/${id}/vote`;
const score = { juror: 'Анна', gameplay: 26, originality: 21, onboarding: 17, quality: 19 };

test('геймджем закрыт флагом, обычная загрузка доступна', async (t) => {
  const { browser } = await setup(t, false);
  const { player: owner } = await account(browser, 'owner');
  assert.equal((await owner('GET', '/api/config')).data.gamejam, false);
  assert.equal((await owner('GET', '/gamejam')).status, 404);
  assert.equal((await owner('GET', '/api/gamejam')).status, 404);
  assert.equal((await owner('POST', jam('Тестовая игра'), game)).status, 404);
  assert.equal((await owner('POST', '/api/games?' + new URLSearchParams({ title: 'Обычная игра', genre: 'Аркады' }), game)).status, 201);
});

test('витрина геймджема показывает опубликованные заявки и отмечает их в каталоге до голосования', async (t) => {
  const { browser, at } = await setup(t);
  const guest = browser();
  const { player: owner } = await account(browser, 'owner');
  const { player: anna } = await account(browser, 'anna', owner);
  at('2026-12-01T00:00:00+03:00');
  const { data: { game: { id } } } = await anna('POST', jam('Пещера'), game);
  const publicInfo = async () => (await guest('GET', '/api/gamejam')).data;
  const catalogEntry = async () => (await guest('GET', '/api/games')).data.games.find((entry) => entry.id === id);
  assert.deepEqual((await publicInfo()).showcase, []);
  assert.equal(await catalogEntry(), undefined);

  assert.equal((await owner('POST', `/api/admin/games/${id}`, { action: 'approve' })).status, 200);
  const { showcase, games } = await publicInfo();
  assert.deepEqual(showcase.map((entry) => [entry.id, entry.status]), [[id, 'pending']]);
  assert.deepEqual(Object.keys(showcase[0]).sort(), ['age', 'ai', 'author', 'cover', 'genre', 'id', 'slug', 'status', 'title']);
  assert.deepEqual(games, []);
  assert.equal((await catalogEntry()).gamejam, true);
  assert.match((await guest('GET', '/')).data, /class="flag gamejam-flag">Геймджем<\/span>/);
  assert.equal((await guest('GET', `/api/gamejam/games/${id}`)).status, 404);
  assert.equal((await anna('POST', vote(id), { vote: true })).status, 409);

  at('2026-12-26T00:00:00+03:00');
  const moderate = `/api/admin/gamejam/${id}/moderate`;
  assert.equal((await owner('POST', moderate, { status: 'admitted' })).status, 200);
  assert.equal((await publicInfo()).showcase[0].status, 'admitted');
  assert.deepEqual((await publicInfo()).games, []);
  assert.equal((await owner('POST', moderate, { status: 'rejected', reason: 'Локальная проверка правил' })).status, 200);
  assert.deepEqual((await publicInfo()).showcase, []);
  assert.equal((await catalogEntry()).gamejam, undefined);
  assert.doesNotMatch((await guest('GET', '/')).data, /class="flag gamejam-flag"/);
});

test('геймджем: заявка, допуск, перенос голоса, обратная связь и публикация 70/30', async (t) => {
  const { browser, at, restart, builds } = await setup(t);
  const guest = browser();
  const { player: owner } = await account(browser, 'owner');
  const { player: anna } = await account(browser, 'anna', owner);
  const { player: boris } = await account(browser, 'boris', owner);
  const { player: player, id: voterId } = await account(browser, 'reader');
  assert.equal((await guest('GET', '/gamejam')).status, 200);
  assert.equal((await guest('GET', '/api/gamejam')).data.phase, 'upcoming');
  assert.equal((await anna('POST', jam('Ранняя заявка'), game)).status, 409);

  at('2026-12-01T00:00:00+03:00');
  assert.equal((await guest('POST', jam('Без аккаунта'), game)).status, 401);
  assert.equal((await player('POST', jam('Без прав автора'), game)).status, 403);
  assert.equal((await anna('POST', jam('Без поля ИИ', { ai: '' }), game)).status, 400);
  assert.equal((await anna('POST', jam('Без областей', { ai: 'mostly' }), game)).status, 400);
  assert.equal((await anna('POST', jam('Ассеты', { eligible: '0' }), game)).status, 400);
  assert.deepEqual(builds(), []);
  const submission = jam('Пещера', { entry_type: 'team', team: 'Команда Пиксель', ai: 'assisted', ai_area: 'art' }) + '&ai_area=audio';
  const sent = await Promise.all([anna('POST', submission, game), anna('POST', submission, game)]);
  assert.deepEqual(sent.map((r) => r.status).sort(), [201, 409]);
  const first = sent.find((r) => r.status === 201).data.game.id;
  const mine = (await anna('GET', '/api/gamejam/mine')).data;
  assert.equal(mine.entries.length, 1);
  assert.equal(mine.entries[0].author, 'Команда Пиксель');
  assert.deepEqual(mine.entries[0].ai, { mode: 'assisted', areas: ['art', 'audio'] });
  assert.equal(builds().length, 1);
  assert.equal(mine.canSubmit, false);
  const other = (await boris('POST', jam('Архивариус', { ai: 'mostly', ai_area: 'code' }), game)).data.game.id;
  assert.equal((await player('GET', '/api/admin/gamejam')).status, 403);
  assert.equal((await owner('POST', `/api/admin/gamejam/${first}/moderate`, { status: 'admitted' })).status, 409);

  at('2026-12-26T00:00:00+03:00');
  assert.equal((await owner('POST', jam('Поздняя заявка'), game)).status, 409);
  for (const id of [first, other]) {
    const url = `/api/admin/gamejam/${id}`;
    assert.equal((await owner('POST', `${url}/moderate`, { status: 'admitted' })).status, 409);
    assert.equal((await owner('POST', `/api/admin/games/${id}`, { action: 'approve' })).status, 200);
    assert.equal((await owner('POST', `${url}/moderate`, { status: 'admitted' })).status, 200);
    assert.equal((await player('POST', `${url}/score`, score)).status, 403);
    assert.equal((await owner('POST', `${url}/score`, { ...score, gameplay: 31 })).status, 400);
    assert.equal((await owner('POST', `${url}/score`, id === first ? score : { ...score, gameplay: 22 })).status, 200);
  }
  assert.deepEqual((await guest('GET', '/api/gamejam')).data.games, []);
  assert.equal((await player('POST', vote(first), { vote: true })).status, 409);

  at('2026-12-31T00:00:00+03:00');
  const card = (await guest('GET', `/api/gamejam/games/${other}`)).data;
  assert.deepEqual(card.game.ai, { mode: 'mostly', areas: ['code'] });
  assert.equal(card.game.title, 'Архивариус');
  assert.equal(card.signedIn, false);
  assert.equal((await guest('POST', vote(first), { vote: true })).status, 401);
  assert.equal((await player('POST', vote(first), { vote: true }, { origin: 'https://other.test' })).status, 403);
  assert.equal((await player('POST', vote(first), { vote: true })).data.voteGame, first);
  assert.equal((await player('POST', vote(other), { vote: true })).data.voteGame, other);
  assert.equal((await player('POST', vote(first), { vote: false })).data.voteGame, other);
  assert.equal((await player('POST', vote(other), { vote: false })).data.voteGame, null);
  assert.equal((await player('POST', vote(other), { vote: true })).status, 200);
  assert.equal((await boris('POST', vote(other), { vote: true })).status, 200);
  assert.equal((await anna('POST', vote(first), { vote: true })).status, 200);
  const feedbackPath = `/api/gamejam/games/${first}/feedback`;
  assert.equal((await player('POST', feedbackPath, { reactions: ['idea', 'art'], text: 'Понравилась графика' })).status, 200);
  assert.deepEqual((await player('GET', `/api/gamejam/games/${first}`)).data.feedback?.reactions, ['idea', 'art']);
  assert.equal((await guest('GET', `/api/gamejam/games/${first}`)).data.feedback, null);
  const live = (await guest('GET', '/api/gamejam')).data;
  assert.equal(live.games.length, 2);
  assert.equal(live.results, null);
  assert.ok(live.games.every((entry) => !('votes' in entry) && !('jury' in entry)));
  assert.equal((await owner('POST', '/api/admin/gamejam/publish', {})).status, 409);

  at('2027-01-05T00:00:00+03:00');
  assert.equal((await player('POST', vote(other), { vote: false })).status, 409);
  assert.equal((await owner('POST', `/api/admin/gamejam/votes/${voterId}`, { exclude: true, reason: 'Дубликат' })).status, 200);
  assert.equal((await owner('GET', '/api/admin/gamejam')).data.draft.ranked.find((entry) => entry.id === other).votes, 1);
  assert.equal((await owner('POST', `/api/admin/gamejam/votes/${voterId}`, { exclude: false })).status, 200);
  const { status, data: published } = await owner('POST', '/api/admin/gamejam/publish', {});
  assert.equal(status, 200);
  assert.deepEqual(published.results.map(({ id, total, prize, votes }) => ({ id, total, prize, votes })), [
    { id: other, total: 85.3, prize: 10000, votes: 2 },
    { id: first, total: 73.1, prize: 6000, votes: 1 },
  ]);
  await restart();
  assert.deepEqual((await guest('GET', '/api/gamejam')).data.results, published.results);
  assert.equal((await owner('POST', '/api/admin/gamejam/publish', {})).status, 409);
});
