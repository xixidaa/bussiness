import { findSessionUser } from './sessions.js';

const COST_CATEGORIES = new Set(['rent', 'utilities', 'labor', 'loss', 'other', 'ownerSalary']);
const COST_SCOPES = new Set(['global', 'year', 'month']);
const SETTING_SCOPES = new Set(['global', 'month']);
const MAX_CENTS = 99999999999;
const REQUEST_ID = /^[a-zA-Z0-9_-]{16,100}$/;
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MIN_DATE = '2020-01-01';
const DEFAULT_REVENUE_STOP_MONTH = '2027-01';

function json(data = null, message = 'success', code = 0, status = 200) {
  return Response.json({ code, message, data }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function fail(status, message) {
  return json(null, message, status, status);
}

function shanghaiToday() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

function normalizeDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function validYearMonth(value) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
  const [year, month] = value.split('-').map(Number);
  const current = new Date(`${shanghaiToday().slice(0, 4)}-01-01T00:00:00Z`).getUTCFullYear();
  return year >= 2020 && year <= current + 1 && month >= 1 && month <= 12;
}

function validYear(value) {
  if (!/^\d{4}$/.test(value)) return false;
  const year = Number(value);
  return year >= 2020 && year <= Number(shanghaiToday().slice(0, 4)) + 1;
}

function normalizeBudgetKey(scope, periodKey) {
  if (scope === 'global') return '*';
  const key = String(periodKey ?? '');
  if (scope === 'year') return validYear(key) ? key : null;
  if (scope === 'month') return validYearMonth(key) ? key : null;
  return null;
}

function normalizeSettingKey(scope, periodKey) {
  if (scope === 'global') return '*';
  if (scope === 'month') {
    const key = String(periodKey ?? '');
    return validYearMonth(key) ? key : null;
  }
  return null;
}

function normalizeNote(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return null;
  const note = value.trim();
  return note.length <= 200 ? note : null;
}

function normalizeCents(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS ? value : null;
}

function normalizeVersion(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function normalizeSettingValue(value, min, max) {
  if (value === null || value === undefined) return null;
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : NaN;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function currentUser(db, request) {
  const user = await findSessionUser(db, request);
  return user ? { userId: user.id } : { response: fail(401, '请先登录') };
}

async function readStoredRequest(db, userId, requestId, hash) {
  const { results } = await db.prepare(
    'SELECT requestHash, result FROM analysis_request_results WHERE userId = ? AND requestId = ?'
  ).bind(userId, requestId).run();
  const row = results?.[0];
  if (!row) return null;
  if (row.requestHash !== hash) return { response: fail(409, '提交标识已用于其他操作，请重新提交') };
  const result = JSON.parse(row.result);
  return { response: json(result.data, result.message) };
}

async function prepareWrite(db, userId, body, operation) {
  if (typeof body?.requestId !== 'string' || !REQUEST_ID.test(body.requestId)) {
    return { response: fail(400, '提交标识格式不正确') };
  }
  const hash = await sha256(stableStringify([operation, body]));
  const stored = await readStoredRequest(db, userId, body.requestId, hash);
  if (stored) return stored;
  return { id: body.requestId, hash };
}

async function commit(db, userId, request, mutation, data, message) {
  const resultInsert = db.prepare(
    'INSERT INTO analysis_request_results (userId, requestId, requestHash, result, createdAt) SELECT ?, ?, ?, ?, ? WHERE changes() = 1'
  ).bind(userId, request.id, request.hash, JSON.stringify({ data, message }), Date.now());
  const results = await db.batch([mutation, resultInsert]);
  const changed = Number(results?.[0]?.meta?.changes ?? results?.[0]?.meta?.rows_written ?? 0);
  if (changed === 1) return json(data, message);
  const stored = await readStoredRequest(db, userId, request.id, request.hash);
  if (stored) return stored.response;
  return fail(409, '数据已更新，请刷新后重试');
}

export async function ensureAnalysisTables(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS analysis_cost_budgets (
      userId TEXT NOT NULL,
      category TEXT NOT NULL,
      scope TEXT NOT NULL,
      periodKey TEXT NOT NULL,
      amountCents INTEGER NOT NULL CHECK (amountCents >= 0),
      note TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      updatedAt TEXT NOT NULL,
      PRIMARY KEY (userId, category, scope, periodKey)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS analysis_cost_actuals (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      category TEXT NOT NULL,
      occurredOn TEXT NOT NULL,
      allocation TEXT,
      amountCents INTEGER NOT NULL CHECK (amountCents >= 0),
      note TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_analysis_cost_actuals_user_date ON analysis_cost_actuals (userId, occurredOn)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS analysis_settings (
      userId TEXT NOT NULL,
      scope TEXT NOT NULL,
      periodKey TEXT NOT NULL,
      missingRevenueRatioBps INTEGER,
      missingRevenueStopMonth TEXT DEFAULT '${DEFAULT_REVENUE_STOP_MONTH}',
      fallbackMarginBps INTEGER,
      businessDays INTEGER,
      includeOwnerCost INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      updatedAt TEXT NOT NULL,
      PRIMARY KEY (userId, scope, periodKey)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS analysis_request_results (
      userId TEXT NOT NULL,
      requestId TEXT NOT NULL,
      requestHash TEXT NOT NULL,
      result TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      PRIMARY KEY (userId, requestId)
    )`)
  ]);
  await Promise.all([
    ensureColumn(db, 'analysis_cost_actuals', 'allocation', 'TEXT'),
    ensureColumn(db, 'analysis_settings', 'missingRevenueStopMonth', `TEXT DEFAULT '${DEFAULT_REVENUE_STOP_MONTH}'`)
  ]);
}

// 仅使用上面的固定表名和列定义，兼容已有 D1 表及并发冷启动。
async function ensureColumn(db, table, column, definition) {
  const columns = await db.prepare(`PRAGMA table_info(${table})`).run();
  if (columns.results.some(({ name }) => name === column)) return;
  try {
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
  } catch (error) {
    if (!/duplicate column name/i.test(error.message)) throw error;
  }
}

export async function handleAnalysisCostsRead(db, request) {
  const auth = await currentUser(db, request);
  if (auth.response) return auth.response;
  const [budgets, actuals] = await Promise.all([
    db.prepare(
      'SELECT category, scope, periodKey, amountCents, note, version, updatedAt FROM analysis_cost_budgets WHERE userId = ? ORDER BY scope, periodKey, category'
    ).bind(auth.userId).run(),
    db.prepare(
      'SELECT id, category, occurredOn, allocation, amountCents, note, version, createdAt, updatedAt FROM analysis_cost_actuals WHERE userId = ? ORDER BY occurredOn DESC, id'
    ).bind(auth.userId).run()
  ]);
  return json({ budgets: budgets.results || [], actuals: (actuals.results || []).map(({ allocation, ...row }) =>
    allocation ? { ...row, allocation: JSON.parse(allocation) } : row) });
}

function validateBudget(body) {
  if (!COST_CATEGORIES.has(body.category)) return '费用类别不正确';
  if (!COST_SCOPES.has(body.scope)) return '预算作用域不正确';
  const periodKey = normalizeBudgetKey(body.scope, body.periodKey);
  if (!periodKey) return '预算期间不正确';
  const amountCents = normalizeCents(body.amountCents);
  if (amountCents === null) return '金额必须是非负整数分';
  const note = normalizeNote(body.note);
  if (note === null) return '备注最多 200 字';
  const expectedVersion = normalizeVersion(body.expectedVersion);
  if (expectedVersion === null) return '版本号不正确';
  return { category: body.category, scope: body.scope, periodKey, amountCents, note, expectedVersion };
}

async function saveBudget(db, userId, body, request) {
  const value = validateBudget(body);
  if (typeof value === 'string') return fail(400, value);
  const updatedAt = new Date().toISOString();
  const mutation = value.expectedVersion === 0
    ? db.prepare(`INSERT INTO analysis_cost_budgets
        (userId, category, scope, periodKey, amountCents, note, version, updatedAt)
        SELECT ?, ?, ?, ?, ?, ?, 1, ? WHERE NOT EXISTS (
          SELECT 1 FROM analysis_cost_budgets WHERE userId = ? AND category = ? AND scope = ? AND periodKey = ?
        )`).bind(userId, value.category, value.scope, value.periodKey, value.amountCents, value.note, updatedAt,
      userId, value.category, value.scope, value.periodKey)
    : db.prepare(`UPDATE analysis_cost_budgets
        SET amountCents = ?, note = ?, version = version + 1, updatedAt = ?
        WHERE userId = ? AND category = ? AND scope = ? AND periodKey = ? AND version = ?`)
      .bind(value.amountCents, value.note, updatedAt, userId, value.category, value.scope, value.periodKey, value.expectedVersion);
  return commit(db, userId, request, mutation, {
    category: value.category,
    scope: value.scope,
    periodKey: value.periodKey,
    amountCents: value.amountCents,
    note: value.note,
    version: value.expectedVersion + 1,
    updatedAt
  }, '成本预算已保存');
}

async function clearBudget(db, userId, body, request) {
  if (!COST_CATEGORIES.has(body.category) || !COST_SCOPES.has(body.scope)) return fail(400, '费用类别或作用域不正确');
  const periodKey = normalizeBudgetKey(body.scope, body.periodKey);
  const expectedVersion = normalizeVersion(body.expectedVersion);
  if (!periodKey || expectedVersion === null || expectedVersion === 0) return fail(400, '预算期间或版本号不正确');
  const mutation = db.prepare(
    'DELETE FROM analysis_cost_budgets WHERE userId = ? AND category = ? AND scope = ? AND periodKey = ? AND version = ?'
  ).bind(userId, body.category, body.scope, periodKey, expectedVersion);
  return commit(db, userId, request, mutation, { category: body.category, scope: body.scope, periodKey }, '成本预算已恢复继承');
}

function validateActual(body, editing) {
  if (!COST_CATEGORIES.has(body.category)) return '费用类别不正确';
  const occurredOn = normalizeDate(body.occurredOn);
  if (!occurredOn || occurredOn < MIN_DATE || occurredOn > shanghaiToday()) return '实际支出日期不正确';
  const amountCents = normalizeCents(body.amountCents);
  if (amountCents === null) return '金额必须是非负整数分';
  const note = normalizeNote(body.note);
  if (note === null) return '备注最多 200 字';
  const expectedVersion = normalizeVersion(body.expectedVersion);
  if (expectedVersion === null) return '版本号不正确';
  if (editing && (typeof body.id !== 'string' || !body.id || expectedVersion === 0)) return '实际支出标识或版本号不正确';
  if (!editing && expectedVersion !== 0) return '新增实际支出的版本号必须为 0';
  const allocation = body.allocation;
  if (allocation != null) {
    const { start, end, status } = allocation;
    if (typeof start !== 'string' || typeof end !== 'string' || !validYearMonth(start)
        || !validYearMonth(end) || end < start || !['partial', 'settled'].includes(status)) {
      return '请核对分摊起止月份和结清状态';
    }
    if (status === 'partial' && !amountCents) return '部分付款金额必须大于零';
  }
  return { id: body.id, category: body.category, occurredOn, amountCents, note, expectedVersion,
    allocation: allocation ? { start: allocation.start, end: allocation.end, status: allocation.status } : null };

}

async function saveActual(db, userId, body, request) {
  const editing = Boolean(body.id);
  const value = validateActual(body, editing);
  if (typeof value === 'string') return fail(400, value);
  const now = new Date().toISOString();
  const allocation = value.allocation ? JSON.stringify(value.allocation) : null;
  if (editing) {
    const mutation = db.prepare(`UPDATE analysis_cost_actuals
      SET category = ?, occurredOn = ?, allocation = CASE WHEN ? THEN ? ELSE allocation END, amountCents = ?, note = ?, version = version + 1, updatedAt = ?
      WHERE id = ? AND userId = ? AND version = ?`)
      .bind(value.category, value.occurredOn, Object.hasOwn(body, 'allocation') ? 1 : 0, allocation, value.amountCents, value.note, now, value.id, userId, value.expectedVersion);
    return commit(db, userId, request, mutation, {
      id: value.id, ...value, version: value.expectedVersion + 1, updatedAt: now
    }, '实际支出已保存');
  }
  const id = crypto.randomUUID();
  const mutation = db.prepare(`INSERT INTO analysis_cost_actuals
    (id, userId, category, occurredOn, allocation, amountCents, note, version, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
    .bind(id, userId, value.category, value.occurredOn, allocation, value.amountCents, value.note, now, now);
  return commit(db, userId, request, mutation, {
    id, category: value.category, occurredOn: value.occurredOn, allocation: value.allocation, amountCents: value.amountCents,
    note: value.note, version: 1, createdAt: now, updatedAt: now
  }, '实际支出已保存');
}

async function deleteActual(db, userId, body, request) {
  if (typeof body.id !== 'string' || !body.id) return fail(400, '缺少实际支出标识');
  const expectedVersion = normalizeVersion(body.expectedVersion);
  if (expectedVersion === null || expectedVersion === 0) return fail(400, '版本号不正确');
  const mutation = db.prepare(
    'DELETE FROM analysis_cost_actuals WHERE id = ? AND userId = ? AND version = ?'
  ).bind(body.id, userId, expectedVersion);
  return commit(db, userId, request, mutation, { id: body.id }, '实际支出已删除');
}

export async function handleAnalysisCostsWrite(db, request) {
  const auth = await currentUser(db, request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.action !== 'string') return fail(400, '无效的成本配置操作');
  // 新客户端使用独立操作名，防止旧版接口静默忽略分摊参数。
  const actions = { saveBudget, clearBudget, saveActual, saveAllocatedActual: saveActual, deleteActual };
  if (body.action === 'saveAllocatedActual' && !body.allocation) return fail(400, '缺少分摊信息');
  if (!Object.hasOwn(actions, body.action)) return fail(400, '无效的成本配置操作');
  const prepared = await prepareWrite(db, auth.userId, body, `cost-${body.action}`);
  if (prepared.response) return prepared.response;
  return actions[body.action](db, auth.userId, body, prepared);
}

export async function handleAnalysisSettingsRead(db, request) {
  const auth = await currentUser(db, request);
  if (auth.response) return auth.response;
  const { results } = await db.prepare(
    `SELECT scope, periodKey, missingRevenueRatioBps, missingRevenueStopMonth, fallbackMarginBps, businessDays,
      includeOwnerCost, version, updatedAt
     FROM analysis_settings WHERE userId = ? ORDER BY scope, periodKey`
  ).bind(auth.userId).run();
  return json({
    configs: (results || []).map(({ missingRevenueStopMonth, ...row }) => ({
      ...row, includeOwnerCost: Boolean(row.includeOwnerCost),
      ...(row.scope === 'global' ? { missingRevenueStopMonth } : {})
    }))
  });
}

function validateSettings(body) {
  if (!SETTING_SCOPES.has(body.scope)) return '分析设置作用域不正确';
  const periodKey = normalizeSettingKey(body.scope, body.periodKey);
  if (!periodKey) return '分析设置期间不正确';
  const hasStopMonth = Object.hasOwn(body, 'missingRevenueStopMonth');
  if (body.action === 'saveWithRevenueStop' && !hasStopMonth) return '请选择停止估算月份或不限期';
  if (hasStopMonth && body.scope !== 'global') return '停止估算月份仅可在全局默认中配置';
  // 旧客户端省略此字段时保留原设置。明确传 null 表示不限期。
  const stopMonth = hasStopMonth ? body.missingRevenueStopMonth : DEFAULT_REVENUE_STOP_MONTH;
  if (stopMonth !== null && (typeof stopMonth !== 'string' || !/^20[2-9]\d-(0[1-9]|1[0-2])$/.test(stopMonth))) {
    return '停止估算月份需为 2020-01 至 2099-12';
  }
  const missingRevenueRatioBps = normalizeSettingValue(body.missingRevenueRatioBps, 0, 9999);
  const fallbackMarginBps = normalizeSettingValue(body.fallbackMarginBps, 0, 10000);
  const businessDays = normalizeSettingValue(body.businessDays, 1, 31);
  if (Number.isNaN(missingRevenueRatioBps)) return '未记录收入比例必须为 0%–99.99%';
  if (Number.isNaN(fallbackMarginBps)) return '参考毛利率必须为 0%–100%';
  if (Number.isNaN(businessDays)) return '计划营业天数必须为 1–31';
  if (typeof body.includeOwnerCost !== 'boolean') return '老板人工选项不正确';
  const expectedVersion = normalizeVersion(body.expectedVersion);
  if (expectedVersion === null) return '版本号不正确';
  return {
    scope: body.scope, periodKey, missingRevenueRatioBps, fallbackMarginBps,
    hasStopMonth, stopMonth: body.scope === 'global' ? stopMonth : null,
    businessDays, includeOwnerCost: body.includeOwnerCost ? 1 : 0, expectedVersion
  };
}

async function saveSettings(db, userId, body, request) {
  const value = validateSettings(body);
  if (typeof value === 'string') return fail(400, value);
  const updatedAt = new Date().toISOString();
  const mutation = value.expectedVersion === 0
    ? db.prepare(`INSERT INTO analysis_settings
        (userId, scope, periodKey, missingRevenueRatioBps, missingRevenueStopMonth, fallbackMarginBps, businessDays, includeOwnerCost, version, updatedAt)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, 1, ? WHERE NOT EXISTS (
          SELECT 1 FROM analysis_settings WHERE userId = ? AND scope = ? AND periodKey = ?
        )`).bind(userId, value.scope, value.periodKey, value.missingRevenueRatioBps, value.stopMonth, value.fallbackMarginBps,
      value.businessDays, value.includeOwnerCost, updatedAt, userId, value.scope, value.periodKey)
    : db.prepare(`UPDATE analysis_settings
        SET missingRevenueRatioBps = ?, fallbackMarginBps = ?, businessDays = ?, includeOwnerCost = ?,
          missingRevenueStopMonth = CASE WHEN ? THEN ? ELSE missingRevenueStopMonth END,
          version = version + 1, updatedAt = ?
        WHERE userId = ? AND scope = ? AND periodKey = ? AND version = ?`)
      .bind(value.missingRevenueRatioBps, value.fallbackMarginBps, value.businessDays, value.includeOwnerCost,
        Number(value.hasStopMonth), value.stopMonth, updatedAt, userId, value.scope, value.periodKey, value.expectedVersion);
  return commit(db, userId, request, mutation, {
    scope: value.scope, periodKey: value.periodKey, missingRevenueRatioBps: value.missingRevenueRatioBps,
    ...(value.hasStopMonth ? { missingRevenueStopMonth: value.stopMonth } : {}),
    fallbackMarginBps: value.fallbackMarginBps, businessDays: value.businessDays,
    includeOwnerCost: Boolean(value.includeOwnerCost), version: value.expectedVersion + 1, updatedAt
  }, '分析设置已保存');
}

async function clearSettings(db, userId, body, request) {
  if (body.scope !== 'month') return fail(400, '只能清除月份覆盖设置');
  const periodKey = normalizeSettingKey('month', body.periodKey);
  const expectedVersion = normalizeVersion(body.expectedVersion);
  if (!periodKey || expectedVersion === null || expectedVersion === 0) return fail(400, '设置期间或版本号不正确');
  const mutation = db.prepare(
    'DELETE FROM analysis_settings WHERE userId = ? AND scope = ? AND periodKey = ? AND version = ?'
  ).bind(userId, 'month', periodKey, expectedVersion);
  return commit(db, userId, request, mutation, { scope: 'month', periodKey }, '已恢复继承分析设置');
}

export async function handleAnalysisSettingsWrite(db, request) {
  const auth = await currentUser(db, request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.action !== 'string') return fail(400, '无效的分析设置操作');
  // 单独的操作名让旧版接口拒绝无法保存截止月份的请求。
  const actions = { save: saveSettings, saveWithRevenueStop: saveSettings, clear: clearSettings };
  if (!Object.hasOwn(actions, body.action)) return fail(400, '无效的分析设置操作');
  const prepared = await prepareWrite(db, auth.userId, body, `settings-${body.action}`);
  if (prepared.response) return prepared.response;
  return actions[body.action](db, auth.userId, body, prepared);
}
