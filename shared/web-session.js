// Browser and mini program share the session table. Only the server sees the browser bearer.
import { sessionTokenHash } from './user-session.js';

const cookieName = '__Host-receipt';
const marker = token => sessionTokenHash('receipt-web:' + token);

export function sessionCookie(token, expiresAt) {
  const seconds = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  return `${cookieName}=${token}; Max-Age=${seconds}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}

export async function browserLogin({ token, expiresAt, ...profile }) {
  return {
    cookie: sessionCookie(token, expiresAt),
    data: { ...profile, expiresAt, sessionId: await marker(token) }
  };
}

// A non-secret per-login marker prevents a stale tab from using a new account's cookie.
// A cookie alone never authenticates a request. Older clients keep using Authorization.
export async function browserRequest({ headers, method, url }) {
  if (headers.get('X-Receipt-Web') !== '1') return null;
  if (headers.has('authorization') || headers.get('sec-fetch-site') === 'cross-site'
    || (method !== 'GET' && headers.get('origin') !== url.origin)) {
    return { status: 403, message: '网页请求来源不匹配' };
  }
  const path = url.pathname.replace(/\/$/, '');
  const login = method === 'POST' && path === '/api/users/login';
  const logout = method === 'POST' && path === '/api/users/logout';
  const sessionId = headers.get('X-Receipt-Session');
  if (login || (!sessionId && method === 'POST' && path === '/api/users')) return { login };
  const entry = (headers.get('cookie') || '').split(';').find(s => s.trim().startsWith(cookieName + '='));
  const token = entry?.trim().slice(cookieName.length + 1);
  if (!sessionId || !token || !/^[0-9a-f]{64}$/.test(token) || await marker(token) !== sessionId) {
    return { status: 401, message: '登录已失效或账号已切换，请重新登录' };
  }
  return { token, logout };
}
