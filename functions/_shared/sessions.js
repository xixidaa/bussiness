import { issueUserSession, readBearerToken, sessionTokenHash } from '../../shared/user-session.js';

export async function ensureSessions(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS user_sessions (tokenHash TEXT PRIMARY KEY NOT NULL, userId TEXT NOT NULL, expiresAt INTEGER NOT NULL)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_user_sessions_expiration ON user_sessions (expiresAt)').run();
}

export function issueSession(db, userId) {
  return issueUserSession(userId, async ({ tokenHash, expiresAt }) => {
    await db.batch([
      db.prepare('DELETE FROM user_sessions WHERE expiresAt <= ?').bind(Date.now()),
      db.prepare('INSERT INTO user_sessions (tokenHash, userId, expiresAt) VALUES (?, ?, ?)').bind(tokenHash, userId, expiresAt)
    ]);
  });
}

export async function findSessionUser(db, request) {
  const token = readBearerToken(request.headers.get('authorization'));
  if (!token) return null;
  const { results } = await db.prepare(
    'SELECT users.id, users.name, users.role, users.storeName, users.createdAt, users.updatedAt FROM user_sessions JOIN users ON users.id = user_sessions.userId WHERE tokenHash = ? AND expiresAt > ?'
  ).bind(await sessionTokenHash(token), Date.now()).run();
  return results[0] || null;
}

export async function revokeSession(db, request) {
  const token = readBearerToken(request.headers.get('authorization'));
  if (token) await db.prepare('DELETE FROM user_sessions WHERE tokenHash = ?').bind(await sessionTokenHash(token)).run();
}
