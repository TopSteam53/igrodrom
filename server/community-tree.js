// One shared tree. Each authenticated player gets a welcome token and one per play day (MSK).
export function communityTree({db, now, send, readJson, HttpError, currentUser, requireUser}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fir_days (
      uid INTEGER REFERENCES users(id) ON DELETE CASCADE, day INTEGER, PRIMARY KEY(uid,day)
    );
    CREATE TABLE IF NOT EXISTS fir_toys (
      id INTEGER PRIMARY KEY, uid INTEGER REFERENCES users(id) ON DELETE CASCADE,
      branch INTEGER NOT NULL, toy INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fir_owner ON fir_toys(uid);
  `);
  const day = () => Math.floor((now()+10800000)/86400000);
  const play = db.prepare('INSERT OR IGNORE INTO fir_days VALUES (?,?)');
  const days = db.prepare('SELECT COUNT(*) AS n, MAX(day) AS last FROM fir_days WHERE uid=?');
  const mine = db.prepare('SELECT COUNT(*) AS n FROM fir_toys WHERE uid=?');
  const add = db.prepare('INSERT INTO fir_toys(uid,branch,toy) VALUES (?,?,?)');
  const summary = db.prepare('SELECT branch,toy,count(*) AS n,sum(uid IS ?) AS own FROM fir_toys GROUP BY branch,toy');
  const prize = db.prepare("INSERT OR IGNORE INTO user_items(user_id,item,bought_at) VALUES (?,'frame:aurora',?)");
  function balance(uid) {
    const {n,last} = days.get(uid);
    const count = mine.get(uid).n;
    return {mine:count, available:uid ? 1+n-count : 0, played:last===day()};
  }
  function view(uid) {
    const toys = summary.all(uid);
    return {...balance(uid), signedIn:!!uid, toys, total:toys.reduce((s,t)=>s+t.n,0)};
  }
  async function handle(req,res) {
    if (req.method==='GET') return send(res,200,view(currentUser(req)?.id ?? null));
    const uid = requireUser(req).id;
    const {toy,branch} = await readJson(req) || {};
    if (![toy,branch].every(n=>Number.isInteger(n)&&n>=0) || toy>=9 || branch>=48) throw new HttpError(400,'Выберите игрушку и ветку');
    db.exec('BEGIN IMMEDIATE');
    try {
      const b = balance(uid);
      if (b.available<1) throw new HttpError(409,'Нет свободных игрушек');
      add.run(uid,branch,toy);
      if (b.mine===2) prize.run(uid,now());
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    send(res,200,view(uid));
  }
  return {handle, play:uid=>play.run(uid,day())};
}
