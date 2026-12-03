const SCHEDULE = {
  submissions: Date.parse('2026-12-01T00:00:00+03:00'),
  review: Date.parse('2026-12-26T00:00:00+03:00'),
  voting: Date.parse('2026-12-31T00:00:00+03:00'),
  results: Date.parse('2027-01-05T00:00:00+03:00'),
};
const PRIZES = [10000, 6000, 4000];
const MODES = ['none', 'assisted', 'mostly'];
const AREAS = ['code', 'art', 'audio', 'text', 'design'];
const REACTIONS = ['idea', 'gameplay', 'art', 'audio', 'atmosphere'];
const CRITERIA = { gameplay: 30, originality: 25, onboarding: 20, quality: 25 };

export function createGameJam({ db, now, send, readJson, HttpError, currentUser, isAdmin, requireUser, requireDeveloper, requireModerator, requireOwner, logAction }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS jam_entries (
      game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      team TEXT NOT NULL,
      ai_mode TEXT NOT NULL CHECK (ai_mode IN ('none', 'assisted', 'mostly')),
      ai_areas TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'admitted', 'rejected')),
      reason TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS jam_active_author ON jam_entries(author_id) WHERE status != 'rejected';
    CREATE TABLE IF NOT EXISTS jam_votes (
      voter_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      game_id TEXT NOT NULL REFERENCES jam_entries(game_id) ON DELETE CASCADE,
      exclusion TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS jam_votes_by_game ON jam_votes(game_id);
    CREATE TABLE IF NOT EXISTS jam_feedback (
      game_id TEXT NOT NULL REFERENCES jam_entries(game_id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reactions TEXT NOT NULL,
      text TEXT NOT NULL,
      PRIMARY KEY (game_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS jam_scores (
      game_id TEXT NOT NULL REFERENCES jam_entries(game_id) ON DELETE CASCADE,
      juror TEXT NOT NULL,
      juror_name TEXT NOT NULL,
      gameplay INTEGER NOT NULL CHECK (gameplay BETWEEN 0 AND 30),
      originality INTEGER NOT NULL CHECK (originality BETWEEN 0 AND 25),
      onboarding INTEGER NOT NULL CHECK (onboarding BETWEEN 0 AND 20),
      quality INTEGER NOT NULL CHECK (quality BETWEEN 0 AND 25),
      PRIMARY KEY (game_id, juror)
    );
    CREATE TABLE IF NOT EXISTS jam_results (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      published_at INTEGER NOT NULL,
      ranking TEXT NOT NULL
    );
  `);
  const details = `SELECT e.*, g.title, g.slug, g.genre, g.cover, g.age, g.status AS game_status, g.reject_reason AS game_reason,
    COALESCE((SELECT studio FROM developer_applications WHERE user_id = g.author_id AND status = 'approved'), u.name) AS author
    FROM jam_entries e JOIN games g ON g.id = e.game_id JOIN users u ON u.id = e.author_id`;
  const publishedGame = "g.status = 'approved' AND g.slug IS NOT NULL";
  const eligible = `e.status = 'admitted' AND ${publishedGame}`;
  const q = {
    mine: db.prepare(`${details} WHERE e.author_id = ? ORDER BY e.created_at DESC, e.game_id`),
    active: db.prepare("SELECT 1 FROM jam_entries WHERE author_id = ? AND status != 'rejected'"),
    insert: db.prepare('INSERT INTO jam_entries (game_id, author_id, team, ai_mode, ai_areas, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    entries: db.prepare(`${details} ORDER BY e.created_at DESC, e.game_id`),
    entry: db.prepare(`${details} WHERE e.game_id = ?`),
    list: db.prepare(`${details} WHERE ${eligible} ORDER BY e.created_at, e.game_id`),
    eligible: db.prepare(`${details} WHERE e.game_id = ? AND ${eligible}`),
    showcase: db.prepare(`${details} WHERE e.status IN ('pending', 'admitted') AND ${publishedGame}
      ORDER BY e.created_at DESC, e.game_id`),
    decide: db.prepare('UPDATE jam_entries SET status = ?, reason = ? WHERE game_id = ?'),
    myVote: db.prepare('SELECT game_id FROM jam_votes WHERE voter_id = ?'),
    countVotes: db.prepare(`SELECT COUNT(*) AS n FROM jam_votes v JOIN users u ON u.id = v.voter_id
      WHERE v.game_id = ? AND v.exclusion = '' AND u.blocked_at IS NULL`),
    vote: db.prepare('INSERT INTO jam_votes (voter_id, game_id) VALUES (?, ?) ON CONFLICT(voter_id) DO UPDATE SET game_id = excluded.game_id'),
    unvote: db.prepare('DELETE FROM jam_votes WHERE voter_id = ? AND game_id = ?'),
    votesForReview: db.prepare(`SELECT v.voter_id AS voter, u.name, g.title, v.exclusion, u.blocked_at IS NOT NULL AS blocked
      FROM jam_votes v JOIN users u ON u.id = v.voter_id JOIN games g ON g.id = v.game_id ORDER BY g.title, v.voter_id`),
    setExclusion: db.prepare('UPDATE jam_votes SET exclusion = ? WHERE voter_id = ?'),
    feedback: db.prepare('SELECT reactions, text FROM jam_feedback WHERE game_id = ? AND user_id = ?'),
    feedbackFor: db.prepare('SELECT reactions, text FROM jam_feedback WHERE game_id = ? ORDER BY user_id'),
    saveFeedback: db.prepare(`INSERT INTO jam_feedback VALUES (?, ?, ?, ?) ON CONFLICT(game_id, user_id)
      DO UPDATE SET reactions = excluded.reactions, text = excluded.text`),
    deleteFeedback: db.prepare('DELETE FROM jam_feedback WHERE game_id = ? AND user_id = ?'),
    scores: db.prepare(`SELECT juror_name AS juror, gameplay, originality, onboarding, quality
      FROM jam_scores WHERE game_id = ? ORDER BY juror`),
    saveScore: db.prepare(`INSERT INTO jam_scores VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(game_id, juror)
      DO UPDATE SET juror_name = excluded.juror_name, gameplay = excluded.gameplay, originality = excluded.originality,
        onboarding = excluded.onboarding, quality = excluded.quality`),
    result: db.prepare('SELECT published_at, ranking FROM jam_results WHERE id = 1'),
    publish: db.prepare('INSERT INTO jam_results VALUES (1, ?, ?)'),
  };
  const phase = () => {
    const t = now();
    if (t < SCHEDULE.submissions) return 'upcoming';
    if (t < SCHEDULE.review) return 'submissions';
    if (t < SCHEDULE.voting) return 'review';
    if (t < SCHEDULE.results) return 'voting';
    return q.result.get() ? 'results' : 'awaiting';
  };
  const checkSubmission = (author) => {
    if (phase() !== 'submissions') throw new HttpError(409, 'Приём игр на геймджем закрыт');
    if (q.active.get(author)) throw new HttpError(409, 'У вас уже есть активная заявка на геймджем');
  };
  function choiceList(value, choices) {
    if (!Array.isArray(value) || value.length > choices.length || value.some((item) => !choices.includes(item))) {
      throw new HttpError(400, 'Обнаружен неизвестный вариант');
    }
    return choices.filter((item) => value.includes(item));
  }
  function application(params, user) {
    checkSubmission(user.id);
    const aiMode = params.get('ai');
    const areas = choiceList(params.getAll('ai_area'), AREAS);
    const format = params.get('entry_type');
    const team = (params.get('team') || '').trim();
    if (!['solo', 'team'].includes(format) || (format === 'team' && (!team || team.length > 80))) {
      throw new HttpError(400, 'Выберите формат участия и укажите название команды');
    }
    if (!MODES.includes(aiMode) || (aiMode === 'none' ? areas.length : !areas.length)) {
      throw new HttpError(400, 'Укажите, использовали ли вы ИИ и в каких частях игры');
    }
    if (params.get('eligible') !== '1') throw new HttpError(400, 'Подтвердите, что игры ещё нет на PlayGamely и у вас есть права на материалы');
    return { author: user.id, team: format === 'team' ? team : '', aiMode, areas };
  }
  function add(game, data) {
    checkSubmission(data.author);
    q.insert.run(game, data.author, data.team, data.aiMode, JSON.stringify(data.areas), now());
  }
  const gameView = (e) => ({
    id: e.game_id, title: e.title, slug: e.slug, genre: e.genre, cover: e.cover, age: e.age, author: e.team || e.author,
    ai: { mode: e.ai_mode, areas: JSON.parse(e.ai_areas) },
  });
  const entryView = (e) => ({
    ...gameView(e), status: e.game_status === 'rejected' ? 'rejected' : e.status,
    reason: e.game_status === 'rejected' ? e.game_reason : e.reason, submittedAt: e.created_at,
  });
  const config = () => ({ phase: phase(), schedule: SCHEDULE, prizes: PRIZES, criteria: CRITERIA });
  const feedbackView = (f) => ({ reactions: JSON.parse(f.reactions), text: f.text });
  async function payload(req) {
    const data = await readJson(req);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Ожидается объект JSON');
    return data;
  }

  function publicPage(req, res) {
    const info = config();
    const games = now() >= SCHEDULE.voting ? q.list.all().map(gameView) : [];
    const published = info.phase === 'results' ? q.result.get() : null;
    const showcase = q.showcase.all().map((entry) => ({ ...gameView(entry), status: entry.status }));
    send(res, 200, { ...info, games, showcase, results: published ? JSON.parse(published.ranking) : null });
  }

  function publicEntry(req, res, id) {
    const entry = now() >= SCHEDULE.voting ? q.eligible.get(id) : null;
    if (!entry) throw new HttpError(404, 'Конкурсная игра не найдена');
    const user = currentUser(req);
    const feedback = user && q.feedback.get(id, user.id);
    send(res, 200, {
      phase: phase(), game: gameView(entry), signedIn: !!user,
      voteGame: user ? q.myVote.get(user.id)?.game_id || null : null,
      feedback: feedback ? feedbackView(feedback) : null,
    });
  }

  async function playerAction(req, res, id, action) {
    const user = requireUser(req);
    const body = await payload(req);
    if (phase() !== 'voting') throw new HttpError(409, 'Голосование закрыто');
    if (!q.eligible.get(id)) throw new HttpError(404, 'Конкурсная игра не найдена');
    if (action === 'vote') {
      if (typeof body.vote !== 'boolean') throw new HttpError(400, 'Укажите, хотите ли проголосовать');
      if (body.vote) q.vote.run(user.id, id);
      else q.unvote.run(user.id, id);
      return send(res, 200, { voteGame: q.myVote.get(user.id)?.game_id || null });
    }
    const reactions = choiceList(body.reactions, REACTIONS);
    if (typeof body.text !== 'string' || body.text.length > 400) throw new HttpError(400, 'Комментарий должен быть не длиннее 400 символов');
    const text = body.text.trim();
    if (!text && !reactions.length) q.deleteFeedback.run(id, user.id);
    else q.saveFeedback.run(id, user.id, JSON.stringify(reactions), text);
    send(res, 200, { ok: true });
  }

  const round = (score) => Math.round(score * 100) / 100;
  function ranking() {
    const rows = q.list.all().map((entry) => {
      const scores = q.scores.all(entry.game_id);
      const gameplay = scores.length ? scores.reduce((sum, score) => sum + score.gameplay, 0) / scores.length : 0;
      const total = scores.reduce((sum, score) => sum + Object.keys(CRITERIA).reduce((subtotal, key) => subtotal + score[key], 0), 0);
      return { ...gameView(entry), jury: scores.length ? total / scores.length : null, gameplay, votes: q.countVotes.get(entry.game_id).n };
    });
    const maxVotes = rows.reduce((max, row) => Math.max(max, row.votes), 0);
    const compare = (a, b) => b.total - a.total || b.jury - a.jury || b.gameplay - a.gameplay;
    const ranked = rows.filter((row) => row.jury !== null).map((row) => {
      const players = maxVotes ? 100 * row.votes / maxVotes : 0;
      const total = maxVotes ? row.jury * 0.7 + players * 0.3 : row.jury;
      return { ...row, jury: round(row.jury), gameplay: round(row.gameplay), players: round(players), total: round(total) };
    }).sort(compare);
    const ties = ranked.reduce((groups, row) => {
      const group = groups.at(-1);
      if (group && compare(row, group[0]) === 0) group.push(row);
      else groups.push([row]);
      return groups;
    }, []).filter((group) => group.length > 1);
    return { ranked, ties, unscored: rows.filter((row) => row.jury === null).map((row) => row.title) };
  }

  function adminPage(req, res) {
    const user = requireModerator(req);
    const info = config();
    const owner = isAdmin(user);
    const entries = q.entries.all().map((e) => ({
      ...entryView(e), jamStatus: e.status, gameStatus: e.game_status,
      scores: owner ? q.scores.all(e.game_id) : [],
      feedback: q.feedbackFor.all(e.game_id).map(feedbackView),
    }));
    const draft = owner && info.phase === 'awaiting' ? { ...ranking(), votes: q.votesForReview.all() } : null;
    send(res, 200, { ...info, entries, draft, owner });
  }

  async function moderate(req, res, id) {
    const user = requireModerator(req);
    const body = await payload(req);
    if (phase() !== 'review') throw new HttpError(409, 'Проверка конкурсных заявок проходит с 26 по 30 декабря');
    const entry = q.entry.get(id);
    if (!entry) throw new HttpError(404, 'Заявка не найдена');
    if (entry.author_id === user.id) throw new HttpError(403, 'Свою заявку проверяет другой модератор');
    if (entry.status === 'rejected') throw new HttpError(409, 'Заявка уже отклонена');
    if (body.status === 'admitted' && entry.game_status !== 'approved') throw new HttpError(409, 'Сначала одобрите сборку в разделе «Игры»');
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (body.status !== 'admitted' && (body.status !== 'rejected' || reason.length < 3 || reason.length > 300)) {
      throw new HttpError(400, 'Для отклонения нужна причина от 3 до 300 символов');
    }
    q.decide.run(body.status, body.status === 'admitted' ? '' : reason, id);
    logAction(user, `gamejam.${body.status}`, id, entry.title, reason);
    send(res, 200, { ok: true });
  }

  async function score(req, res, id) {
    const user = requireOwner(req);
    const body = await payload(req);
    if (!['review', 'voting', 'awaiting'].includes(phase())) throw new HttpError(409, 'Оценки жюри сейчас закрыты');
    const entry = q.eligible.get(id);
    if (!entry) throw new HttpError(404, 'Допущенная игра не найдена');
    const juror = typeof body.juror === 'string' ? body.juror.trim().replace(/\s+/g, ' ') : '';
    if (juror.length < 2 || juror.length > 80) throw new HttpError(400, 'Укажите имя члена жюри');
    for (const [key, max] of Object.entries(CRITERIA)) {
      if (!Number.isInteger(body[key]) || body[key] < 0 || body[key] > max) {
        throw new HttpError(400, 'Укажите целый балл в пределах шкалы каждого критерия');
      }
    }
    q.saveScore.run(id, juror.toLowerCase(), juror, ...Object.keys(CRITERIA).map((key) => body[key]));
    logAction(user, 'gamejam.score', id, entry.title, juror);
    send(res, 200, { ok: true });
  }

  async function publish(req, res) {
    const user = requireOwner(req);
    const { tieOrder = [] } = await payload(req);
    if (phase() !== 'awaiting') throw new HttpError(409, 'Публикация итогов доступна 5 января после завершения голосования');
    const { ranked, ties, unscored } = ranking();
    if (unscored.length) throw new HttpError(409, `Добавьте оценки жюри: ${unscored.join(', ')}`);
    if (!ranked.length) throw new HttpError(409, 'Нет допущенных игр для публикации итогов');
    const tiedIds = ties.flat().map((row) => row.id);
    if (!Array.isArray(tieOrder) || tieOrder.length !== tiedIds.length || new Set(tieOrder).size !== tiedIds.length ||
        tieOrder.some((id) => !tiedIds.includes(id))) {
      throw new HttpError(400, 'Укажите порядок игр с одинаковыми результатами по решению председателя');
    }
    for (const group of ties) {
      ranked.splice(ranked.indexOf(group[0]), group.length, ...group.sort((a, b) => tieOrder.indexOf(a.id) - tieOrder.indexOf(b.id)));
    }
    const results = ranked.map((row, index) => ({ ...row, place: index + 1, prize: PRIZES[index] || 0 }));
    q.publish.run(now(), JSON.stringify(results));
    logAction(user, 'gamejam.publish', 1, 'Декабрьский геймджем PlayGamely');
    send(res, 200, { results });
  }

  async function reviewVote(req, res, voterId) {
    const user = requireOwner(req);
    const data = await payload(req);
    if (phase() !== 'awaiting') throw new HttpError(409, 'Проверка голосов доступна после закрытия голосования и до публикации итогов');
    const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
    if (typeof data.exclude !== 'boolean' || (data.exclude && (reason.length < 3 || reason.length > 300))) {
      throw new HttpError(400, 'Укажите причину исключения голоса от 3 до 300 символов');
    }
    const { changes } = q.setExclusion.run(data.exclude ? reason : '', voterId);
    if (!changes) throw new HttpError(404, 'Голос не найден');
    logAction(user, data.exclude ? 'gamejam.vote.exclude' : 'gamejam.vote.restore', voterId, 'Голос геймджема', data.exclude ? reason : null);
    send(res, 200, { ok: true });
  }

  return {
    application, add,
    showcaseIds: () => new Set(q.showcase.all().map((entry) => entry.game_id)),
    route(p, m) {
      if (p === '/api/gamejam' && m === 'GET') return publicPage;
      if (p === '/api/gamejam/mine' && m === 'GET') return (req, res) => {
        const user = requireDeveloper(req);
        send(res, 200, { ...config(), entries: q.mine.all(user.id).map(entryView), canSubmit: phase() === 'submissions' && !q.active.get(user.id) });
      };
      if (p === '/api/admin/gamejam' && m === 'GET') return adminPage;
      if (p === '/api/admin/gamejam/publish' && m === 'POST') return publish;
      const voter = p.match(/^\/api\/admin\/gamejam\/votes\/(\d{1,12})$/);
      if (voter && m === 'POST') return (req, res) => reviewVote(req, res, Number(voter[1]));
      const entry = p.match(/^\/api\/gamejam\/games\/([0-9a-f]{16})(?:\/(vote|feedback))?$/);
      if (entry && !entry[2] && m === 'GET') return (req, res) => publicEntry(req, res, entry[1]);
      if (entry && entry[2] && m === 'POST') return (req, res) => playerAction(req, res, entry[1], entry[2]);
      const admin = p.match(/^\/api\/admin\/gamejam\/([0-9a-f]{16})\/(moderate|score)$/);
      if (admin && m === 'POST') return (req, res) => (admin[2] === 'moderate' ? moderate : score)(req, res, admin[1]);
      return null;
    },
  };
}
