import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { adsFromEnv, siteFromEnv } from '../server/config.js';
import { createStats } from '../server/stats.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const servers = [];
after(async () => { for (const { server, dir } of servers) { await new Promise((r) => server.close(r)); fs.rmSync(dir, { recursive: true, force: true }); } });

async function start(env, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'igrodrom-ads-'));
  const server = createApp({ dataDir: dir, publicDir: root, seedDemoGames: true, ads: adsFromEnv(env), site: siteFromEnv(env), ...options });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push({ server, dir });
  return { base: `http://127.0.0.1:${server.address().port}`, dir };
}
const UA = { 'user-agent': 'Mozilla/5.0 Chrome/130' };
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...UA, ...headers }, body: JSON.stringify(body) });

test('настройки рекламы из .env: значения по умолчанию и проверка', () => {
  const none = adsFromEnv({});
  assert.equal(none.provider, 'none');
  assert.equal(none.banner, 'none');
  assert.equal(none.fullscreenInterval, 300);
  assert.equal(none.firstDelay, 90);
  assert.equal(adsFromEnv({ ADS_PROVIDER: 'casino' }).provider, 'none', 'неизвестная сеть — без рекламы');
  const y = adsFromEnv({ ADS_PROVIDER: 'yandex', ADS_BANNER: 'vk', ADS_FULLSCREEN_INTERVAL: '90', ADS_FIRST_DELAY: '0',
    ADS_YANDEX_REWARDED_TOUCH: ' R-A-1-2 ', ADS_TXT: 'a.com, 1, DIRECT\\nb.com, 2, RESELLER' });
  assert.equal(y.banner, 'vk');
  assert.equal(y.fullscreenInterval, 90);
  assert.equal(y.firstDelay, 0);
  assert.equal(y.yandex.rewardedTouch, 'R-A-1-2');
  const banners = adsFromEnv({ ADS_PROVIDER: 'vk', ADS_BANNER: 'yandex',
    ADS_YANDEX_BANNER: 'R-A-10-1', ADS_YANDEX_HOME_BANNER: ' R-A-10-2 ' });
  assert.equal(banners.provider, 'vk');
  assert.equal(banners.banner, 'yandex');
  assert.equal(banners.yandex.banner, 'R-A-10-1');
  assert.equal(banners.yandex.homeBanner, 'R-A-10-2');
  assert.equal(y.adsTxt, 'a.com, 1, DIRECT\nb.com, 2, RESELLER');
  assert.equal(siteFromEnv({ METRIKA_ID: '12345678', SITE_TELEGRAM: '@igrodrom' }).telegram, 'igrodrom');
  assert.equal(siteFromEnv({ METRIKA_ID: '<script>' }).metrika, '', 'в номер счётчика ничего лишнего');
  assert.equal(siteFromEnv({ VK_PIXEL_ID: '3456789' }).vkPixel, '3456789');
  assert.equal(siteFromEnv({ VK_PIXEL_ID: '12"><script>' }).vkPixel, '', 'в номер пикселя VK ничего лишнего');
});

test('полноэкранная реклама учитывает видимое время и общую паузу в той же вкладке', async () => {
  const script = fs.readFileSync(path.join(root, 'ads.js'), 'utf8');
  const storage = new Map();
  let now = 1_000_000;
  async function gamePage(touch = true) {
    let visibilityChange;
    let networkRequests = 0;
    let fill = false;
    const sessionStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
    const doc = {
      hidden: false,
      addEventListener(type, handler) { if (type === 'visibilitychange') visibilityChange = handler; },
      createElement: () => ({ setAttribute() {}, remove() {} }),
      head: { append: (el) => el.onload() },
    };
    const window = { sessionStorage, yaContextCb: { push: (callback) => callback() } };
    window.Ya = { Context: { AdvManager: { render(params) {
      networkRequests++;
      if (!fill) { params.onError(); return; }
      params.onRender({ product: 'rtb' });
      params.onClose();
    } } } };
    vm.runInNewContext(script, {
      window, document: doc, setTimeout, clearTimeout,
      performance: { now: () => now }, Date: { now: () => now },
      fetch: async () => ({ ok: true, json: async () => ({ ads: { provider: 'yandex', yandex: { fullscreenTouch: 'touch-block', fullscreenDesktop: 'desktop-block' } } }) }),
      matchMedia: () => ({ matches: touch }), navigator: { userAgent: '' },
    });
    const ads = window.IgrAds;
    await ads.ready;
    return {
      ads,
      hidden(value) { doc.hidden = value; visibilityChange(); },
      setFill() { fill = true; },
      get requests() { return networkRequests; },
    };
  }
  const first = await gamePage();
  now += 120_000;
  assert.equal((await first.ads.fullscreen()).shown, false);
  assert.equal(first.requests, 0, 'загрузка страницы не начинает отсчёт');
  first.ads.start(); now += 40_000; first.hidden(true);
  now += 120_000; assert.equal((await first.ads.fullscreen()).shown, false);
  first.hidden(false); first.ads.start(); now += 49_999;
  assert.equal((await first.ads.fullscreen()).shown, false);
  assert.equal(first.requests, 0, 'время в скрытой вкладке не засчитывается');
  now++;
  assert.equal((await first.ads.fullscreen()).shown, false);
  assert.equal(first.requests, 1, 'запрос на первой допустимой паузе');
  first.setFill();
  assert.equal((await first.ads.fullscreen()).shown, true, 'отсутствие объявления не расходует лимит');
  const second = await gamePage();
  second.setFill(); second.ads.start(); now += 90_000;
  assert.equal((await second.ads.fullscreen()).shown, false, 'переход в другую игру не сбрасывает лимит показов');
  now += 210_000;
  second.ads.setNoAds(now + 1000);
  assert.equal((await second.ads.fullscreen()).shown, false, 'день без рекламы действует');
  assert.equal(second.requests, 0);
  now += 1000;
  assert.equal((await second.ads.fullscreen()).shown, true);
  assert.equal(second.requests, 1);

  now += 300_000;
  const puzzle = await gamePage();
  puzzle.setFill(); puzzle.ads.start();
  assert.equal((await puzzle.ads.fullscreen({ afterLevel: true })).shown, true, 'готовый уровень — естественная пауза даже до 90 секунд');
  assert.equal((await puzzle.ads.fullscreen({ afterLevel: true })).shown, false, 'следующий уровень учитывает общий интервал');
  assert.equal(puzzle.requests, 1);

  now += 300_000;
  const desktop = await gamePage(false);
  desktop.setFill(); desktop.ads.start(); now += 90_000;
  assert.equal((await desktop.ads.fullscreen({ afterLevel: true })).shown, false);
  assert.equal(desktop.requests, 0, 'на ПК РСЯ не запрашивается внутри страницы игры');
});

test('/api/config и /ads.txt', async () => {
  const { base, dir } = await start({ ADS_PROVIDER: 'test', ADS_TXT: 'yandex.ru, 123, DIRECT', SITE_EMAIL: 'hi@igrodrom.ru' });
  const cfg = await (await fetch(`${base}/api/config`)).json();
  assert.equal(cfg.ads.provider, 'test');
  assert.equal(cfg.ads.adsTxt, undefined, 'ads.txt странице не нужен');
  assert.equal(cfg.site.email, 'hi@igrodrom.ru');

  let r = await fetch(`${base}/ads.txt`);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'yandex.ru, 123, DIRECT\n');
  fs.writeFileSync(path.join(dir, 'ads.txt'), 'vk.com, 9, DIRECT\n');
  assert.equal(await (await fetch(`${base}/ads.txt`)).text(), 'vk.com, 9, DIRECT\n', 'файл в DATA_DIR важнее');

  const bare = await start({});
  assert.equal((await fetch(`${bare.base}/ads.txt`)).status, 404);
  assert.equal((await (await fetch(`${bare.base}/api/config`)).json()).ads.provider, 'none');
});

test('показы рекламы попадают в статистику автора, только когда сеть включена', async () => {
  const off = await start({});
  const offGame = (await (await fetch(`${off.base}/api/games`)).json()).games[0];
  assert.equal((await (await post(`${off.base}/api/games/${offGame.id}/ad`, { kind: 'fullscreen' })).json()).counted, false);

  const { base, dir } = await start({ ADS_PROVIDER: 'test', ADMIN_EMAILS: '' });
  const games = (await (await fetch(`${base}/api/games`)).json()).games;
  const g = games[0];
  for (const kind of ['fullscreen', 'fullscreen', 'rewarded', 'banner']) {
    assert.equal((await (await post(`${base}/api/games/${g.id}/ad`, { kind })).json()).counted, true);
  }
  assert.equal((await (await post(`${base}/api/games/${g.id}/ad`, { kind: 'popup' })).json()).counted, false, 'неизвестный формат');
  assert.equal((await (await post(`${base}/api/games/${g.id}/ad`, { kind: 'fullscreen' }, { 'user-agent': 'Googlebot' })).json()).counted, false, 'боты');
  assert.equal((await post(`${base}/api/games/0000000000000000/ad`, { kind: 'fullscreen' })).status, 404);

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'igrodrom.db'));
  const row = db.prepare('SELECT fullscreen, rewarded, banner FROM ad_daily WHERE game_id = ?').get(g.id);
  db.close();
  assert.deepEqual({ ...row }, { fullscreen: 2, rewarded: 1, banner: 1 });
});

test('рекламные баннеры, рекомендации и старый учёт разделены в статистике автора', async () => {
  const { base, dir } = await start({ ADS_BANNER: 'vk' });
  const [game] = (await (await fetch(`${base}/api/games`)).json()).games;
  const url = `${base}/api/games/${game.id}/ad`;
  for (const kind of ['banner', 'banner', 'banner_rendered', 'recommendation']) {
    assert.equal((await (await post(url, { kind })).json()).counted, true);
  }
  assert.equal((await (await post(url, { kind: 'fullscreen' })).json()).counted, false);

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'igrodrom.db'));
  try {
    const stats = createStats({ db });
    for (const id of [game.id, null]) {
      const { daily, totals } = stats.authorStats(game.author_id, 7, id);
      assert.equal(daily.at(-1).banners, 1);
      assert.equal(daily.at(-1).recommendations, 1);
      assert.equal(totals.banners, 1);
      assert.equal(totals.recommendations, 1);
      assert.equal(totals.ads, 0);
    }
    assert.equal(db.prepare('SELECT banner FROM ad_daily WHERE game_id = ?').get(game.id).banner, 2);
  } finally {
    db.close();
  }
});

test('Rewarded Яндекса для выбранной игры, VK для остальных игр и полноэкранных показов', async () => {
  const puzzleId = '823fc2845064c19d';
  const { base } = await start({
    ADS_PROVIDER: 'vk', ADS_BANNER: 'yandex',
    ADS_YANDEX_REWARDED_DESKTOP: 'R-A-1-3', ADS_YANDEX_REWARDED_TOUCH: 'R-A-1-4',
    ADS_YANDEX_REWARDED_GAME_IDS: `неизвестный, ${puzzleId}, ${puzzleId}`,
  });
  const { games } = await (await fetch(`${base}/api/games`)).json();
  const puzzle = games.find((game) => game.id === puzzleId);
  const other = games.find((game) => game.id !== puzzleId);
  assert.equal(puzzle.ad_rewarded_provider, 'yandex');
  assert.equal(other.ad_rewarded_provider, 'vk');
  const { game } = await (await fetch(`${base}/api/games/${puzzle.id}`)).json();
  assert.equal(game.ad_rewarded_provider, puzzle.ad_rewarded_provider);
  const activity = async (gameId, provider, format) => {
    const r = await post(`${base}/api/games/${gameId}/ad-activity`, { provider, format, event: 'requested' });
    return (await r.json()).counted;
  };
  assert.equal(await activity(puzzle.id, 'yandex', 'rewarded'), true);
  assert.equal(await activity(puzzle.id, 'vk', 'rewarded'), false);
  assert.equal(await activity(puzzle.id, 'vk', 'fullscreen'), true);
  assert.equal(await activity(other.id, 'vk', 'rewarded'), true);
  assert.equal(await activity(other.id, 'yandex', 'rewarded'), false);
});

test('выбранная игра использует только РСЯ, а при отсутствии мобильного блока полноэкранный формат отключён', async () => {
  const gameId = '823fc2845064c19d';
  for (const [fullscreenBlock, expected] of [['', 'none'], ['R-A-1-5', 'yandex']]) {
    const { base } = await start({
      ADS_PROVIDER: 'vk', ADS_BANNER: 'yandex', ADS_YANDEX_GAME_IDS: gameId,
      ADS_YANDEX_REWARDED_DESKTOP: 'R-A-1-3', ADS_YANDEX_REWARDED_TOUCH: 'R-A-1-4',
      ADS_YANDEX_FULLSCREEN_TOUCH: fullscreenBlock,
    });
    const { games } = await (await fetch(`${base}/api/games`)).json();
    const other = games.find((game) => game.id !== gameId);
    assert.equal(other.ad_rewarded_provider, 'vk');
    assert.equal(other.ad_fullscreen_provider, 'vk');
    const { game } = await (await fetch(`${base}/api/games/${gameId}`)).json();
    assert.equal(game.ad_rewarded_provider, 'yandex');
    assert.equal(game.ad_fullscreen_provider, expected);
    const activity = async (provider, format) => {
      const r = await post(`${base}/api/games/${gameId}/ad-activity`, { provider, format, event: 'requested' });
      return (await r.json()).counted;
    };
    assert.equal(await activity('yandex', 'rewarded'), true);
    assert.equal(await activity('vk', 'rewarded'), false);
    assert.equal(await activity('vk', 'fullscreen'), false);
    assert.equal(await activity('yandex', 'fullscreen'), !!fullscreenBlock);
    const show = await post(`${base}/api/games/${gameId}/ad`, { kind: 'fullscreen' });
    assert.equal((await show.json()).counted, !!fullscreenBlock);
  }
});

test('активность по рекламе учитывается по месяцу, игре, сети и формату и видна только владельцу', async () => {
  let now = Date.parse('2026-10-31T20:59:00Z');
  const { base } = await start({ ADS_PROVIDER: 'vk', ADS_BANNER: 'yandex' }, { now: () => now, adminEmails: ['owner@test.ru'] });
  const games = (await (await fetch(`${base}/api/games`)).json()).games.slice(0, 2);
  const details = async (game) => (await (await fetch(`${base}/api/games/${game.id}`)).json()).game;
  const slice = (await details(games[0])).ad_stat_id;
  assert.ok(Number.isInteger(slice) && slice > 0);
  assert.notEqual((await details(games[1])).ad_stat_id, slice);
  assert.equal((await details(games[0])).ad_stat_id, slice);

  const url = `${base}/api/games/${games[0].id}/ad-activity`;
  const send = async (provider, format, event, headers) => (await (await post(url, { provider, format, event }, headers)).json()).counted;
  assert.equal(await send('yandex', 'banner', 'requested'), true);
  assert.equal(await send('yandex', 'banner', 'shown'), true);
  await post(`${base}/api/games/${games[0].id}/ad`, { kind: 'banner_rendered' });
  now += 120_000; // 1 ноября в часовом поясе статистики
  for (const event of ['requested', 'no_fill', 'requested', 'shown', 'rewarded']) {
    assert.equal(await send('vk', 'rewarded', event), true);
  }
  assert.equal(await send('vk', 'banner', 'shown'), false);
  assert.equal(await send('yandex', 'banner', 'rewarded'), false);
  assert.equal(await send('vk', 'rewarded', 'shown', { 'user-agent': 'Googlebot' }), false);
  assert.equal(await send('vk', 'rewarded', 'recommendation'), false);

  const report = `${base}/api/admin/game-ad-activity`;
  assert.equal((await fetch(report)).status, 401);
  const owner = await post(`${base}/api/register`, { email: 'owner@test.ru', password: 'secret123', name: 'Владелец' });
  assert.equal(owner.status, 201);
  const headers = { cookie: owner.headers.getSetCookie()[0].split(';')[0] };
  const november = await (await fetch(report, { headers })).json();
  assert.equal(november.month, '2026-11');
  const { provider, format, requests, shown, no_fill, unconfirmed, rewards } = november.rows.find((row) => row.id === games[0].id);
  assert.deepEqual({ provider, format, requests, shown, no_fill, unconfirmed, rewards },
    { provider: 'vk', format: 'rewarded', requests: 2, shown: 1, no_fill: 1, unconfirmed: 0, rewards: 1 });
  const october = await (await fetch(`${report}?month=2026-10`, { headers })).json();
  const banner = october.rows.find((row) => row.id === games[0].id);
  assert.equal(banner.stat_id, slice);
  assert.equal(banner.provider, 'yandex');
  assert.equal(banner.shown, 1, 'старый счётчик существует отдельно');
  assert.equal((await fetch(`${report}?month=2026-13`, { headers })).status, 400);
});

test('отчёт РСЯ, доля авторов, закрытие месяца и отметка о выплате', async () => {
  const block = 'R-A-123-1';
  const home = 'R-A-123-2';
  const rewarded = 'R-A-123-3';
  const token = 'test-statistics-token';
  let points = [];
  let reportError = false;
  let treeError = false;
  let pagesFetched = 0;
  const fetchImpl = async (url, options) => {
    assert.equal(url.origin, 'https://partner.yandex.ru');
    assert.equal(options.headers.Authorization, `OAuth ${token}`);
    if (url.pathname.endsWith('/tree.json')) {
      const data = { tree: [{ id: 'payment',
        entity_fields: [{ id: 'tag_id' }, { id: 'complex_block_id' }],
        fields: [{ id: 'shows' }, { id: 'partner_wo_nds', title: 'Вознаграждение партнёра' }],
      }] };
      return Response.json(treeError ? { result: 'error', data } : { data });
    }
    const params = url.searchParams;
    assert.equal(params.get('currency'), 'RUB');
    assert.equal(params.get('vat'), 'false');
    assert.deepEqual(JSON.parse(params.get('filter')), ['page_id', 'IN', ['123']]);
    assert.deepEqual(params.getAll('entity_field'), ['tag_id', 'complex_block_id']);
    assert.deepEqual(params.getAll('field'), ['partner_wo_nds', 'shows']);
    assert.ok(['2026-10-31', '2026-11-26'].includes(params.getAll('period')[1]));
    if (reportError) return new Response('', { status: 403 });
    pagesFetched++;
    const { offset } = JSON.parse(params.get('limits'));
    return Response.json({ result: 'ok', data: {
      measures: { partner_wo_nds: { type: 'number' }, shows: { type: 'number' } },
      points: offset === 0 ? points.slice(0, 2) : points.slice(2),
      is_last_page: offset > 0,
    } });
  };
  const { base, dir } = await start({
    ADS_PROVIDER: 'vk', ADS_BANNER: 'yandex', ADS_YANDEX_BANNER: block, ADS_YANDEX_HOME_BANNER: home,
    ADS_YANDEX_REWARDED_DESKTOP: rewarded, ADS_YANDEX_REWARDED_TOUCH: 'R-A-123-4',
    ADS_YANDEX_REWARDED_GAME_IDS: '823fc2845064c19d',
  }, {
    now: () => Date.parse('2026-11-26T11:00:00+03:00'), adminEmails: ['owner@test.ru'], fetchImpl, yandexStatsToken: token,
    payoutEncryptionKey: 'b6'.repeat(32),
  });
  const register = async (email, name) => {
    const response = await post(`${base}/api/register`, { email, password: 'test-password', name });
    assert.equal(response.status, 201);
    return { cookie: response.headers.getSetCookie()[0].split(';')[0] };
  };
  const owner = await register('owner@test.ru', 'Владелец');
  const developer = async (email, name) => {
    const headers = await register(email, name);
    const { user } = await (await fetch(`${base}/api/me`, { headers })).json();
    assert.equal((await post(`${base}/api/developer/application`, { studio: name, about: 'Делаю браузерные игры.', contact: '@author' }, headers)).status, 201);
    assert.equal((await post(`${base}/api/admin/developers/${user.id}`, { action: 'approve' }, owner)).status, 200);
    return { headers, user };
  };
  const { headers: dev, user } = await developer('dev@test.ru', 'Автор');
  const other = await developer('another@test.ru', 'Автор');
  const withoutGames = await developer('starting@test.ru', 'Новая студия');
  const publish = async (title, headers = dev) => {
    const url = `${base}/api/games?${new URLSearchParams({ title, genre: 'Аркады' })}`;
    const response = await fetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'text/html' }, body: '<html></html>' });
    assert.equal(response.status, 201);
    const { game } = await response.json();
    assert.equal((await post(`${base}/api/admin/games/${game.id}`, { action: 'approve' }, owner)).status, 200);
    return game;
  };
  const games = (await (await fetch(`${base}/api/games`)).json()).games;
  const studio = games.find((game) => game.slug === 'ogonek');
  const sliceOf = async (game) => (await (await fetch(`${base}/api/games/${game.id}`)).json()).game.ad_stat_id;
  const firstGame = await publish('Первая игра');
  const first = await sliceOf(firstGame);
  const second = await sliceOf(await publish('Вторая игра'));
  const third = await sliceOf(await publish('Игра без данных'));
  await publish('Игра одноимённого автора', other.headers);
  const point = (statId, revenue, blockId = block) => ({
    dimensions: { tag_id: String(statId), complex_block_id: blockId },
    measures: [{ partner_wo_nds: revenue, shows: 30 }],
  });
  points = [point(first, '20.109'), point(second, 10), point(await sliceOf(studio), 40), point(0, 4),
    point(first, 99, home), point(first, 0, rewarded)];

  const endpoint = `${base}/api/admin/game-ad-settlement`;
  const mySettlement = `${base}/api/my/game-ad-settlement`;
  const myDetails = mySettlement + '/payout-details';
  const ownerDetails = endpoint + '/payout-details/' + user.id;
  const october = '?month=2026-10';
  const get = (url, headers) => fetch(url, { headers });
  const putDetails = (payload, headers) => fetch(myDetails, {
    method: 'PUT', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
  const moderator = await register('mod@test.ru', 'Модератор');
  assert.equal((await post(`${base}/api/admin/team`, { email: 'mod@test.ru' }, owner)).status, 201);
  assert.equal((await get(mySettlement)).status, 401);
  assert.equal((await get(myDetails, moderator)).status, 403);
  assert.equal((await get(ownerDetails, moderator)).status, 403);
  assert.equal((await get(ownerDetails, other.headers)).status, 403);
  const sbp = { phone: '8 (999) 123-45-67', bank: 'Банк «Тест»', recipient: 'Иван И.' };
  assert.equal((await putDetails({ ...sbp, phone: '12345' }, dev)).status, 400);
  assert.equal((await putDetails(sbp, { ...dev, origin: 'https://other.example' })).status, 403);
  const savedDetails = await (await putDetails({ ...sbp, userId: other.user.id }, dev)).json();
  assert.deepEqual(savedDetails.details, { ...sbp, phone: '+79991234567', updatedAt: Date.parse('2026-11-26T11:00:00+03:00') });
  const ownerRead = await get(ownerDetails, owner);
  assert.equal(ownerRead.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await ownerRead.json(), savedDetails);
  assert.deepEqual(await (await get(myDetails, other.headers)).json(), { available: true, details: null });
  const changedDetails = { ...sbp, bank: 'Другой банк' };
  assert.equal((await putDetails(changedDetails, dev)).status, 200);
  assert.equal((await (await get(myDetails, dev)).json()).details.bank, changedDetails.bank);
  assert.equal((await fetch(endpoint)).status, 401);
  assert.equal((await fetch(endpoint, { headers: dev })).status, 403);
  assert.equal((await post(endpoint + '/import' + october, {}, dev)).status, 403);
  const emptyMonth = await (await fetch(endpoint, { headers: owner })).json();
  assert.equal(emptyMonth.report, null);
  assert.equal(emptyMonth.developers.find((author) => author.id === user.id).games.length, 3);
  assert.deepEqual(emptyMonth.developers.find((author) => author.id === withoutGames.user.id).games, []);
  const current = await (await post(endpoint + '/import', {}, owner)).json();
  assert.equal(current.canClose, false);
  assert.equal(current.report.through, '2026-11-26');
  const loaded = await (await post(endpoint + '/import' + october, {}, owner)).json();
  assert.equal(pagesFetched, 4);
  assert.equal(loaded.canClose, true);
  assert.equal(loaded.report.through, '2026-10-31');
  assert.equal(loaded.report.authorPercent, 70);
  assert.deepEqual(
    [loaded.report.total, loaded.report.due, loaded.report.gamely, loaded.report.unassigned],
    [7411, 2108, 4903, 400],
  );
  assert.deepEqual(loaded.report.authors, [{ id: user.id, name: 'Автор', due: 2108, paidOn: null }]);
  const card = (data, id = user.id) => data.developers.find((author) => author.id === id);
  const breakdown = card(loaded);
  assert.deepEqual([breakdown.revenue, breakdown.due, breakdown.paid, breakdown.remaining], [3011, 2108, 0, 2108]);
  assert.deepEqual(breakdown.games.map((game) => [game.statId, game.shows, game.revenue, game.due]),
    [[first, 60, 2011, 1408], [second, 30, 1000, 700], [third, null, null, null]]);
  assert.equal(card(loaded, other.user.id).revenue, null);
  assert.deepEqual(card(loaded, other.user.id).games.map((game) => game.title), ['Игра одноимённого автора']);
  const draft = await (await get(mySettlement + october, dev)).json();
  assert.equal(draft.statement.preliminary, true);
  assert.equal(draft.statement.through, '2026-10-31');
  assert.equal(draft.statement.due, 2108);
  assert.equal(draft.statement.games.length, 2);
  const isolated = await (await get(mySettlement + october + '&authorId=' + user.id, other.headers)).json();
  assert.deepEqual([isolated.statement.due, isolated.statement.games], [0, []]);
  assert.equal((await (await get(mySettlement + '?month=2026-09', dev)).json()).statement, null);
  assert.ok(!JSON.stringify(loaded).includes('79991234567'));

  treeError = true;
  assert.equal((await post(endpoint + '/import' + october, {}, owner)).status, 502);
  assert.equal(pagesFetched, 4);
  treeError = false;
  reportError = true;
  const rejected = await post(endpoint + '/import' + october, {}, owner);
  assert.equal(rejected.status, 502);
  assert.ok(!(await rejected.text()).includes(token));
  const previous = await (await fetch(endpoint + october, { headers: owner })).json();
  assert.deepEqual(previous, loaded);
  assert.equal((await post(endpoint + '/paid' + october, { authorId: user.id, paidOn: '2026-11-25' }, owner)).status, 409);
  assert.equal((await post(endpoint + '/close' + october, { revision: 999 }, owner)).status, 409);
  assert.equal((await post(endpoint + '/close' + october, { revision: loaded.revision }, owner)).status, 200);
  const latest = await (await get(mySettlement, dev)).json();
  assert.equal(latest.month, '2026-11');
  assert.equal(latest.statement.preliminary, true);
  const ownMonth = await (await get(mySettlement + october, dev)).json();
  assert.equal(ownMonth.statement.preliminary, false);
  assert.equal(ownMonth.month, '2026-10');
  assert.deepEqual(ownMonth.statement.games, [
    { title: 'Первая игра', shows: 60, revenue: 2011, due: 1408 },
    { title: 'Вторая игра', shows: 30, revenue: 1000, due: 700 },
  ]);
  assert.deepEqual([ownMonth.statement.due, ownMonth.statement.paid, ownMonth.statement.paidOn], [2108, 0, null]);
  const otherMonth = await (await get(mySettlement + october + '&authorId=' + user.id, other.headers)).json();
  assert.deepEqual([otherMonth.statement.due, otherMonth.statement.games], [0, []]);
  assert.equal(latest.statement.through, '2026-11-26');
  assert.equal((await post(endpoint + '/import' + october, {}, owner)).status, 409);
  assert.equal((await post(endpoint + '/paid' + october, { authorId: user.id, paidOn: '2026-11-30' }, owner)).status, 400);
  const paid = (paidOn) => post(endpoint + '/paid' + october, { authorId: user.id, paidOn }, owner).then((result) => result.json());
  const transferred = await paid('2026-11-25');
  assert.equal(transferred.report.authors[0].paidOn, '2026-11-25');
  assert.deepEqual([card(transferred).paid, card(transferred).remaining], [2108, 0]);
  assert.equal((await paid('2026-11-26')).report.authors[0].paidOn, '2026-11-25');
  const paidMonth = await (await get(mySettlement + october, dev)).json();
  assert.deepEqual([paidMonth.statement.due, paidMonth.statement.paid, paidMonth.statement.paidOn], [2108, 2108, '2026-11-25']);

  assert.equal((await fetch(`${base}/api/games/${firstGame.id}`, { method: 'DELETE', headers: dev })).status, 200);
  const afterRemoval = await (await fetch(endpoint + october, { headers: owner })).json();
  assert.equal(card(afterRemoval).games[0].statId, first, 'игра из закрытого отчёта остаётся в карточке');
  assert.equal(card(afterRemoval).revenue, 3011);

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'igrodrom.db'));
  try {
    const sealed = db.prepare('SELECT sealed FROM game_ad_payout_details WHERE user_id = ?').get(user.id).sealed;
    for (const value of ['+79991234567', changedDetails.bank, changedDetails.recipient]) {
      assert.equal(Buffer.from(sealed).includes(Buffer.from(value)), false, 'Реквизиты в SQLite зашифрованы');
    }
    const month = '2026-10';
    const stored = JSON.parse(db.prepare('SELECT snapshot FROM game_ad_settlements WHERE month = ?').get(month).snapshot);
    for (const game of stored.games) delete game.authorId;
    db.prepare('UPDATE game_ad_settlements SET snapshot = ? WHERE month = ?').run(JSON.stringify(stored), month);
    const legacy = card(await (await fetch(endpoint + october, { headers: owner })).json());
    assert.deepEqual([legacy.revenue, legacy.due, legacy.paid, legacy.incomplete], [null, 2108, 2108, true]);
    const legacyAuthor = (await (await get(mySettlement + october, dev)).json()).statement;
    assert.deepEqual([legacyAuthor.due, legacyAuthor.games, legacyAuthor.incomplete], [2108, [], true]);
  } finally {
    db.close();
  }
  assert.equal((await fetch(myDetails, { method: 'DELETE', headers: dev })).status, 200);
  assert.deepEqual(await (await get(ownerDetails, owner)).json(), { available: true, details: null });
  assert.equal((await (await get(mySettlement + october, dev)).json()).statement.paid, 2108);
});

test('без ключа СБП нельзя сохранить реквизиты, но выписка доступна', async () => {
  const { base } = await start({}, { adminEmails: ['owner@test.ru'] });
  const registered = await post(`${base}/api/register`, { email: 'owner@test.ru', password: 'test-password', name: 'Владелец' });
  const headers = { cookie: registered.headers.getSetCookie()[0].split(';')[0] };
  const statement = `${base}/api/my/game-ad-settlement`;
  const details = statement + '/payout-details';
  assert.equal((await fetch(statement, { headers })).status, 200);
  assert.deepEqual(await (await fetch(details, { headers })).json(), { available: false, details: null });
  const save = await fetch(details, { method: 'PUT', headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '+79991234567', bank: 'Банк', recipient: 'Иван' }) });
  assert.equal(save.status, 503);
});

// ---------- площадка и игра: пауза на время рекламы ----------
function fakeWindow() {
  const listeners = new Set();
  const win = {
    setTimeout, clearTimeout, TextEncoder, URLSearchParams, JSON, Promise, Date, console, crypto,
    location: { pathname: '/play/x/index.html', search: '' },
    navigator: { userAgent: 'Mozilla/5.0 Chrome/130' },
    addEventListener: (type, fn) => { if (type === 'message') listeners.add(fn); },
    removeEventListener: (type, fn) => { if (type === 'message') listeners.delete(fn); },
    dispatch: (event) => { for (const fn of [...listeners]) fn(event); },
  };
  Object.defineProperty(win, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  win.window = win;
  win.globalThis = win;
  return win;
}
function hosted(ads, onAd) {
  const parent = fakeWindow();
  const child = fakeWindow();
  parent.parent = parent;
  child.parent = parent;
  parent.postMessage = (msg) => setTimeout(() => parent.dispatch({ source: child, data: structuredClone(msg) }), 0);
  child.postMessage = (msg) => setTimeout(() => child.dispatch({ source: parent, data: structuredClone(msg) }), 0);
  vm.runInNewContext(fs.readFileSync(path.join(root, 'sdk-host.js'), 'utf8'), parent);
  parent.IgrodromHost.attach({ contentWindow: child }, { gameId: 'g', live: false, ads, onAd });
  vm.runInNewContext(fs.readFileSync(path.join(root, 'sdk.js'), 'utf8'), child);
  return child;
}

test('реклама показана: игра встаёт на паузу, узнаёт результат, потом продолжает; показ засчитан', async () => {
  const counted = [];
  const ads = {
    fullscreen: async (hooks) => { hooks.open(); await new Promise((r) => setTimeout(r, 10)); return { shown: true }; },
    rewarded: async (hooks) => { hooks.open(); return { rewarded: true, shown: true }; },
  };
  const child = hosted(ads, (kind) => counted.push(kind));
  const sdk = await child.Gamely.init();
  const log = [];
  sdk.on('pause', () => log.push('pause'));
  sdk.on('resume', () => log.push('resume'));
  const r = await sdk.ads.fullscreen();
  log.push(`shown:${r.shown}`);
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(log, ['pause', 'shown:true', 'resume']);

  const ysdk = await child.YaGames.init();
  const ya = [];
  ysdk.on('game_api_pause', () => ya.push('pause'));
  ysdk.on('game_api_resume', () => ya.push('resume'));
  await new Promise((done) => ysdk.adv.showFullscreenAdv({ callbacks: {
    onOpen: () => ya.push('open'),
    onClose: (shown) => { ya.push(`close:${shown}`); setTimeout(done, 10); },
  } }));
  assert.deepEqual(ya, ['pause', 'open', 'close:true', 'resume'], 'Яндекс-игра получает onOpen, когда реклама реально открылась');
  await sdk.ads.rewarded();
  assert.deepEqual(counted, ['fullscreen', 'fullscreen', 'rewarded']);
});

test('реклама не показана (частота, нет сети): без паузы и без onOpen', async () => {
  const counted = [];
  const child = hosted({ fullscreen: async () => ({ shown: false }), rewarded: async () => ({ rewarded: false, shown: false }) },
    (kind) => counted.push(kind));
  const ysdk = await child.YaGames.init();
  const ya = [];
  ysdk.on('game_api_pause', () => ya.push('pause'));
  await new Promise((done) => ysdk.adv.showFullscreenAdv({ callbacks: {
    onOpen: () => ya.push('open'),
    onClose: (shown) => { ya.push(`close:${shown}`); setTimeout(done, 10); },
  } }));
  assert.deepEqual(ya, ['close:false']);
  ya.length = 0;
  await new Promise((done) => ysdk.adv.showRewardedVideo({ callbacks: {
    onRewarded: () => ya.push('reward'),
    onClose: () => { ya.push('close'); done(); },
  } }));
  assert.deepEqual(ya, ['close'], 'реклама не досмотрена — награды нет');
  assert.deepEqual(counted, []);
});

test('завершённый уровень передаётся по SDK и не ждёт показа, если реклама недоступна', async () => {
  const child = hosted({ fullscreen: async (hooks) => {
    assert.equal(hooks.afterLevel, true);
    return { shown: false };
  } }, () => assert.fail('Несостоявшийся показ не засчитывается'));
  const sdk = await child.Gamely.init();
  assert.equal((await sdk.ads.levelComplete()).shown, false);
});
