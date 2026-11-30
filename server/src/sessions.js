import { issueUserSession, readBearerToken, sessionTokenHash } from '../../shared/user-session.js';
import { createSession, deleteSession, findSessionUser } from './storage.js';

export function issueSession(userId) {
  return issueUserSession(userId, createSession);
}

export async function requireSession(req, res, next) {
  try {
    const token = readBearerToken(req.get('authorization'));
    const user = token ? await findSessionUser(await sessionTokenHash(token)) : null;
    if (!user) return res.status(401).json({ code: 401, message: '请先登录', data: null });
    req.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
}

export async function revokeSession(req) {
  const token = readBearerToken(req.get('authorization'));
  if (token) await deleteSession(await sessionTokenHash(token));
}
