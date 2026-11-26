import { BLOCK_PUZZLE_ID } from './game-boards.js';

const price = 40;
const packId = 'blockpuzzle-challenges';
const row = (r, c, n) => Array.from({ length: n }, (_, i) => r * 8 + c + i);
const levels = [
  {
    id: 'clear', title: 'Чистое поле', description: 'Убери начальные блоки за 4 хода.',
    maxMoves: 4, goal: 'empty', filled: [0, 1, 2].flatMap((r) => row(r, 0, 6)),
    walls: [], pieces: [1, 1, 1, 9, 3, 4],
  },
  {
    id: 'cross', title: 'Перекрёсток', description: 'Очисти две линии одним ходом. У тебя 4 хода.',
    maxMoves: 4, goal: 'double', filled: [...row(3, 0, 5), ...[0, 1, 2, 4, 5, 6, 7].map((r) => r * 8 + 7)],
    walls: [], pieces: [2, 3, 9, 3, 1, 0],
  },
  {
    id: 'barriers', title: 'Поле с препятствиями', description: 'Набери 120 очков за 12 ходов. Серые клетки заблокированы.',
    maxMoves: 12, goal: 'score', target: 120,
    filled: [4, 5, 6, 7].flatMap((r) => row(r, 0, 6)),
    walls: [0, 4, 10, 15, 17, 21], pieces: [1, 1, 1, 1, 9, 3, 2, 3, 9, 0, 1, 4],
  },
];

export function createGameChallenges({ db, economy, now, send, readJson, HttpError, requireUser, currentUser, approvedGame }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS blockpuzzle_challenge_access (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      bought_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS blockpuzzle_challenge_results (
      user_id INTEGER NOT NULL REFERENCES blockpuzzle_challenge_access(user_id) ON DELETE CASCADE,
      level TEXT NOT NULL,
      score INTEGER NOT NULL,
      moves INTEGER NOT NULL,
      PRIMARY KEY (user_id, level)
    );
  `);
  const access = db.prepare('SELECT 1 FROM blockpuzzle_challenge_access WHERE user_id = ?');
  const unlock = db.prepare('INSERT INTO blockpuzzle_challenge_access (user_id,bought_at) VALUES (?,?)');
  const results = db.prepare('SELECT level, score, moves FROM blockpuzzle_challenge_results WHERE user_id = ?');
  const result = db.prepare('SELECT score, moves FROM blockpuzzle_challenge_results WHERE user_id = ? AND level = ?');
  const put = db.prepare(`INSERT INTO blockpuzzle_challenge_results (user_id,level,score,moves) VALUES (?,?,?,?)
    ON CONFLICT (user_id,level) DO UPDATE SET score=excluded.score,moves=excluded.moves
    WHERE excluded.moves < moves OR (excluded.moves = moves AND excluded.score > score)`);
  const hasAccess = (user) => Boolean(user && access.get(user.id));
  const levelById = (id) => levels.find((level) => level.id === id);

  function view(user) {
    const owned = hasAccess(user);
    const progress = new Map((owned ? results.all(user.id) : []).map(({ level, score, moves }) => [level, { score, moves }]));
    return {
      price, owned, coins: user ? economy.balance(user.id) : null,
      levels: levels.map(({ id, title, description }) => ({ id, title, description, result: progress.get(id) ?? null })),
    };
  }

  function route(path, method) {
    const match = /^\/api\/games\/([0-9a-f]{16})\/challenges(?:\/([a-z-]+))?$/.exec(path);
    if (!match || match[1] !== BLOCK_PUZZLE_ID) return null;
    const [, gameId, id] = match;
    if (!id && method === 'GET') return (req, res) => {
      approvedGame(gameId);
      send(res, 200, view(currentUser(req)));
    };
    if (!id && method === 'POST') return (req, res) => {
      approvedGame(gameId);
      const user = requireUser(req);
      if (!hasAccess(user)) economy.move(user.id, -price, 'spend', 'Набор испытаний «Блок-пазла»', {
        gameId, ref: packId, during: () => unlock.run(user.id, now()),
      });
      send(res, 200, view(user));
    };
    if (id && method === 'PUT') return async (req, res) => {
      approvedGame(gameId);
      const level = levelById(id);
      if (!level) throw new HttpError(404, 'Испытание не найдено');
      const user = requireUser(req);
      if (!hasAccess(user)) throw new HttpError(403, 'Набор испытаний закрыт');
      const { score, moves } = (await readJson(req)) || {};
      if (!Number.isSafeInteger(score) || score < 1 || score > 100_000
        || !Number.isSafeInteger(moves) || moves < 1 || moves > level.maxMoves
        || (level.goal === 'score' && score < level.target)) throw new HttpError(400, 'Некорректный результат');
      put.run(user.id, id, score, moves);
      send(res, 200, { result: result.get(user.id, id) });
    };
    return null;
  }

  return { route, hasAccess, levelById, gameId: BLOCK_PUZZLE_ID };
}
