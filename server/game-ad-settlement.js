import { createRsyaReport } from './rsya-report.js';
import { createGamePayoutDetails } from './game-payout-details.js';

const AUTHOR_PERCENT = 70;
const PATH = '/api/admin/game-ad-settlement';
const MY_PATH = '/api/my/game-ad-settlement';

export function createGameAdSettlement({
  db, ads, token, revenueField, timezone, fetchImpl, studioEmail, payoutEncryptionKey,
  now, dayOf, send, readJson, HttpError, requireOwner, requireDeveloper, logAction,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_ad_settlements (
      month TEXT PRIMARY KEY,
      revision INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      closed_at INTEGER,
      snapshot TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_ad_payouts (
      month TEXT NOT NULL REFERENCES game_ad_settlements(month),
      author_id INTEGER NOT NULL,
      paid_on TEXT NOT NULL,
      amount INTEGER NOT NULL,
      PRIMARY KEY (month, author_id)
    );
  `);
  const q = {
    games: db.prepare(`SELECT s.stat_id, g.id, g.title, g.status, g.author_id, g.site_game, g.external_author, u.email,
      COALESCE(NULLIF(d.studio, ''), u.name) AS author FROM game_ad_slices s
      JOIN games g ON g.id = s.game_id JOIN users u ON u.id = g.author_id
      LEFT JOIN developer_applications d ON d.user_id = g.author_id`),
    developers: db.prepare(`SELECT u.id, COALESCE(NULLIF(d.studio, ''),u.name) AS name
      FROM users u LEFT JOIN developer_applications d ON d.user_id = u.id
      WHERE u.email <> ? AND (d.status = 'approved' OR EXISTS (SELECT 1 FROM games g WHERE g.author_id = u.id))`),
    get: db.prepare('SELECT * FROM game_ad_settlements WHERE month = ?'),
    latestReport: db.prepare('SELECT month FROM game_ad_settlements ORDER BY month DESC LIMIT 1'),
    import: db.prepare(`INSERT INTO game_ad_settlements (month, revision, updated_at, snapshot) VALUES (?, 1, ?, ?)
      ON CONFLICT(month) DO UPDATE SET revision = revision + 1, updated_at = excluded.updated_at, snapshot = excluded.snapshot
      WHERE closed_at IS NULL`),
    close: db.prepare('UPDATE game_ad_settlements SET closed_at = ? WHERE month = ? AND revision = ? AND closed_at IS NULL'),
    payments: db.prepare('SELECT author_id, paid_on, amount FROM game_ad_payouts WHERE month = ?'),
    payment: db.prepare('SELECT paid_on, amount FROM game_ad_payouts WHERE month = ? AND author_id = ?'),
    pay: db.prepare('INSERT OR IGNORE INTO game_ad_payouts (month, author_id, paid_on, amount) VALUES (?, ?, ?, ?)'),
  };
  const rsya = createRsyaReport({ ads, token, revenueField, timezone, fetchImpl });
  const payoutDetails = createGamePayoutDetails({ db, encryptionKey: payoutEncryptionKey, now, HttpError });
  const importing = new Set();

  function getMonth(url, preferredMonth) {
    const today = dayOf(now());
    const month = url.searchParams.get('month') ?? preferredMonth ?? today.slice(0, 7);
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month > today.slice(0, 7)) {
      throw new HttpError(400, 'Укажите текущий или прошедший месяц.');
    }
    return { month, today };
  }

  function developerBreakdown(snapshot, payments) {
    const developers = new Map(q.developers.all(studioEmail).map((author) => [
      author.id, { ...author, due: 0, games: new Map() },
    ]));
    for (const author of snapshot?.authors || []) {
      const developer = developers.get(author.id) || { id: author.id, name: author.name, games: new Map() };
      developer.due = author.due;
      developers.set(author.id, developer);
    }
    for (const game of q.games.all()) {
      developers.get(game.author_id)?.games.set(game.stat_id, {
        statId: game.stat_id, title: game.title, status: game.status, siteGame: !!game.site_game,
        shows: null, revenue: null, due: null,
      });
    }
    for (const game of snapshot?.games || []) {
      // В старых отчётах хранится имя без ID. Сумму автора сохраняем, игры по имени не привязываем.
      if (!game.authorId) continue;
      const developer = developers.get(game.authorId) || { id: game.authorId, name: game.author, due: 0, games: new Map() };
      developer.games.set(game.statId, {
        ...developer.games.get(game.statId),
        statId: game.statId, title: game.title, siteGame: !!game.siteGame,
        shows: game.shows, revenue: game.revenue, due: game.due,
      });
      developers.set(developer.id, developer);
    }
    return [...developers.values()].map(({ games, id, name, due }) => {
      const payment = payments.get(id);
      const rows = [...games.values()].sort((a, b) =>
        (b.revenue ?? -1) - (a.revenue ?? -1) || a.title.localeCompare(b.title, 'ru'));
      const attributed = rows.filter((game) => game.revenue !== null);
      const paid = payment?.amount ?? 0;
      return {
        id, name, due, paid, remaining: Math.max(0, due - paid), paidOn: payment?.paid_on ?? null,
        revenue: attributed.length ? attributed.reduce((sum, game) => sum + game.revenue, 0) : null,
        incomplete: attributed.reduce((sum, game) => sum + game.due, 0) < due,
        games: rows,
      };
    }).sort((a, b) => b.due - a.due || a.name.localeCompare(b.name, 'ru') || a.id - b.id);
  }

  function summary(month, today) {
    const row = q.get.get(month);
    const snapshot = row ? JSON.parse(row.snapshot) : null;
    const payments = new Map(q.payments.all(month).map((payment) => [payment.author_id, payment]));
    return {
      month, today, configured: rsya.configured, authorPercent: snapshot?.authorPercent ?? AUTHOR_PERCENT,
      revision: row?.revision ?? null, updatedAt: row?.updated_at ?? null, closedAt: row?.closed_at ?? null,
      canClose: !!row && !row.closed_at && month < today.slice(0, 7) && snapshot.complete,
      developers: developerBreakdown(snapshot, payments),
      report: snapshot && { ...snapshot, authors: snapshot.authors.map((author) => ({ ...author, paidOn: payments.get(author.id)?.paid_on ?? null })) },
    };
  }

  function get(req, res, url) {
    requireOwner(req);
    const { month, today } = getMonth(url);
    send(res, 200, summary(month, today));
  }

  function myStatement(req, res, url) {
    const { id } = requireDeveloper(req);
    const { month, today } = getMonth(url, q.latestReport.get()?.month);
    const row = q.get.get(month);
    if (!row) return send(res, 200, { month, today, statement: null });
    const snapshot = JSON.parse(row.snapshot);
    const due = snapshot.authors.find((author) => author.id === id)?.due ?? 0;
    const games = snapshot.games.filter((game) => game.authorId === id && !game.siteGame)
      .map(({ title, shows, revenue, due }) => ({ title, shows, revenue, due }));
    const payment = q.payment.get(month, id);
    send(res, 200, { month, today, statement: {
      preliminary: row.closed_at == null, through: snapshot.through, updatedAt: row.updated_at,
      closedAt: row.closed_at, authorPercent: snapshot.authorPercent ?? AUTHOR_PERCENT,
      due, games, paid: payment?.amount ?? 0, paidOn: payment?.paid_on ?? null,
      incomplete: games.reduce((sum, game) => sum + game.due, 0) < due,
    } });
  }

  function myPayoutDetails(req, res) {
    send(res, 200, payoutDetails.get(requireDeveloper(req).id));
  }

  async function saveMyPayoutDetails(req, res) {
    const { id } = requireDeveloper(req);
    send(res, 200, payoutDetails.save(id, await readJson(req)));
  }

  function removeMyPayoutDetails(req, res) {
    send(res, 200, payoutDetails.remove(requireDeveloper(req).id));
  }

  async function importReport(req, res, url) {
    requireOwner(req);
    const { month, today } = getMonth(url);
    if (!rsya.configured) throw new HttpError(503, 'Подключите токен статистики РСЯ и рекламные блоки игр.');
    if (q.get.get(month)?.closed_at) throw new HttpError(409, 'Месяц уже закрыт.');
    if (importing.has(month)) throw new HttpError(409, 'Отчёт за этот месяц уже загружается.');
    importing.add(month);
    let source;
    try {
      source = await rsya.load(month, today);
    } catch (error) {
      // Сообщения транспорта могут включать детали соединения. Токен остаётся только на сервере.
      const message = /^(?:РСЯ |В строке отчёта РСЯ |Сумма в отчёте РСЯ |Не удалось (?:определить показатели|загрузить отчёт))/.test(error.message)
        ? error.message : 'Не удалось получить ответ от РСЯ. Повторите позже.';
      throw new HttpError(502, message);
    } finally {
      importing.delete(month);
    }

    const games = new Map(q.games.all().map((game) => [game.stat_id, game]));
    const authors = new Map();
    const report = {
      authorPercent: AUTHOR_PERCENT, through: source.through, complete: month < today.slice(0, 7),
      total: 0, gamely: 0, unassigned: 0, due: 0, games: [], authors: [],
    };
    for (const row of source.rows) {
      const game = games.get(row.statId);
      report.total += row.revenue;
      const studioGame = game?.site_game || (game?.email === studioEmail && ['', 'Gamely'].includes(game.external_author || ''));
      if (!game || (!studioGame && game.email === studioEmail)) {
        report.unassigned += row.revenue;
        continue;
      }

      const due = studioGame ? 0 : Math.round(row.revenue * AUTHOR_PERCENT / 100);
      report.games.push({
        statId: row.statId, title: game.title, author: studioGame ? 'Gamely' : game.author,
        authorId: game.email !== studioEmail ? game.author_id : null, siteGame: !!studioGame,
        shows: row.shows, revenue: row.revenue, due,
      });
      report.due += due;
      report.gamely += row.revenue - due;
      if (!studioGame && due) {
        const author = authors.get(game.author_id) || { id: game.author_id, name: game.author, due: 0 };
        author.due += due;
        authors.set(author.id, author);
      }
    }
    report.games.sort((a, b) => b.revenue - a.revenue || a.statId - b.statId);
    report.authors = [...authors.values()].sort((a, b) => b.due - a.due || a.id - b.id);
    if (!q.import.run(month, now(), JSON.stringify(report)).changes) throw new HttpError(409, 'Месяц уже закрыт.');
    send(res, 200, summary(month, today));
  }

  async function close(req, res, url) {
    const owner = requireOwner(req);
    const { month, today } = getMonth(url);
    const { revision } = (await readJson(req)) || {};
    const current = summary(month, today);
    if (!current.canClose) throw new HttpError(409, 'Загрузите полный отчёт за прошедший месяц.');
    if (!Number.isInteger(revision) || !q.close.run(now(), month, revision).changes) {
      throw new HttpError(409, 'Отчёт изменился. Проверьте суммы ещё раз.');
    }
    logAction(owner, 'game_ads.close', month, `Расчёт за ${month}`, null);
    send(res, 200, summary(month, today));
  }

  async function paid(req, res, url) {
    const owner = requireOwner(req);
    const { month, today } = getMonth(url);
    const { authorId, paidOn } = (await readJson(req)) || {};
    const current = summary(month, today);
    const author = current.report?.authors.find((item) => item.id === authorId);
    if (!current.closedAt || !author) throw new HttpError(409, 'Сначала закройте расчёт за месяц.');
    const date = typeof paidOn === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(paidOn) ? new Date(paidOn) : null;
    if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== paidOn
      || paidOn <= month + '-31' || paidOn > today) throw new HttpError(400, 'Укажите дату выплаты после окончания расчётного месяца.');
    if (q.pay.run(month, authorId, paidOn, author.due).changes) {
      logAction(owner, 'game_ads.paid', `${month}/${authorId}`, author.name, `${author.due} коп., ${paidOn}`);
    }
    send(res, 200, summary(month, today));
  }

  return {
    route(path, method) {
      if (path === PATH && method === 'GET') return get;
      if (path === PATH + '/import' && method === 'POST') return importReport;
      if (path === PATH + '/close' && method === 'POST') return close;
      if (path === PATH + '/paid' && method === 'POST') return paid;
      if (path === MY_PATH && method === 'GET') return myStatement;
      if (path === MY_PATH + '/payout-details') {
        if (method === 'GET') return myPayoutDetails;
        if (method === 'PUT') return saveMyPayoutDetails;
        if (method === 'DELETE') return removeMyPayoutDetails;
      }
      const ownerDetails = method === 'GET' && path.match(/^\/api\/admin\/game-ad-settlement\/payout-details\/(\d{1,15})$/);
      if (ownerDetails) return (req, res) => {
        requireOwner(req);
        send(res, 200, payoutDetails.get(Number(ownerDetails[1])));
      };
      return null;
    },
  };
}
