const SESSION_DURATION = 7 * 24 * 60 * 60 * 1000;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

export function readBearerToken(header) {
  const token = /^Bearer (\S+)$/i.exec(header || '')?.[1];
  return token && TOKEN_PATTERN.test(token) ? token : null;
}

export async function sessionTokenHash(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return toHex(new Uint8Array(digest));
}

export async function issueUserSession(userId, store) {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = Date.now() + SESSION_DURATION;
  await store({ tokenHash: await sessionTokenHash(token), userId, expiresAt });
  return { token, expiresAt };
}
