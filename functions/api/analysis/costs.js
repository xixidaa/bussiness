import {
  ensureDatabase,
  requireDatabase,
  withErrorHandling
} from '../../_shared/receipts.js';
import { handleAnalysisCostsRead, handleAnalysisCostsWrite } from '../../_shared/analysis.js';

function route(context, handler) {
  return withErrorHandling(async () => {
    const db = requireDatabase(context.env);
    if (db instanceof Response) return db;
    await ensureDatabase(db, context.env.INITIAL_ADMIN_PASSWORD);
    return handler(db, context.request);
  });
}

export const onRequestGet = (context) => route(context, handleAnalysisCostsRead);
export const onRequestPost = (context) => route(context, handleAnalysisCostsWrite);
