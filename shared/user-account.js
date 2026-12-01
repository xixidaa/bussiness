export const DEFAULT_ADMIN = { id: 'admin', name: 'admin', role: 'admin' };

const LEGACY_ADMIN_NAME = '管理员';

export const MAX_STORE_NAME_LENGTH = 24;

export function normalizeStoreName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length <= MAX_STORE_NAME_LENGTH && !/[\r\n\u2028\u2029]/.test(name) ? name : null;
}

export function findUserByAccount(users, account) {
  if (account === DEFAULT_ADMIN.id) return users.find((user) => user.id === DEFAULT_ADMIN.id);
  if (account === LEGACY_ADMIN_NAME) return null;
  return users.find((user) => user.id !== DEFAULT_ADMIN.id && (user.id === account || user.name === account));
}

export function isReservedAdminAccount(id, name) {
  return id.toLowerCase() === DEFAULT_ADMIN.id || [DEFAULT_ADMIN.name, LEGACY_ADMIN_NAME].includes(name.toLowerCase());
}
