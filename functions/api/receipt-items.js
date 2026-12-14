import {
  ensureDatabase, handleReceiptItemsRead, handleReceiptItemsWrite, requireDatabase, withErrorHandling
} from '../_shared/receipts.js';

function route(context, handler) {
  return withErrorHandling(async () => {
    const db = requireDatabase(context.env);
    if (db instanceof Response) return db;
    await ensureDatabase(db, context.env.INITIAL_ADMIN_PASSWORD);
    return handler(db, context.request);
  });
}

export const onRequestGet = (context) => route(context, handleReceiptItemsRead);
export const onRequestPost = (context) => route(context, handleReceiptItemsWrite);
