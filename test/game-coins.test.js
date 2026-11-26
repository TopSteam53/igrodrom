import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app.js';

test('игровые монеты: постоянный набор и первая победа за игровую неделю', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamely-game-coins-'));
  let clock = Date.parse('2026-11-26T12:00:00+03:00');
  const app = createApp({ dataDir, seedDemoGames: true, publicDir: path.resolve('public'), now: () => clock });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => app.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.address().port}`;
  function client(cookie = '') {
    return (url, method = 'GET', data) => fetch(base + url, {
      method, headers: {
        cookie, 'user-agent': 'Mozilla/5.0 Chrome/131',
        ...(data !== undefined && { 'content-type': 'application/json' }),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  }
  const guest = client();
  async function player(name) {
    const res = await guest('/api/register', 'POST', { email: `${name}@example.org`, name, password: 'test-password' });
    assert.equal(res.status, 201);
    return client(res.headers.getSetCookie().map((part) => part.split(';')[0]).join('; '));
  }
  const { games } = await (await guest('/api/games')).json();
  const puzzle = games.find((game) => game.slug === 'blockpuzzle');
  const klondike = games.find((game) => game.slug === 'klondike');
  const purchase = `/api/games/${puzzle.id}/challenges`;
  const launch = `/play/${puzzle.id}/?challenge=clear`;
  const score = `/api/games/${klondike.id}/leaderboard`;
  const challengeResult = purchase + '/clear';
  const mission = '/api/weekly-game-mission';
  const one = await player('PlayerOne');
  const two = await player('PlayerTwo');

  const publicPack = await (await guest(purchase)).json();
  assert.equal(publicPack.price, 40);
  assert.equal(publicPack.levels.length, 3);
  assert.equal(publicPack.owned, false);
  assert.equal((await guest(purchase, 'POST')).status, 401);
  assert.equal((await one(launch)).status, 404);
  assert.equal((await one(challengeResult, 'PUT', { moves: 3, score: 366 })).status, 403);
  const initialCoins = (await (await one(purchase)).json()).coins;
  const purchases = await Promise.all([one(purchase, 'POST'), one(purchase, 'POST')]);
  for (const response of purchases) {
    assert.equal(response.status, 200);
    assert.equal((await response.json()).coins, initialCoins - 40);
  }
  assert.equal((await two(launch)).status, 404);
  assert.equal((await two(`/api/games/${puzzle.id}/coins/spend`, 'POST', { amount: initialCoins - 39, title: 'Тестовая покупка' })).status, 200);
  assert.equal((await two(purchase, 'POST')).status, 409);
  assert.equal((await (await two(purchase)).json()).coins, 39);
  const gamePage = await one(launch);
  assert.equal(gamePage.status, 200);
  assert.equal(gamePage.headers.get('cache-control'), 'private, no-store');
  assert.match(await gamePage.text(), /id="challengeSpec"/);
  assert.equal((await one(challengeResult, 'PUT', { moves: 5, score: 366 })).status, 400);
  assert.equal((await one(challengeResult, 'PUT', { moves: 3, score: 366 })).status, 200);
  assert.equal((await one(challengeResult, 'PUT', { moves: 4, score: 400 })).status, 200);
  const pack = await (await one(purchase)).json();
  assert.deepEqual(pack.levels[0].result, { moves: 3, score: 366 });
  assert.equal((await (await two(purchase)).json()).levels[0].result, null);

  const firstScore = await (await one(score, 'POST', { board: 'points-1', score: 3600 })).json();
  assert.equal(firstScore.entry.weeklyMissionBonus, undefined, 'до запуска игры');
  assert.equal((await one(`/api/games/${klondike.id}/play`, 'POST')).status, 200);
  clock += 31_000;
  const wrongBoard = await (await one(score, 'POST', { board: 'main', score: 100 })).json();
  assert.equal(wrongBoard.entry.weeklyMissionBonus, undefined);
  const firstWin = await (await one(score, 'POST', { board: 'points-1', score: 3400 })).json();
  assert.equal(firstWin.improved, false);
  assert.equal(firstWin.entry.weeklyMissionBonus, 5, 'победа засчитывается и без нового рекорда');
  assert.equal((await (await one(mission)).json()).done, true);
  const repeat = await (await one(score, 'POST', { board: 'points-3', score: 3700 })).json();
  assert.equal(repeat.entry.weeklyMissionBonus, undefined);
  assert.equal((await (await two(mission)).json()).done, false);

  clock = Date.parse('2026-11-30T00:00:01+03:00');
  assert.equal((await (await one(mission)).json()).done, false);
  const nextWeek = await (await one(score, 'POST', { board: 'points-3', score: 3500 })).json();
  assert.equal(nextWeek.entry.weeklyMissionBonus, 5);
  const history = await (await one('/api/me/coins')).json();
  assert.deepEqual(history.history.filter((row) => row.kind === 'weekly_game').map((row) => row.delta), [5, 5]);
  assert.deepEqual(history.history.filter((row) => row.title.startsWith('Набор испытаний')).map((row) => row.delta), [-40]);
});
