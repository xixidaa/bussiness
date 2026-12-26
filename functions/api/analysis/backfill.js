import {
  ensureDatabase, handleMonthBackfill, requireDatabase, withErrorHandling
} from '../../_shared/receipts.js';

export const onRequestPost = (context) => withErrorHandling(async () => {
  const db = requireDatabase(context.env);
  if (db instanceof Response) return db;
  await ensureDatabase(db, context.env.INITIAL_ADMIN_PASSWORD);
  return handleMonthBackfill(db, context.request);
});
