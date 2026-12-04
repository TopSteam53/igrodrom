// Монетки — валюта сайта. Откуда берутся: подарок при регистрации,
// бонус за вход раз в день (серия дней подряд — в server/rewards.js), награды за достижения, турнир недели
// и приглашения, выдача владельцем. Куда уходят: покупки в играх через SDK и витрина (server/shop.js).
// Каждое движение пишется в журнал coin_ledger, баланс — в users.coins.
import { randomBytes } from 'node:crypto';
import { shopOffer, SHOP_ATTEMPT_MS } from './shop.js';

export const WELCOME_COINS = 50;
const MAX_GRANT = 100000;
const ORDER_TTL_MS = 2 * 3600 * 1000;  // неоплаченный заказ живёт 2 часа
const YOOKASSA_API = 'https://api.yookassa.ru/v3';

const NO_ADS_PASS = { price: 100, days: 30 };

export function yookassaFromEnv(env = {}) {
  const shopId = String(env.YOOKASSA_SHOP_ID || '').trim();
  const secretKey = String(env.YOOKASSA_SECRET_KEY || '').trim();
  return {
    shopId, secretKey,
    enabled: !!(shopId && secretKey),
    test: secretKey.startsWith('test_'),
    apiUrl: String(env.YOOKASSA_API_URL || YOOKASSA_API).replace(/\/+$/, ''),
    // Чек от ЮKassa (54-ФЗ) для ИП и ООО. Самозанятым не нужен: ЮKassa сама передаёт продажу в «Мой налог».
    receipt: env.YOOKASSA_RECEIPT === '1',
    vatCode: Number(env.YOOKASSA_VAT_CODE) || 1, // 1 — без НДС
  };
}

export function migrateLedger(db) {
  db.exec(`
    -- Все движения монеток: + покупка, подарок, бонус, выдача; − трата в игре, списание владельцем.
    CREATE TABLE IF NOT EXISTS coin_ledger (
      id         INTEGER PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      delta      INTEGER NOT NULL,
      kind       TEXT NOT NULL,      -- purchase | welcome | daily | grant | spend | achievement | tournament | referral
                                     -- | shop (витрина) | play (старое начисление за время)
      title      TEXT NOT NULL,      -- что увидит игрок в истории
      game_id    TEXT REFERENCES games(id) ON DELETE SET NULL,
      ref        TEXT,               -- id заказа или платежа
      actor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL, -- кто выдал вручную
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS coin_ledger_by_user ON coin_ledger(user_id, created_at);
    CREATE INDEX IF NOT EXISTS coin_ledger_by_kind ON coin_ledger(kind, created_at);

    -- Заказы через ЮKassa.
    CREATE TABLE IF NOT EXISTS coin_orders (
      id         TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      coins      INTEGER NOT NULL,
      amount     INTEGER NOT NULL,   -- рубли
      status     TEXT NOT NULL DEFAULT 'new', -- new | pending | paid | canceled
      payment_id TEXT UNIQUE,
      confirmation_url TEXT,
      created_at INTEGER NOT NULL,
      paid_at    INTEGER,
      product    TEXT NOT NULL DEFAULT 'coins',
      item       TEXT
    );
    CREATE INDEX IF NOT EXISTS coin_orders_by_user ON coin_orders(user_id, created_at);
    CREATE INDEX IF NOT EXISTS coin_orders_by_status ON coin_orders(status, created_at);
  `);
  const orders = db.prepare('PRAGMA table_info(coin_orders)').all();
  if (!orders.some((column) => column.name === 'product')) {
    db.exec("ALTER TABLE coin_orders ADD COLUMN product TEXT NOT NULL DEFAULT 'coins'");
  }
  if (!orders.some((column) => column.name === 'item')) db.exec('ALTER TABLE coin_orders ADD COLUMN item TEXT');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS shop_checkout_open ON coin_orders(user_id, item)
    WHERE product = 'shop_item' AND status IN ('new', 'pending')`);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('daily_bonus_day')) db.exec('ALTER TABLE users ADD COLUMN daily_bonus_day TEXT');
  // Старые записи (до журнала): начисления за время в играх и траты переносим один раз.
  const empty = !db.prepare('SELECT 1 FROM coin_ledger LIMIT 1').get();
  if (empty) {
    db.exec(`
      INSERT INTO coin_ledger (user_id, delta, kind, title, created_at)
        SELECT user_id, earned, 'play', 'За время в играх', last_at FROM coin_daily WHERE earned > 0;
      INSERT INTO coin_ledger (user_id, delta, kind, title, game_id, created_at)
        SELECT user_id, -amount, 'spend', title || ' — ' || game_title, game_id, created_at FROM coin_spends;
    `);
  }
}

export function createEconomy({
  db, now, dayOf, send, readJson, HttpError, requireUser, requireOwner, logAction, createLimiter,
  siteUrl, yookassa, fetchImpl = fetch, daily,
}) {
  const orderLimiter = createLimiter({ max: 10, windowMs: 3600 * 1000 });
  const q = {
    coinsOf: db.prepare('SELECT coins FROM users WHERE id = ?'),
    add: db.prepare('UPDATE users SET coins = coins + ? WHERE id = ?'),
    take: db.prepare('UPDATE users SET coins = coins - ? WHERE id = ? AND coins >= ?'),
    ledger: db.prepare(`INSERT INTO coin_ledger (user_id, delta, kind, title, game_id, ref, actor_id, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    history: db.prepare(`SELECT delta, kind, title, game_id, created_at FROM coin_ledger WHERE user_id = ?
                         ORDER BY created_at DESC, id DESC LIMIT ?`),
    insertCheckout: db.prepare('INSERT INTO coin_orders (id, user_id, coins, amount, created_at, product, item) VALUES (?, ?, 0, ?, ?, ?, ?)'),
    ownerHasItem: db.prepare('SELECT 1 FROM user_items WHERE user_id = ? AND item = ?'),
    giveItem: db.prepare('INSERT OR IGNORE INTO user_items (user_id, item, bought_at) VALUES (?, ?, ?)'),
    openItemOrder: db.prepare(`SELECT * FROM coin_orders WHERE user_id = ? AND item = ? AND product = 'shop_item' AND status IN ('new', 'pending')`),
    watchingItem: db.prepare('SELECT 1 FROM shop_ad_views WHERE user_id = ? AND item = ? AND finished_at IS NULL AND started_at > ?'),
    extendPass: db.prepare('UPDATE users SET no_ads_until = MAX(COALESCE(no_ads_until, 0), ?) + ? WHERE id = ?'),
    passExpiry: db.prepare('SELECT no_ads_until FROM users WHERE id = ?'),
    setPayment: db.prepare("UPDATE coin_orders SET status = 'pending', payment_id = ?, confirmation_url = ? WHERE id = ? AND status = 'new'"),
    order: db.prepare('SELECT * FROM coin_orders WHERE id = ?'),
    orderByPayment: db.prepare('SELECT * FROM coin_orders WHERE payment_id = ?'),
    markPaid: db.prepare('UPDATE coin_orders SET status = \'paid\', paid_at = ? WHERE id = ? AND status IN (\'new\', \'pending\')'),
    markCanceled: db.prepare('UPDATE coin_orders SET status = \'canceled\' WHERE id = ? AND status IN (\'new\', \'pending\')'),
  };

  // Движение монеток одной транзакцией: баланс и журнал всегда сходятся.
  // during — ещё одна запись в той же транзакции (выдать купленное); если она бросит ошибку, монетки не спишутся.
  function move(userId, delta, kind, title, { gameId = null, ref = null, actorId = null, during = null } = {}) {
    db.exec('BEGIN');
    try {
      if (delta < 0) {
        const { changes } = q.take.run(-delta, userId, -delta);
        if (!changes) throw new HttpError(409, 'Не хватает монет');
      } else q.add.run(delta, userId);
      q.ledger.run(userId, delta, kind, title, gameId, ref, actorId, now());
      during?.();
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return q.coinsOf.get(userId).coins;
  }

  const balance = (userId) => q.coinsOf.get(userId).coins;
  const dailyAvailable = (userId) => daily.available(userId);

  function welcome(userId) {
    if (WELCOME_COINS > 0) move(userId, WELCOME_COINS, 'welcome', 'Подарок за регистрацию');
  }

  // Бонус за вход: раз в календарный день (по Москве), сумма растёт с серией дней подряд — server/rewards.js.
  // Повторный запрос в тот же день ничего не даёт. Ответ: claimed, coins, streak и только что полученные achievements.
  function claimDaily(req, res) {
    const user = requireUser(req);
    send(res, 200, { ...daily.claim(user.id), coins: balance(user.id) });
  }

  function myCoins(req, res) {
    const user = requireUser(req);
    send(res, 200, {
      coins: balance(user.id),
      daily: daily.info(user.id),
      history: q.history.all(user.id, 50),
      shop: { enabled: false, test: yookassa.test, packs: [] },
      noAdsPass: { enabled: yookassa.enabled, test: yookassa.test, ...NO_ADS_PASS },
    });
  }

  // Трата из игры. Игра в песочнице и сама сюда не ходит: запрос шлёт страница игры после того,
  // как игрок подтвердил покупку в окне площадки.
  function spend(userId, game, amount, title) {
    return move(userId, -amount, 'spend', `${title} — ${game.title}`, { gameId: game.id });
  }

  // ---------- покупка через ЮKassa ----------
  const auth = () => `Basic ${Buffer.from(`${yookassa.shopId}:${yookassa.secretKey}`).toString('base64')}`;
  async function kassa(method, pathname, body, idempotenceKey) {
    const res = await fetchImpl(`${yookassa.apiUrl}${pathname}`, {
      method,
      headers: {
        Authorization: auth(), 'Content-Type': 'application/json',
        ...(method === 'POST' && { 'Idempotence-Key': idempotenceKey }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('ЮKassa:', res.status, data.description || data.code || '');
      throw new HttpError(502, 'Платёжный сервис не ответил. Попробуйте через минуту');
    }
    return data;
  }

  async function createOrder(req, res) {
    const user = requireUser(req);
    const { product, pack, item: itemId } = await readJson(req);
    if (pack !== undefined) throw new HttpError(410, 'Пополнение монеток закрыто');
    const item = product === 'shop_item' && shopOffer(itemId);
    if (product !== 'no_ads' && !item) throw new HttpError(400, 'Выберите доступный товар');
    if (!yookassa.enabled) throw new HttpError(503, 'Оплата пока недоступна');
    if (orderLimiter.blocked(String(user.id))) throw new HttpError(429, 'Слишком много заказов, попробуйте через час');
    orderLimiter.fail(String(user.id));

    const price = item ? item.rubles : NO_ADS_PASS.price;
    let order = item && q.openItemOrder.get(user.id, item.id);
    if (order?.status === 'pending') {
      const status = await refresh(order);
      if (status === 'pending') {
        return send(res, 200, { order: checkoutView(order), confirmation_url: order.confirmation_url });
      }
      order = q.openItemOrder.get(user.id, item.id);
    }
    if (item && q.ownerHasItem.get(user.id, item.id)) throw new HttpError(409, 'Предмет уже у вас');
    const time = now();
    if (item && q.watchingItem.get(user.id, item.id, time - SHOP_ATTEMPT_MS)) {
      throw new HttpError(409, 'Дождитесь завершения просмотра рекламы');
    }
    if (order?.status === 'new' && order.created_at <= time - SHOP_ATTEMPT_MS) {
      q.markCanceled.run(order.id);
      order = null;
    }
    const id = order?.id || randomBytes(8).toString('hex');
    if (!order) q.insertCheckout.run(id, user.id, price, time, product, item?.id ?? null);
    const value = `${order?.amount ?? price}.00`;
    const description = item ? `Оформление профиля Gamely — ${item.title}` : `Gamely без рекламы на ${NO_ADS_PASS.days} дней`;
    const tab = item ? 'shop' : 'coins';
    const payment = await kassa('POST', '/payments', {
      amount: { value, currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: `${siteUrl}/account.html?order=${id}#${tab}` },
      description,
      metadata: { order_id: id, user_id: String(user.id) },
      ...(yookassa.receipt && {
        receipt: {
          customer: { email: user.email },
          items: [{
            description, quantity: '1.00', amount: { value, currency: 'RUB' },
            vat_code: yookassa.vatCode, payment_mode: 'full_payment', payment_subject: 'service',
          }],
        },
      }),
    }, `gamely-order-${id}`);
    const url = payment.confirmation?.confirmation_url;
    if (!payment.id || !url) throw new HttpError(502, 'Платёжный сервис не вернул ссылку на оплату');
    q.setPayment.run(payment.id, url, id);
    const updated = q.order.get(id);
    if (updated.status !== 'pending') throw new HttpError(409, 'Заказ уже закрыт');
    send(res, 201, { order: checkoutView(updated), confirmation_url: updated.confirmation_url });
  }

  function checkoutView({ id, product, item, coins, amount, status }) {
    return { id, product, item, coins, amount, status };
  }

  // Платёж проверяем запросом к ЮKassa, а не по тому, что прислали: уведомления не подписаны.
  function applyPayment(order, payment) {
    if (!payment || payment.id !== order.payment_id) return order.status;
    if (payment.status === 'canceled') {
      q.markCanceled.run(order.id);
      return 'canceled';
    }
    const amountOk = payment.amount?.currency === 'RUB' && Number(payment.amount?.value) === order.amount;
    if (payment.status !== 'succeeded' || !payment.paid || !amountOk || payment.metadata?.order_id !== order.id) {
      return order.status;
    }
    db.exec('BEGIN');
    try {
      // Зачисляем один раз: повторное уведомление и опрос со страницы не удваивают монетки.
      if (q.markPaid.run(now(), order.id).changes) {
        if (order.product === 'no_ads') {
          q.extendPass.run(now(), NO_ADS_PASS.days * 864e5, order.user_id);
        } else if (order.product === 'shop_item') {
          q.giveItem.run(order.user_id, order.item, now());
        } else {
          q.add.run(order.coins, order.user_id);
          q.ledger.run(order.user_id, order.coins, 'purchase', `Покупка: ${order.coins} монеток`, null, order.id, null, now());
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return 'paid';
  }

  async function refresh(order) {
    if (!['new', 'pending'].includes(order.status) || !order.payment_id || !yookassa.enabled) return order.status;
    if (order.product !== 'shop_item' && now() - order.created_at > ORDER_TTL_MS * 12) return order.status;
    return applyPayment(order, await kassa('GET', `/payments/${encodeURIComponent(order.payment_id)}`));
  }

  // Страница профиля после возврата с оплаты спрашивает статус заказа.
  async function orderStatus(req, res, id) {
    const user = requireUser(req);
    const order = q.order.get(id);
    if (!order || order.user_id !== user.id) throw new HttpError(404, 'Заказ не найден');
    const status = await refresh(order).catch(() => order.status);
    send(res, 200, {
      order: checkoutView({ ...order, status }),
      coins: balance(user.id),
      noAdsUntil: q.passExpiry.get(user.id).no_ads_until || 0,
    });
  }

  // Уведомление ЮKassa (HTTP-уведомления в личном кабинете: https://<сайт>/api/payments/yookassa).
  async function webhook(req, res) {
    const body = await readJson(req);
    const paymentId = body?.object?.id;
    const order = typeof paymentId === 'string' ? q.orderByPayment.get(paymentId) : null;
    if (order && yookassa.enabled) {
      await refresh(order);
    }
    send(res, 200, { ok: true });
  }

  // ---------- выдача и списание владельцем ----------
  async function grant(req, res, userId) {
    const owner = requireOwner(req);
    const target = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(userId);
    if (!target) throw new HttpError(404, 'Пользователь не найден');
    const { amount, reason } = await readJson(req);
    const why = String(reason ?? '').trim();
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > MAX_GRANT) {
      throw new HttpError(400, `Сумма: целое число от −${MAX_GRANT} до ${MAX_GRANT}, не ноль`);
    }
    if (why.length < 3 || why.length > 200) throw new HttpError(400, 'Напишите причину — её увидит игрок в истории');
    const coins = move(target.id, amount, 'grant', why, { actorId: owner.id });
    logAction(owner, amount > 0 ? 'coins.grant' : 'coins.take', target.id, `${target.name} (${target.email})`, `${amount > 0 ? '+' : ''}${amount}: ${why}`);
    send(res, 200, { coins });
  }

  // Обработчик для пути и метода или null, если путь не наш.
  function route(p, m) {
    let mm;
    if (p === '/api/me/coins' && m === 'GET') return myCoins;
    if (p === '/api/me/coins/daily' && m === 'POST') return claimDaily;
    if (p === '/api/coins/orders' && m === 'POST') return createOrder;
    if ((mm = p.match(/^\/api\/coins\/orders\/([0-9a-f]{16})$/)) && m === 'GET') return (req, res) => orderStatus(req, res, mm[1]);
    if (p === '/api/payments/yookassa' && m === 'POST') return webhook;
    if ((mm = p.match(/^\/api\/admin\/users\/(\d+)\/coins$/)) && m === 'POST') return (req, res) => grant(req, res, Number(mm[1]));
    return null;
  }

  return { route, welcome, spend, move, balance, dailyAvailable, history: (userId, n = 50) => q.history.all(userId, n) };
}
