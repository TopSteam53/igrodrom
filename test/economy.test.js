// Покупки через ЮKassa (подставной API) и аватарки игроков.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.js';
import { yookassaFromEnv } from '../server/economy.js';
import { adsFromEnv } from '../server/config.js';
import { sniffImage } from '../server/images.js';

let server, base, dataDir, publicDir;
let clockOffset = 0;
const payments = new Map(); // подставная ЮKassa: id → платёж
const calls = [];

// Минимальная ЮKassa: создать платёж и прочитать его. Статус меняет тест.
async function fakeKassa(url, init = {}) {
  calls.push({ url, init });
  assert.match(init.headers.Authorization, /^Basic /);
  const m = url.match(/\/payments(?:\/([\w-]+))?$/);
  if (init.method === 'POST' && m && !m[1]) {
    assert.ok(init.headers['Idempotence-Key'], 'у создания платежа есть ключ идемпотентности');
    const body = JSON.parse(init.body);
    const id = `pay-${payments.size + 1}`;
    const p = { id, status: 'pending', paid: false, amount: body.amount, metadata: body.metadata, description: body.description,
      confirmation: { type: 'redirect', confirmation_url: `https://yoomoney.test/checkout/${id}` }, receipt: body.receipt };
    payments.set(id, p);
    return Response.json(p);
  }
  if (init.method === 'GET' && m && payments.has(m[1])) return Response.json(payments.get(m[1]));
  return Response.json({ type: 'error', code: 'not_found' }, { status: 404 });
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igrodrom-eco-'));
  publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'igrodrom-ecopub-'));
  server = createApp({
    dataDir, publicDir, adminEmails: ['owner@test.ru'], siteUrl: 'https://igry.test',
    yookassa: yookassaFromEnv({ YOOKASSA_SHOP_ID: '12345', YOOKASSA_SECRET_KEY: 'test_secret', YOOKASSA_RECEIPT: '1' }),
    ads: adsFromEnv({ ADS_YANDEX_REWARDED_DESKTOP: 'R-A-000001-3' }),
    now: () => Date.now() + clockOffset,
    fetchImpl: fakeKassa,
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(publicDir, { recursive: true, force: true });
});

function browser() {
  const jar = {};
  return async (method, url, body, type = 'application/json') => {
    const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, {
      method,
      headers: { ...(cookie && { cookie }), ...(body !== undefined && { 'content-type': type }) },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';');
      jar[kv.slice(0, kv.indexOf('='))] = kv.slice(kv.indexOf('=') + 1);
    }
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}
async function player(email, name = 'Игрок') {
  const b = browser();
  assert.equal((await b('POST', '/api/register', { email, password: 'secret123', name })).status, 201);
  return b;
}
const webhook = (paymentId, event = 'payment.succeeded') => fetch(`${base}/api/payments/yookassa`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ type: 'notification', event, object: { id: paymentId, status: 'succeeded' } }),
});

test('ЮKassa без ключей отключена', () => {
  assert.equal(yookassaFromEnv({}).enabled, false);
});

test('покупка: 100 ₽ за 30 дней без рекламы, оплата продлевает срок один раз', async () => {
  const p = await player('buyer@test.ru', 'Покупатель');
  const pass = (await p('GET', '/api/me/coins')).data.noAdsPass;
  assert.deepEqual(pass, { enabled: true, test: true, price: 100, days: 30 });

  assert.equal((await p('POST', '/api/coins/orders', { pack: 'p2' })).status, 410);
  const day = await p('POST', '/api/me/no-ads');
  const paidThrough = day.data.noAdsUntil;
  const r = await p('POST', '/api/coins/orders', { product: 'no_ads', amount: 1 });
  assert.equal(r.status, 201);
  assert.match(r.data.confirmation_url, /^https:\/\/yoomoney\.test\/checkout\//);
  const orderId = r.data.order.id;
  const pay = [...payments.values()].at(-1);
  assert.deepEqual(pay.amount, { value: '100.00', currency: 'RUB' });
  assert.equal(pay.metadata.order_id, orderId);
  assert.equal(pay.receipt.customer.email, 'buyer@test.ru', 'чек уходит на почту покупателя');
  const create = calls.find((c) => c.init.method === 'POST');
  assert.equal(JSON.parse(create.init.body).confirmation.return_url, `https://igry.test/account.html?order=${orderId}#coins`);

  let s = await p('GET', `/api/coins/orders/${orderId}`);
  assert.equal(s.data.order.status, 'pending');
  assert.equal(s.data.noAdsUntil, paidThrough);

  // Уведомление без настоящей оплаты ничего не даёт: статус проверяется запросом в ЮKassa.
  await webhook(pay.id);
  assert.equal((await p('GET', '/api/me')).data.user.noAdsUntil, paidThrough);

  // Сумма не сошлась — не зачисляем.
  Object.assign(pay, { status: 'succeeded', paid: true, amount: { value: '1.00', currency: 'RUB' } });
  await webhook(pay.id);
  assert.equal((await p('GET', '/api/me')).data.user.noAdsUntil, paidThrough);

  pay.amount = { value: '100.00', currency: 'RUB' };
  await Promise.all([webhook(pay.id), p('GET', `/api/coins/orders/${orderId}`), webhook(pay.id)]);
  s = await p('GET', `/api/coins/orders/${orderId}`);
  assert.equal(s.data.order.status, 'paid');
  assert.equal(s.data.order.product, 'no_ads');
  assert.equal(s.data.noAdsUntil, paidThrough + 30 * 864e5);
  assert.equal(s.data.coins, 20);

  // Чужой заказ не виден.
  const other = await player('other@test.ru');
  assert.equal((await other('GET', `/api/coins/orders/${orderId}`)).status, 404);
});

test('отменённый платёж не выдаёт период без рекламы', async () => {
  const p = await player('cancel@test.ru');
  const { order } = (await p('POST', '/api/coins/orders', { product: 'no_ads' })).data;
  const pay = [...payments.values()].at(-1);
  pay.status = 'canceled';
  await webhook(pay.id, 'payment.canceled');
  const s = await p('GET', `/api/coins/orders/${order.id}`);
  assert.equal(s.data.order.status, 'canceled');
  assert.equal(s.data.coins, 50);
  assert.equal(s.data.noAdsUntil, 0);
  assert.equal((await webhook('pay-unknown')).status, 200);
  assert.equal((await p('POST', '/api/coins/orders', {})).status, 400);
});

test('оплачиваемый старый заказ монеток исполняется по прежним условиям', async () => {
  const p = await player('legacy-payment@test.ru');
  const userId = (await p('GET', '/api/me')).data.user.id;
  const orderId = 'c0ffeec0ffeecafe';
  const paymentId = 'pay-legacy';
  const db = new DatabaseSync(path.join(dataDir, 'igrodrom.db'));
  try {
    db.prepare(`INSERT INTO coin_orders (id, user_id, coins, amount, status, payment_id, created_at)
                VALUES (?, ?, 100, 99, 'pending', ?, ?)`).run(orderId, userId, paymentId, Date.now());
  } finally { db.close(); }
  payments.set(paymentId, {
    id: paymentId, status: 'succeeded', paid: true,
    amount: { value: '99.00', currency: 'RUB' }, metadata: { order_id: orderId },
  });
  await webhook(paymentId);
  const s = await p('GET', `/api/coins/orders/${orderId}`);
  assert.equal(s.data.order.product, 'coins');
  assert.equal(s.data.coins, 150);
  assert.equal(s.data.noAdsUntil, 0);
});

test('витрина: цена задаётся сервером, неоплаченный заказ возобновляется, оплаченный предмет выдаётся один раз', async () => {
  const p = await player('shop-checkout@test.ru');
  const item = 'frame:dashed';
  const request = { product: 'shop_item', item, amount: 1 };
  assert.equal((await p('POST', '/api/coins/orders', { ...request, item: 'frame:soul' })).status, 400);
  const r = await p('POST', '/api/coins/orders', request);
  assert.equal(r.status, 201);
  assert.equal(r.data.order.amount, 49);
  assert.equal(r.data.order.item, item);
  const orderId = r.data.order.id;
  const pay = [...payments.values()].at(-1);
  assert.deepEqual(pay.amount, { value: '49.00', currency: 'RUB' });
  assert.equal(JSON.parse(calls.findLast((call) => call.init.method === 'POST').init.body).confirmation.return_url,
    `https://igry.test/account.html?order=${orderId}#shop`);
  assert.equal((await p('POST', '/api/coins/orders', request)).data.order.id, orderId);
  assert.equal((await p('POST', '/api/shop/views', { item })).status, 409);
  assert.equal((await p('GET', '/api/shop')).data.items.find((entry) => entry.id === item).owned, false);

  Object.assign(pay, { status: 'succeeded', paid: true });
  await Promise.all([webhook(pay.id), p('GET', `/api/coins/orders/${orderId}`)]);
  assert.equal((await p('GET', `/api/coins/orders/${orderId}`)).data.order.status, 'paid');
  const shop = (await p('GET', '/api/shop')).data;
  assert.equal(shop.items.find((entry) => entry.id === item).owned, true);
  assert.equal(shop.coins, 50);
  assert.equal((await p('POST', '/api/coins/orders', request)).status, 409);
  assert.equal((await p('POST', '/api/shop/equip', { slot: 'frame', item })).status, 200);
});

test('витрина: только законченные просмотры продвигают предмет, чужие и повторные билеты не засчитываются', async () => {
  const p = await player('rewarded-buyer@test.ru');
  const other = await player('rewarded-other@test.ru');
  const item = 'frame:dashed';
  const progress = (data) => data.items.find((entry) => entry.id === item);
  assert.equal((await p('POST', '/api/shop/views', { item: 'frame:soul' })).status, 400);
  const attempt = await p('POST', '/api/shop/views', { item });
  assert.equal(attempt.status, 201);
  const ticket = attempt.data.ticket;
  assert.equal((await p('POST', '/api/shop/views', { item })).status, 409);
  assert.equal((await p('POST', '/api/coins/orders', { product: 'shop_item', item })).status, 409);
  assert.equal((await other('POST', '/api/shop/views/complete', { ticket, rewarded: true })).status, 404);
  assert.equal((await p('POST', '/api/shop/views/complete', { ticket, rewarded: true })).status, 409);
  assert.equal(progress((await p('POST', '/api/shop/views/complete', { ticket, rewarded: false })).data).views, 0);

  for (let count = 1; count <= 2; count++) {
    const { ticket: completed } = (await p('POST', '/api/shop/views', { item })).data;
    clockOffset += 6000;
    const result = await p('POST', '/api/shop/views/complete', { ticket: completed, rewarded: true });
    assert.equal(result.status, 200);
    assert.equal(progress(result.data).views, count);
    assert.equal(progress(result.data).owned, count === 2);
    assert.equal(progress((await p('POST', '/api/shop/views/complete', { ticket: completed, rewarded: true })).data).views, count);
  }
  assert.equal((await p('POST', '/api/shop/views', { item })).status, 409);
});

// Картинки 64×64 разных форматов: только заголовки, тела хватает для проверки размеров.
function png(w, h) {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
}
function jpeg(w, h) {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08]),
    Buffer.from([h >> 8, h & 255, w >> 8, w & 255]), Buffer.alloc(40)]);
}

test('картинки: тип по сигнатуре и размеры', () => {
  assert.deepEqual(sniffImage(png(300, 200)), { type: 'png', width: 300, height: 200 });
  assert.deepEqual(sniffImage(jpeg(640, 480)), { type: 'jpeg', width: 640, height: 480 });
  const webp = Buffer.alloc(40);
  webp.write('RIFF', 0, 'latin1'); webp.write('WEBPVP8X', 8, 'latin1'); webp.writeUIntLE(255, 24, 3); webp.writeUIntLE(127, 27, 3);
  assert.deepEqual(sniffImage(webp), { type: 'webp', width: 256, height: 128 });
  assert.equal(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'.padEnd(64))), null);
});

test('аватарки: готовая сразу, своя — после проверки модератором', async () => {
  const p = await player('ava@test.ru', 'Ава');
  let me = (await p('GET', '/api/me')).data.user;
  assert.equal(me.avatar, null);

  assert.equal((await p('PUT', '/api/me/avatar', { preset: 17 })).status, 400);
  assert.equal((await p('PUT', '/api/me/avatar', { preset: 7 })).data.avatar, '/avatars/7.svg');

  assert.equal((await p('POST', '/api/me/avatar', Buffer.from('not an image'.padEnd(64)), 'image/png')).status, 400);
  assert.equal((await p('POST', '/api/me/avatar', png(20, 20), 'image/png')).status, 400, 'слишком маленькая');
  const up = await p('POST', '/api/me/avatar', png(256, 256), 'image/png');
  assert.equal(up.status, 201);
  assert.equal(up.data.avatar, '/avatars/7.svg', 'пока на проверке — прежняя');
  assert.match(up.data.avatarPending, /^\/avatars\/u\/[0-9a-f]{32}\.png$/);
  const file = await fetch(base + up.data.avatarPending);
  assert.equal(file.headers.get('content-type'), 'image/png');
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');

  const owner = await player('owner@test.ru', 'Владелец');
  const { id } = me;
  assert.equal((await p('GET', '/api/admin/avatars')).status, 403);
  const queue = (await owner('GET', '/api/admin/avatars')).data.avatars;
  assert.deepEqual(queue.map((a) => [a.user_id, a.url]), [[id, up.data.avatarPending]]);

  // Отказ — с причиной, картинка удаляется.
  assert.equal((await owner('POST', `/api/admin/avatars/${id}`, { action: 'reject', reason: 'Чужое фото' })).status, 200);
  me = (await p('GET', '/api/me')).data.user;
  assert.deepEqual([me.avatar, me.avatarPending, me.avatarNote], ['/avatars/7.svg', null, 'Чужое фото']);
  assert.equal((await fetch(base + up.data.avatarPending)).status, 404);

  // Одобрение — своя становится аватаркой и видна в таблицах рекордов и отзывах.
  const again = await p('POST', '/api/me/avatar', png(128, 128), 'image/png');
  assert.equal((await owner('POST', `/api/admin/avatars/${id}`, { action: 'approve' })).status, 200);
  me = (await p('GET', '/api/me')).data.user;
  assert.equal(me.avatar, again.data.avatarPending);
  assert.equal(me.avatarPending, null);
  assert.equal((await owner('GET', '/api/admin/avatars')).data.avatars.length, 0);

  // Модератору проверка не нужна.
  const mine = await owner('POST', '/api/me/avatar', png(128, 128), 'image/png');
  assert.match(mine.data.avatar, /^\/avatars\/u\//);
});
