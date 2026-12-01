import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function sbpDetails(body, HttpError) {
  const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
  const digits = phone.replace(/\D/g, '');
  if (!/^\+?[\d ().-]{10,25}$/.test(phone) || !/^(?:[78])?9\d{9}$/.test(digits)) {
    throw new HttpError(400, 'Укажите российский мобильный номер для СБП.');
  }
  const bank = typeof body?.bank === 'string' ? body.bank.trim() : '';
  if (bank.length < 2 || bank.length > 100 || !/^[\p{L}\p{M}\d .,'’«»"()&+\-]+$/u.test(bank) || !/\p{L}/u.test(bank)) {
    throw new HttpError(400, 'Укажите название банка для СБП.');
  }
  const recipient = typeof body?.recipient === 'string' ? body.recipient.trim() : '';
  if (recipient.length < 2 || recipient.length > 100 || !/^[\p{L}\p{M}][\p{L}\p{M} .’'\-]+$/u.test(recipient)) {
    throw new HttpError(400, 'Укажите имя получателя так, как оно отображается в банке.');
  }
  return { phone: '+7' + digits.slice(-10), bank, recipient };
}

export function createGamePayoutDetails({ db, encryptionKey, now, HttpError }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_ad_payout_details (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      sealed BLOB NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);
  const key = /^[0-9a-f]{64}$/i.test(encryptionKey || '') ? Buffer.from(encryptionKey, 'hex') : null;
  const get = db.prepare('SELECT sealed, updated_at FROM game_ad_payout_details WHERE user_id = ?');
  const save = db.prepare(`INSERT INTO game_ad_payout_details (user_id, sealed, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET sealed = excluded.sealed, updated_at = excluded.updated_at`);
  const remove = db.prepare('DELETE FROM game_ad_payout_details WHERE user_id = ?');
  const context = (userId) => Buffer.from(`game-ad-sbp-v1:${userId}`);
  const unavailable = () => new HttpError(503, 'Хранилище реквизитов временно недоступно.');

  return {
    get(userId) {
      if (!key) return { available: false, details: null };
      const row = get.get(userId);
      if (!row) return { available: true, details: null };
      try {
        const sealed = Buffer.from(row.sealed);
        const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
        decipher.setAAD(context(userId));
        decipher.setAuthTag(sealed.subarray(12, 28));
        const plain = Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
        return { available: true, details: { ...JSON.parse(plain.toString('utf8')), updatedAt: row.updated_at } };
      } catch {
        throw unavailable();
      }
    },
    save(userId, body) {
      if (!key) throw unavailable();
      const details = sbpDetails(body, HttpError);
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(context(userId));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(details), 'utf8'), cipher.final()]);
      const updatedAt = now();
      save.run(userId, Buffer.concat([nonce, cipher.getAuthTag(), encrypted]), updatedAt);
      return { available: true, details: { ...details, updatedAt } };
    },
    remove(userId) {
      remove.run(userId);
      return { available: !!key, details: null };
    },
  };
}
