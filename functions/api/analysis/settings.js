import {
  ensureDatabase,
  requireDatabase,
  withErrorHandling
} from '../../_shared/receipts.js';
import { handleAnalysisSettingsRead, handleAnalysisSettingsWrite } from '../../_shared/analysis.js';

function route(context, handler) {
  return withErrorHandling(async () => {
    const db = requireDatabase(context.env);
    if (db instanceof Response) return db;
    await ensureDatabase(db, context.env.INITIAL_ADMIN_PASSWORD);
    return handler(db, context.request);
  });
}

export const onRequestGet = (context) => route(context, handleAnalysisSettingsRead);
export const onRequestPost = (context) => route(context, handleAnalysisSettingsWrite);
