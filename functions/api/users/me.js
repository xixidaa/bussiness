import { ensureDatabase, handleUsersMe, handleUsersUpdateStoreName, requireDatabase, withErrorHandling } from '../../_shared/receipts.js';

function handleRequest(context, handler) {
  return withErrorHandling(async () => {
    const db = requireDatabase(context.env);
    if (db instanceof Response) return db;
    await ensureDatabase(db, context.env.INITIAL_ADMIN_PASSWORD);
    return handler(db, context.request);
  });
}

export function onRequestGet(context) {
  return handleRequest(context, handleUsersMe);
}

export function onRequestPatch(context) {
  return handleRequest(context, handleUsersUpdateStoreName);
}
