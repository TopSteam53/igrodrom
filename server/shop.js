// Витрина: оформление профиля за оплату или просмотры рекламы. Рамка вокруг аватарки, цвет имени, значок перед
// именем, зверь из платного набора (public/avatars/17–32.svg, 25–32 — анимированные). Ещё можно показать рядом
// с именем одно своё достижение — это бесплатно. Всё только для вида: в играх ничего не даёт, на деньги не меняется,
// другим не передаётся.
//
// Купленное — в user_items, надетое — в users.frame, users.name_color, users.icon, users.badge; платный зверь
// надевается как обычная аватарка (users.avatar = 'p:<n>'). Списание пишется в coin_ledger с kind = 'shop'.
// anim: true — анимированный предмет (дорогие, с 27.10.2026). Редкость считается по цене (tierOf).
import { randomBytes } from 'node:crypto';
import { ACHIEVEMENTS } from './rewards.js';

// Рамки рисует public/app.js (avatarHTML: FRAME_ART и анимированные FRAME_FX), значки — ICON_ART там же,
// цвета и переливы имени — public/style.css (.nc-*).
export const FRAMES = [
  {"id": "starfall", "title": "Звездопад", "price": 650, "anim": true},
  {"id": "magma-crown", "title": "Корона магмы", "price": 1200, "anim": true},
  {"id": "surf", "title": "Прибой", "price": 650, "anim": true},
  { id: 'dashed', title: 'Пунктир', price: 40 },
  { id: 'double', title: 'Двойное кольцо', price: 60 },
  { id: 'buttons', title: 'Кнопки геймпада', price: 90 },
  { id: 'pixel', title: 'Пиксели', price: 120 },
  { id: 'stars', title: 'Звёзды', price: 150 },
  { id: 'laurel', title: 'Лавры', price: 200 },
  { id: 'gold', title: 'Золото', price: 300 },
  { id: 'hearts', title: 'Сердечки', price: 250, anim: true },
  { id: 'neon', title: 'Неон', price: 350, anim: true },
  { id: 'sakura', title: 'Сакура', price: 450, anim: true },
  { id: 'rainbow', title: 'Радуга', price: 550, anim: true },
  { id: 'electric', title: 'Молния', price: 650, anim: true },
  { id: 'flame', title: 'Пламя', price: 750, anim: true },
  { id: 'galaxy', title: 'Галактика', price: 1000, anim: true },
  { id: 'crown', title: 'Королевская', price: 1500, anim: true },
];
export const NAME_COLORS = [
  {"id": "moon-silk", "title": "Лунный шёлк", "price": 250, "anim": true},
  {"id": "sunset-heat", "title": "Жар заката", "price": 250, "anim": true},
  {"id": "lagoon", "title": "Лагуна", "price": 250, "anim": true},
  { id: 'blue', title: 'Синий', price: 50 },
  { id: 'green', title: 'Зелёный', price: 50 },
  { id: 'red', title: 'Красный', price: 50 },
  { id: 'purple', title: 'Фиолетовый', price: 70 },
  { id: 'pink', title: 'Малиновый', price: 70 },
  { id: 'gold', title: 'Золотой', price: 100 },
  { id: 'neon', title: 'Неон', price: 300, anim: true },
  { id: 'rainbow', title: 'Радуга', price: 500, anim: true },
  { id: 'fire', title: 'Огненный', price: 650, anim: true },
  { id: 'goldshine', title: 'Золотой блеск', price: 1000, anim: true },
];
export const ICONS = [
  {"id": "crescent-moon", "title": "Полумесяц", "price": 120, "anim": true},
  {"id": "ember", "title": "Уголёк", "price": 120, "anim": true},
  {"id": "sea-drop", "title": "Капля", "price": 120, "anim": true},
  { id: 'heart', title: 'Сердце', price: 120 },
  { id: 'star', title: 'Звезда', price: 150 },
  { id: 'gamepad', title: 'Геймпад', price: 200 },
  { id: 'fire', title: 'Огонёк', price: 300 },
  { id: 'bolt', title: 'Молния', price: 350 },
  { id: 'rocket', title: 'Ракета', price: 500 },
  { id: 'diamond', title: 'Алмаз', price: 800 },
  { id: 'crown', title: 'Корона', price: 1200 },
].map((i) => ({ ...i, anim: true }));
export const PREMIUM_AVATARS = [
  {"n": 34, "title": "Лунный кот", "price": 1200, "anim": true},
  {"n": 35, "title": "Искрик", "price": 650, "anim": true},
  {"n": 36, "title": "Медуза Луми", "price": 650, "anim": true},
  ...[
    { n: 17, title: 'Дракон' }, { n: 18, title: 'Ёжик' }, { n: 19, title: 'Кит' }, { n: 20, title: 'Осьминог' },
    { n: 21, title: 'Хомяк' }, { n: 22, title: 'Попугай' }, { n: 23, title: 'Олень' }, { n: 24, title: 'Акула' },
  ].map((a) => ({ ...a, price: 80 })),
  { n: 25, title: 'Феникс', price: 1200 }, { n: 26, title: 'Единорог', price: 600 },
  { n: 27, title: 'Робот', price: 400 }, { n: 28, title: 'Привидение', price: 350 },
  { n: 29, title: 'Кот-космонавт', price: 800 }, { n: 30, title: 'Кицунэ', price: 900 },
  { n: 31, title: 'Пингвин-диджей', price: 500 }, { n: 32, title: 'Золотой дракон', price: 1500 },
].map((a) => (a.n >= 25 ? { ...a, anim: true } : a));

// Редкость — по цене: так её не нужно помнить при добавлении предмета.
export const TIERS = ['common', 'rare', 'epic', 'legendary'];
export const tierOf = (price) => (price >= 900 ? 'legendary' : price >= 450 ? 'epic' : price >= 200 ? 'rare' : 'common');
const OFFERS = {
  common: { rubles: 49, viewsNeeded: 2 },
  rare: { rubles: 99, viewsNeeded: 4 },
  epic: { rubles: 149, viewsNeeded: 6 },
  legendary: { rubles: 199, viewsNeeded: 10 },
};
export const SHOP_ATTEMPT_MS = 3 * 60_000;
const VIEW_MIN_MS = 3000;

// Каталог: id вида «слот:что». Цена — в монетках.
const entry = (slot, key, x, extra = {}) => ({ id: `${slot}:${key}`, slot, key, title: x.title, price: x.price,
  tier: tierOf(x.price), anim: !!x.anim, ...extra });
// За друзей (rewards.js выдаёт, когда засчитан friends-й друг): не продаются, tier 'exclusive', цены нет.
export const INVITE_ITEMS = [
  { id: 'frame:soul', slot: 'frame', key: 'soul', title: 'Душа компании', friends: 3 },
  { id: 'icon:leader', slot: 'icon', key: 'leader', title: 'Вожак', friends: 5 },
  { id: 'avatar:33', slot: 'avatar', key: '33', title: 'Король вечеринки', friends: 10, image: '/avatars/33.svg' },
];
export const ITEMS = [
  ...FRAMES.map((f) => entry('frame', f.id, f)),
  ...NAME_COLORS.map((c) => entry('color', c.id, c)),
  ...ICONS.map((i) => entry('icon', i.id, i)),
  ...PREMIUM_AVATARS.map((a) => entry('avatar', String(a.n), a, { image: `/avatars/${a.n}.svg` })),
  ...INVITE_ITEMS.map((it) => ({ ...it, price: 0, tier: 'exclusive', anim: true, invite: it.friends })),
];
const ITEM = new Map(ITEMS.map((i) => [i.id, i]));
export function shopOffer(id) {
  const item = ITEM.get(id);
  return item && item !== aurora && !item.invite ? { ...item, ...OFFERS[item.tier] } : null;
}
const SLOT_NOUN = { frame: 'рамка', color: 'цвет имени', icon: 'значок', avatar: 'аватарка' };
const aurora = {id:'frame:aurora',slot:'frame',key:'aurora',title:'Северное сияние',tier:'exclusive',anim:true,price:0};
ITEM.set(aurora.id,aurora);
const FRAME_IDS = new Set(ITEMS.filter((i) => i.slot === 'frame').map((i) => i.key));
const COLOR_IDS = new Set(NAME_COLORS.map((c) => c.id));
const ICON_IDS = new Set(ITEMS.filter((i) => i.slot === 'icon').map((i) => i.key));
FRAME_IDS.add('aurora');
const SLOTS = ['frame', 'color', 'icon', 'avatar', 'badge'];

// Колонки users, которые нужны для внешнего вида игрока, — для запросов с JOIN users u.
export const LOOK_COLS = 'u.frame, u.name_color, u.icon, u.badge';

// Внешний вид для чужих глаз: только то, что есть в каталоге (снятый с витрины предмет просто не показывается).
let achTitle;
export function lookOf(row) {
  achTitle ??= new Map(ACHIEVEMENTS.map((a) => [a.key, a.title]));
  return {
    frame: FRAME_IDS.has(row?.frame) ? row.frame : null,
    nameColor: COLOR_IDS.has(row?.name_color) ? row.name_color : null,
    icon: ICON_IDS.has(row?.icon) ? row.icon : null,
    badge: achTitle.get(row?.badge) || null,
  };
}

export function migrateShop(db) {
  db.exec(`
    -- Купленное в витрине: один предмет — один раз.
    CREATE TABLE IF NOT EXISTS user_items (
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item      TEXT NOT NULL,
      bought_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, item)
    );
    CREATE TABLE IF NOT EXISTS shop_ad_views (
      id          TEXT PRIMARY KEY,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item        TEXT NOT NULL,
      started_at  INTEGER NOT NULL,
      finished_at INTEGER,
      rewarded    INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS shop_ad_views_user ON shop_ad_views(user_id, started_at);
    CREATE INDEX IF NOT EXISTS shop_ad_views_progress ON shop_ad_views(user_id, item) WHERE rewarded = 1;
  `);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const add = (name, ddl) => { if (!cols.includes(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} ${ddl}`); };
  add('frame', 'TEXT');      // надетая рамка (id из FRAMES)
  add('name_color', 'TEXT'); // цвет имени (id из NAME_COLORS)
  add('icon', 'TEXT');       // значок перед именем (id из ICONS)
  add('badge', 'TEXT');      // достижение рядом с именем (key из ACHIEVEMENTS)
}

export function createShop({ db, now, send, readJson, HttpError, requireUser, economy, avatars, createLimiter, ads, yookassa }) {
  const rewardedAvailable = !!(ads.yandex?.rewardedDesktop || ads.yandex?.rewardedTouch);
  const viewLimiter = createLimiter({ max: 30, windowMs: 15 * 60_000 });
  const q = {
    user: db.prepare('SELECT id, coins, avatar, frame, name_color, icon, badge FROM users WHERE id = ?'),
    owned: db.prepare('SELECT item, bought_at FROM user_items WHERE user_id = ?'),
    has: db.prepare('SELECT 1 FROM user_items WHERE user_id = ? AND item = ?'),
    insert: db.prepare('INSERT OR IGNORE INTO user_items (user_id, item, bought_at) VALUES (?, ?, ?)'),
    earned: db.prepare('SELECT key FROM player_achievements WHERE user_id = ? ORDER BY at'),
    setFrame: db.prepare('UPDATE users SET frame = ? WHERE id = ?'),
    setColor: db.prepare('UPDATE users SET name_color = ? WHERE id = ?'),
    setIcon: db.prepare('UPDATE users SET icon = ? WHERE id = ?'),
    setBadge: db.prepare('UPDATE users SET badge = ? WHERE id = ?'),
    friends: db.prepare("SELECT COUNT(*) AS n FROM invites WHERE inviter_id = ? AND status = 'rewarded'"),
    pendingPayment: db.prepare(`SELECT 1 FROM coin_orders WHERE user_id = ? AND item = ? AND product = 'shop_item'
      AND (status = 'pending' OR (status = 'new' AND created_at > ?))`),
    activeView: db.prepare('SELECT 1 FROM shop_ad_views WHERE user_id = ? AND finished_at IS NULL AND started_at > ?'),
    insertView: db.prepare('INSERT INTO shop_ad_views (id, user_id, item, started_at) VALUES (?, ?, ?, ?)'),
    viewTicket: db.prepare('SELECT * FROM shop_ad_views WHERE id = ? AND user_id = ?'),
    finishView: db.prepare('UPDATE shop_ad_views SET finished_at = ?, rewarded = ? WHERE id = ? AND finished_at IS NULL'),
    progress: db.prepare('SELECT item, COUNT(*) AS views FROM shop_ad_views WHERE user_id = ? AND rewarded = 1 GROUP BY item'),
    itemViews: db.prepare('SELECT COUNT(*) AS n FROM shop_ad_views WHERE user_id = ? AND item = ? AND rewarded = 1'),
  };

  function equippedOf(u) {
    const ava = /^p:(\d{1,2})$/.exec(u.avatar || '');
    return {
      frame: FRAME_IDS.has(u.frame) ? `frame:${u.frame}` : null,
      color: COLOR_IDS.has(u.name_color) ? `color:${u.name_color}` : null,
      icon: ICON_IDS.has(u.icon) ? `icon:${u.icon}` : null,
      avatar: ava && ITEM.has(`avatar:${ava[1]}`) ? `avatar:${ava[1]}` : null,
      badge: u.badge || null,
    };
  }

  function view(userId) {
    const u = q.user.get(userId);
    const owned = new Set(q.owned.all(userId).map((r) => r.item));
    const equipped = equippedOf(u);
    const earned = new Set(q.earned.all(userId).map((r) => r.key));
    const progress = new Map(q.progress.all(userId).map(({ item, views }) => [item, views]));
    return {
      coins: u.coins,
      payments: !!yookassa.enabled,
      rewarded: rewardedAvailable,
      items: (owned.has(aurora.id) ? [aurora,...ITEMS] : ITEMS).map((i) => ({
        ...i, ...OFFERS[i.tier], owned: owned.has(i.id), equipped: equipped[i.slot] === i.id, views: progress.get(i.id) || 0,
      })),
      equipped,
      // Достижения, которые можно показать рядом с именем: только полученные.
      badges: ACHIEVEMENTS.filter((a) => earned.has(a.key)).map((a) => ({ key: a.key, title: a.title })),
      look: lookOf(u),
      friends: q.friends.get(userId).n, // засчитанные друзья — для предметов «за друзей»
    };
  }

  function catalogue(req, res) {
    send(res, 200, view(requireUser(req).id));
  }

  // Покупка: проверка, списание, запись в журнал и в user_items — одной транзакцией (economy.move).
  // Повтор того же запроса не спишет второй раз: предмет уже куплен — 409.
  async function buy(req, res) {
    const user = requireUser(req);
    const { item: id } = await readJson(req);
    const item = typeof id === 'string' ? ITEM.get(id) : null;
    if (!item) throw new HttpError(400, 'Нет такого предмета');
    if (q.has.get(user.id, item.id)) throw new HttpError(409, 'Уже куплено');
    if (item === aurora) throw new HttpError(403,'Награда за три игрушки');
    if (item.invite) throw new HttpError(403, `Не продаётся: откроется, когда по вашей ссылке придут ${item.invite} друзей`);
    if (q.pendingPayment.get(user.id, item.id, now() - SHOP_ATTEMPT_MS)) throw new HttpError(409, 'Предмет уже ожидает оплаты');
    if (economy.balance(user.id) < item.price) throw new HttpError(402, 'Не хватает монеток');
    economy.move(user.id, -item.price, 'shop', `Витрина: ${SLOT_NOUN[item.slot]} «${item.title}»`, {
      ref: item.id,
      during: () => {
        if (!q.insert.run(user.id, item.id, now()).changes) throw new HttpError(409, 'Уже куплено');
      },
    });
    send(res, 200, view(user.id));
  }

  async function beginView(req, res) {
    const { id: userId } = requireUser(req);
    if (!rewardedAvailable) throw new HttpError(503, 'Реклама пока недоступна');
    const { item: itemId } = await readJson(req);
    const item = shopOffer(itemId);
    if (!item) throw new HttpError(400, 'Предмет недоступен за рекламу');
    if (q.has.get(userId, item.id)) throw new HttpError(409, 'Предмет уже у вас');
    const time = now();
    if (q.pendingPayment.get(userId, item.id, time - SHOP_ATTEMPT_MS)) throw new HttpError(409, 'По предмету уже открыт платёж в ЮKassa');
    if (q.activeView.get(userId, time - SHOP_ATTEMPT_MS)) throw new HttpError(409, 'Дождитесь окончания предыдущего просмотра');
    if (viewLimiter.blocked(String(userId))) throw new HttpError(429, 'Слишком много попыток. Попробуйте позже');
    viewLimiter.fail(String(userId));
    const ticket = randomBytes(16).toString('hex');
    q.insertView.run(ticket, userId, item.id, time);
    send(res, 201, { ticket });
  }

  async function finishView(req, res) {
    const { id: userId } = requireUser(req);
    const { ticket, rewarded } = await readJson(req);
    const attempt = typeof ticket === 'string' && q.viewTicket.get(ticket, userId);
    if (!attempt) throw new HttpError(404, 'Просмотр не найден');
    if (typeof rewarded !== 'boolean') throw new HttpError(400, 'Неизвестный результат просмотра');
    if (attempt.finished_at !== null) return send(res, 200, view(userId));
    const time = now();
    if (time - attempt.started_at >= SHOP_ATTEMPT_MS) throw new HttpError(410, 'Попробуйте посмотреть рекламу ещё раз');
    if (rewarded && time - attempt.started_at < VIEW_MIN_MS) throw new HttpError(409, 'Просмотр ещё не завершён');
    const item = shopOffer(attempt.item);
    // Уведомление Rewarded приходит из браузера. Привязка попытки к игроку и
    // одноразовый билет позволяют безопасно повторить запрос при обрыве связи.
    db.exec('BEGIN IMMEDIATE');
    try {
      q.finishView.run(time, Number(rewarded), ticket);
      if (rewarded) {
        if (q.itemViews.get(userId, item.id).n >= item.viewsNeeded) q.insert.run(userId, item.id, time);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    send(res, 200, view(userId));
  }

  // Надеть или снять. item: id из каталога (для badge — key полученного достижения) или null.
  async function equip(req, res) {
    const user = requireUser(req);
    const { slot, item = null } = await readJson(req);
    if (!SLOTS.includes(slot)) throw new HttpError(400, `slot: ${SLOTS.join(', ')}`);
    if (slot === 'badge') {
      if (item !== null && !(typeof item === 'string' && ACHIEVEMENTS.some((a) => a.key === item))) {
        throw new HttpError(400, 'Нет такого достижения');
      }
      if (item !== null && !q.earned.all(user.id).some((r) => r.key === item)) {
        throw new HttpError(403, 'Это достижение ещё не получено');
      }
      q.setBadge.run(item, user.id);
      return send(res, 200, view(user.id));
    }
    if (item === null) {
      if (slot === 'avatar') throw new HttpError(400, 'Аватарку меняют в профиле: нажмите на неё');
      ({ frame: q.setFrame, color: q.setColor, icon: q.setIcon })[slot].run(null, user.id);
      return send(res, 200, view(user.id));
    }
    const it = typeof item === 'string' ? ITEM.get(item) : null;
    if (!it || it.slot !== slot) throw new HttpError(400, 'Нет такого предмета для этого места');
    if (!q.has.get(user.id, it.id)) throw new HttpError(403, 'Сначала купите это в витрине');
    if (slot === 'frame') q.setFrame.run(it.key, user.id);
    else if (slot === 'color') q.setColor.run(it.key, user.id);
    else if (slot === 'icon') q.setIcon.run(it.key, user.id);
    else avatars.setPreset(user.id, Number(it.key));
    send(res, 200, view(user.id));
  }

  function route(p, m) {
    if (p === '/api/shop' && m === 'GET') return catalogue;
    if (p === '/api/shop/buy' && m === 'POST') return buy;
    if (p === '/api/shop/views' && m === 'POST') return beginView;
    if (p === '/api/shop/views/complete' && m === 'POST') return finishView;
    if (p === '/api/shop/equip' && m === 'POST') return equip;
    return null;
  }

  return { route, look: lookOf };
}
