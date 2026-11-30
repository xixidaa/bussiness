import {
  ensureDatabase,
  handleCreate,
  handleList,
  requireDatabase,
  withErrorHandling
} from '../../_shared/receipts.js';

export async function onRequestGet(context) {
  return withErrorHandling(async () => {
    const db = requireDatabase(context.env);
    if (db instanceof Response) return db;
    await ensureDatabase(db, context.env.INITIAL_ADMIN_PASSWORD);
    return handleList(db, context.request);
  });
}

export async function onRequestPost(context) {
  return withErrorHandling(async () => {
    const db = requireDatabase(context.env);
    if (db instanceof Response) return db;
    await ensureDatabase(db, context.env.INITIAL_ADMIN_PASSWORD);
    return handleCreate(db, context.request);
  });
}
