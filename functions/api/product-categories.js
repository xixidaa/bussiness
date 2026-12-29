import {
  ensureDatabase,
  requireDatabase,
  withErrorHandling
} from '../_shared/receipts.js';
import {
  handleProductCategoriesRead,
  handleProductCategoriesWrite
} from '../_shared/categories.js';

function route(context, handler) {
  return withErrorHandling(async () => {
    const db = requireDatabase(context.env);
    if (db instanceof Response) return db;
    await ensureDatabase(db, context.env.INITIAL_ADMIN_PASSWORD);
    return handler(db, context.request);
  });
}

export const onRequestGet = (context) => route(context, handleProductCategoriesRead);
export const onRequestPost = (context) => route(context, handleProductCategoriesWrite);
