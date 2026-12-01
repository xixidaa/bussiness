export const DEFAULT_ADMIN = { id: 'admin', name: 'admin', role: 'admin' };

const LEGACY_ADMIN_NAME = '管理员';

export function findUserByAccount(users, account) {
  if (account === DEFAULT_ADMIN.id) return users.find((user) => user.id === DEFAULT_ADMIN.id);
  if (account === LEGACY_ADMIN_NAME) return null;
  return users.find((user) => user.id !== DEFAULT_ADMIN.id && (user.id === account || user.name === account));
}

export function isReservedAdminAccount(id, name) {
  return id.toLowerCase() === DEFAULT_ADMIN.id || [DEFAULT_ADMIN.name, LEGACY_ADMIN_NAME].includes(name.toLowerCase());
}
