import { appendToReceipt, applyImportPlan, buildImportPlan, importPreviewToken, nextReceiptUpdatedAt } from '../../shared/import-reconciliation.js';

import {
  DEFAULT_ADMIN as DEFAULT_USER,
  findUserByAccount,
  isReservedAdminAccount,
  MAX_STORE_NAME_LENGTH,
  normalizeStoreName
} from '../../shared/user-account.js';
import { ensureSessions, findSessionUser, issueSession, revokeSession } from './sessions.js';
import { ensureAnalysisTables } from './analysis.js';
import { ensureCategoryTables, recentCategoryStatement, resolveCategoryForWrite } from './categories.js';

const DEFAULT_PASSWORD = 'admin123';
const DEFAULT_PASSWORD_SALT = 'merchant-ledger-default-admin';
const CHANNEL_KEYS = ['wechat', 'alipay', 'cash', 'other'];
const CHANNELS = new Set(CHANNEL_KEYS);
const ANALYTICS_GRANULARITIES = new Set(['year', 'month', 'day']);
const ENTRY_GRANULARITIES = new Set(['month', 'day']);
const ATTACHMENT_STATUSES = new Set(['none', 'uploaded', 'pending']);
const PERIOD_PATTERNS = {
  year: /^\d{4}$/,
  month: /^\d{4}-(0[1-9]|1[0-2])$/,
  day: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
};

const TABLE_SQL = [
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, storeName TEXT NOT NULL DEFAULT "", passwordHash TEXT NOT NULL DEFAULT "", passwordSalt TEXT NOT NULL DEFAULT "", createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, userId TEXT NOT NULL DEFAULT "admin", channel TEXT NOT NULL, granularity TEXT NOT NULL, period TEXT NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL, people INTEGER NOT NULL, entryMode TEXT NOT NULL DEFAULT "manual", remark TEXT NOT NULL DEFAULT "", attachmentStatus TEXT NOT NULL DEFAULT "none", createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, UNIQUE(userId, channel, granularity, period))'
];

const INDEX_SQL = [
  'CREATE INDEX IF NOT EXISTS idx_receipts_user_granularity_period ON receipts (userId, granularity, period)',
  'CREATE INDEX IF NOT EXISTS idx_receipts_user_channel_period ON receipts (userId, channel, period)',
  'CREATE INDEX IF NOT EXISTS idx_receipts_granularity_period ON receipts (granularity, period)',
  'CREATE INDEX IF NOT EXISTS idx_receipts_channel_period ON receipts (channel, period)'
];

const DAILY_PROFITS_SQL = `CREATE TABLE IF NOT EXISTS daily_profits (
  userId TEXT NOT NULL,
  period TEXT NOT NULL,
  profitCents INTEGER NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, period)
)`;

async function ensureReceiptItems(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS receipt_items (id TEXT PRIMARY KEY, userId TEXT NOT NULL, receiptId TEXT NOT NULL, period TEXT NOT NULL, productName TEXT NOT NULL, amountCents INTEGER NOT NULL CHECK (amountCents > 0), profitCents INTEGER, createdAt TEXT NOT NULL, voidedAt TEXT)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_receipt_items_user_period ON receipt_items(userId, period) WHERE voidedAt IS NULL'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_receipt_items_parent ON receipt_items(userId, receiptId) WHERE voidedAt IS NULL'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_receipt_items_page ON receipt_items(userId, receiptId, createdAt DESC, id DESC) WHERE voidedAt IS NULL')
  ]);
}

const ITEM_PROTECTION_MESSAGE = '该日已有逐笔记账，请在小程序台账核对全天总额或撤销单笔';
const initializedDatabases = new WeakSet();

function json(data = null, message = 'success', code = 0, status = 200) {
  return Response.json({ code, message, data }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function fail(status, message) {
  return json(null, message, status, status);
}

export function requireDatabase(env) {
  if (!env?.DB) {
    return fail(500, 'D1 binding DB is not configured');
  }

  return env.DB;
}

export async function withErrorHandling(task) {
  try {
    return await task();
  } catch (error) {
    if (String(error?.message).includes('CHECK constraint failed')) return fail(409, '台账已变化，本批次未写入，请重新核对后再确认');
    console.error('台账接口处理失败', error);
    return fail(500, '台账服务暂时不可用，请稍后重试');
  }
}

function normalizeChannel(value) {
  return CHANNELS.has(value) ? value : null;
}

function normalizeUserId(value) {
  const text = String(value || '').trim();
  return /^[a-zA-Z0-9_-]{2,32}$/.test(text) ? text : '';
}

function normalizeUserName(value) {
  return String(value || '').trim().slice(0, 24);
}

function normalizePassword(value) {
  return String(value || '');
}

function normalizeEntryMode(value) {
  return value === 'import' ? 'import' : 'manual';
}

function normalizeAttachmentStatus(value) {
  return ATTACHMENT_STATUSES.has(value) ? value : 'none';
}

function normalizeGranularity(value, allowed = ANALYTICS_GRANULARITIES) {
  return allowed.has(value) ? value : null;
}

function normalizePeriod(granularity, value) {
  if (!granularity || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!PERIOD_PATTERNS[granularity].test(trimmed)) return null;

  if (granularity === 'day') {
    const date = new Date(`${trimmed}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return null;
    if (date.toISOString().slice(0, 10) !== trimmed) return null;
  }

  return trimmed;
}

async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, salt = crypto.randomUUID().replace(/-/g, '').slice(0, 24)) {
  return {
    passwordSalt: salt,
    passwordHash: await sha256(`${salt}:${password}`)
  };
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, passwordSalt, ...safeUser } = user;
  return safeUser;
}

function buildDate(granularity, period) {
  if (granularity === 'month') return `${period}-01`;
  return period;
}

function getParentPeriod(granularity, period) {
  if (granularity === 'month') return period.slice(0, 4);
  if (granularity === 'day') return period.slice(0, 7);
  return '';
}

function summarizeReceipts(receipts) {
  const summary = Object.fromEntries(CHANNEL_KEYS.map((key) => [key, { amount: 0, people: 0 }]));
  summary.total = { amount: 0, people: 0 };

  for (const item of receipts) {
    if (!summary[item.channel]) continue;
    summary[item.channel].amount += Number(item.amount);
    summary[item.channel].people += Number(item.people);
    summary.total.amount += Number(item.amount);
    summary.total.people += Number(item.people);
  }

  for (const key of Object.keys(summary)) {
    summary[key].amount = Math.round(summary[key].amount * 100) / 100;
  }

  return summary;
}

function monthKey(channel, period) {
  return `${channel}__${period}`;
}

function buildEffectiveMonthRecords(receipts) {
  const manualMonths = receipts.filter((item) => item.granularity === 'month');
  const days = receipts.filter((item) => item.granularity === 'day');

  const manualMap = new Map();
  for (const item of manualMonths) {
    manualMap.set(monthKey(item.channel, item.period), item);
  }

  const dayMap = new Map();
  for (const item of days) {
    const monthPeriod = item.period.slice(0, 7);
    const key = monthKey(item.channel, monthPeriod);
    const current = dayMap.get(key) || {
      id: `derived-${item.channel}-${monthPeriod}`,
      userId: item.userId,
      channel: item.channel,
      granularity: 'month',
      period: monthPeriod,
      date: `${monthPeriod}-01`,
      amount: 0,
      people: 0,
      entryMode: item.entryMode || 'manual',
      remark: '',
      attachmentStatus: 'none',
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      derivedFrom: 'day',
      isOverridden: false
    };

    current.amount += Number(item.amount);
    current.people += Number(item.people);
    if (item.createdAt < current.createdAt) current.createdAt = item.createdAt;
    if (item.updatedAt > current.updatedAt) current.updatedAt = item.updatedAt;
    dayMap.set(key, current);
  }

  const keys = new Set([...manualMap.keys(), ...dayMap.keys()]);
  return [...keys]
    .map((key) => {
      if (dayMap.has(key)) {
        const derived = dayMap.get(key);
        derived.amount = Math.round(derived.amount * 100) / 100;
        derived.isOverridden = manualMap.has(key);
        return derived;
      }

      const manual = manualMap.get(key);
      return {
        ...manual,
        derivedFrom: 'month',
        isOverridden: false
      };
    })
    .sort((left, right) => right.period.localeCompare(left.period) || right.channel.localeCompare(left.channel));
}

function buildEffectiveYearRecords(receipts) {
  const months = buildEffectiveMonthRecords(receipts);
  const yearMap = new Map();

  for (const item of months) {
    const yearPeriod = item.period.slice(0, 4);
    const key = `${item.channel}__${yearPeriod}`;
    const current = yearMap.get(key) || {
      id: `derived-${item.channel}-${yearPeriod}`,
      userId: item.userId,
      channel: item.channel,
      granularity: 'year',
      period: yearPeriod,
      date: `${yearPeriod}-01-01`,
      amount: 0,
      people: 0,
      entryMode: item.entryMode || 'manual',
      remark: '',
      attachmentStatus: 'none',
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      derivedFrom: 'month'
    };

    current.amount += Number(item.amount);
    current.people += Number(item.people);
    if (item.createdAt < current.createdAt) current.createdAt = item.createdAt;
    if (item.updatedAt > current.updatedAt) current.updatedAt = item.updatedAt;
    yearMap.set(key, current);
  }

  return [...yearMap.values()]
    .map((item) => ({
      ...item,
      amount: Math.round(item.amount * 100) / 100
    }))
    .sort((left, right) => right.period.localeCompare(left.period) || right.channel.localeCompare(left.channel));
}

function getRecordsForDimension(receipts, dimension) {
  if (dimension === 'day') {
    return receipts
      .filter((item) => item.granularity === 'day')
      .sort((left, right) => right.period.localeCompare(left.period) || right.updatedAt.localeCompare(left.updatedAt));
  }

  if (dimension === 'month') {
    return buildEffectiveMonthRecords(receipts);
  }

  return buildEffectiveYearRecords(receipts);
}

function buildTrend(records, dimension) {
  const groups = new Map();

  for (const item of records) {
    const key = item.period;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([period, items]) => ({
      period,
      parentPeriod: getParentPeriod(dimension, period),
      summary: summarizeReceipts(items)
    }));
}

function validateParentPeriod(granularity, parentPeriod) {
  if (!parentPeriod) return true;
  if (granularity === 'month') return PERIOD_PATTERNS.year.test(parentPeriod);
  if (granularity === 'day') return PERIOD_PATTERNS.month.test(parentPeriod);
  return granularity === 'year';
}

function validateEntryPayload(body) {
  const errors = [];
  const granularity = normalizeGranularity(body.granularity, ENTRY_GRANULARITIES);
  const channel = normalizeChannel(body.channel);
  const period = normalizePeriod(granularity, body.period);
  const amount = Number(body.amount);
  const people = Number(body.people);

  if (!granularity) errors.push('录入粒度必须为 month 或 day');
  if (!channel) errors.push('渠道必须为 wechat、alipay、cash 或 other');
  if (!period) errors.push('日期格式与粒度不匹配');
  if (!Number.isFinite(amount) || amount <= 0) errors.push('收款金额必须大于 0');
  if (!Number.isInteger(people) || people < 0) errors.push('收款笔数不可为负');

  return {
    errors,
    value: {
      granularity,
      channel,
      period,
      date: granularity && period ? buildDate(granularity, period) : null,
      amount: Math.round(amount * 100) / 100,
      people,
      entryMode: normalizeEntryMode(body.entryMode),
      remark: String(body.remark || '').trim().slice(0, 200),
      attachmentStatus: normalizeAttachmentStatus(body.attachmentStatus),
      categoryId: body.categoryId === undefined ? undefined
        : (typeof body.categoryId === 'string' ? body.categoryId.trim() || null : body.categoryId)
    }
  };
}

function hasDayDataForMonth(receipts, channel, monthPeriod, ignoreId = '') {
  return receipts.some(
    (item) =>
      item.id !== ignoreId &&
      item.channel === channel &&
      item.granularity === 'day' &&
      item.period.slice(0, 7) === monthPeriod
  );
}

function validateImportPayload(body) {
  const errors = [];
  const rows = Array.isArray(body.rows) ? body.rows : [];

  if (rows.length === 0) errors.push('导入数据不能为空');
  if (rows.length > 500) errors.push('单次最多导入 500 行');

  const seenKeys = new Set();
  const values = rows.map((row, index) => {
    const rowNumber = index + 2;
    const granularity = normalizeGranularity(row.granularity || 'month', ENTRY_GRANULARITIES);
    const channel = normalizeChannel(row.channel || body.channel);
    const period = normalizePeriod(granularity, String(row.period || row.month || '').trim());
    const amount = Number(row.amount);
    const people = Number(row.people);
    const duplicateKey = `${granularity || ''}__${channel || ''}__${period || ''}`;

    if (!granularity) errors.push(`第 ${rowNumber} 行粒度必须为 month 或 day`);
    if (!channel) errors.push(`第 ${rowNumber} 行渠道必须为 wechat、alipay、cash 或 other`);
    if (!period) errors.push(`第 ${rowNumber} 行日期格式与粒度不匹配`);
    if (!Number.isFinite(amount) || amount <= 0) errors.push(`第 ${rowNumber} 行金额必须大于 0`);
    if (!Number.isInteger(people) || people < 0) errors.push(`第 ${rowNumber} 行笔数不可为负`);
    if (period && channel && granularity && seenKeys.has(duplicateKey)) errors.push(`第 ${rowNumber} 行记录重复`);
    if (period && channel && granularity) seenKeys.add(duplicateKey);

    return {
      channel,
      granularity,
      period,
      date: granularity && period ? buildDate(granularity, period) : null,
      amount: Math.round(amount * 100) / 100,
      people,
      entryMode: 'import',
      remark: String(row.remark || '').trim().slice(0, 200),
      attachmentStatus: normalizeAttachmentStatus(row.attachmentStatus)
    };
  });

  return { errors, values };
}

async function ensureSchema(db, initialPassword) {
  for (const statement of TABLE_SQL) {
    await db.prepare(statement).run();
  }

  await migrateUsersTable(db);
  await migrateReceiptsTable(db);

  for (const statement of INDEX_SQL) {
    await db.prepare(statement).run();
  }

  await ensureDefaultUser(db, initialPassword);
}

async function tableColumns(db, tableName) {
  const { results } = await db.prepare(`PRAGMA table_info('${tableName}')`).run();
  return Array.isArray(results) ? results.map((item) => item.name) : [];
}

async function uniqueIndexColumns(db, tableName) {
  const { results } = await db.prepare(`PRAGMA index_list('${tableName}')`).run();
  const indexes = Array.isArray(results) ? results.filter((item) => Number(item.unique) === 1) : [];
  const columns = [];

  for (const item of indexes) {
    const indexName = item.name;
    const info = await db.prepare(`PRAGMA index_info('${indexName}')`).run();
    columns.push((info.results || []).map((column) => column.name));
  }

  return columns;
}

async function hasUserScopedUniqueIndex(db) {
  const indexes = await uniqueIndexColumns(db, 'receipts');
  return indexes.some((columns) => columns.join(',') === 'userId,channel,granularity,period');
}

async function migrateUsersTable(db) {
  const columns = await tableColumns(db, 'users');
  if (columns.length === 0) return;

  for (const column of ['passwordHash', 'passwordSalt', 'storeName']) {
    if (columns.includes(column)) continue;
    try {
      await db.prepare(`ALTER TABLE users ADD COLUMN ${column} TEXT NOT NULL DEFAULT ""`).run();
    } catch (error) {
      // 并发初始化可能已经补齐该列。
      if (!(await tableColumns(db, 'users')).includes(column)) throw error;
    }
  }
}

async function hasCurrentReceiptsSchema(db, columns) {
  return ['userId', 'entryMode', 'remark', 'attachmentStatus'].every((column) => columns.includes(column))
    && await hasUserScopedUniqueIndex(db);
}

async function migrateReceiptsTable(db) {
  const definitionQuery = "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'receipts'";
  const { results } = await db.prepare(definitionQuery).run();
  const columns = await tableColumns(db, 'receipts');
  if (!results.length || await hasCurrentReceiptsSchema(db, columns)) return;

  const userIdExpression = columns.includes('userId') ? `COALESCE(NULLIF(userId, ''), '${DEFAULT_USER.id}')` : `'${DEFAULT_USER.id}'`;
  const entryModeExpression = columns.includes('entryMode') ? "COALESCE(NULLIF(entryMode, ''), 'manual')" : "'manual'";
  const remarkExpression = columns.includes('remark') ? "COALESCE(remark, '')" : "''";
  const attachmentExpression = columns.includes('attachmentStatus') ? "COALESCE(NULLIF(attachmentStatus, ''), 'none')" : "'none'";

  const guardId = crypto.randomUUID();
  // 表结构校验与旧数据搬迁在同一事务内，避免并发初始化按过期结构重建台账。
  try {
    await db.batch([
      db.prepare(`INSERT INTO receipt_write_guards (id, valid) VALUES (?, CASE WHEN (${definitionQuery}) = ? THEN 1 ELSE 0 END)`)
        .bind(guardId, results[0].sql),
      db.prepare('DROP TABLE IF EXISTS receipts_migrating'),
      db.prepare(TABLE_SQL[1].replace('CREATE TABLE IF NOT EXISTS receipts', 'CREATE TABLE receipts_migrating')),
      db.prepare(
        `INSERT OR IGNORE INTO receipts_migrating
          (id, userId, channel, granularity, period, date, amount, people, entryMode, remark, attachmentStatus, createdAt, updatedAt)
         SELECT id, ${userIdExpression}, channel, granularity, period, date, amount, people, ${entryModeExpression}, ${remarkExpression}, ${attachmentExpression}, createdAt, updatedAt
         FROM receipts`
      ),
      db.prepare('DROP TABLE receipts'),
      db.prepare('ALTER TABLE receipts_migrating RENAME TO receipts'),
      db.prepare('DELETE FROM receipt_write_guards WHERE id = ?').bind(guardId)
    ]);
  } catch (error) {
    if (!String(error?.message).includes('CHECK constraint failed')
      || !(await hasCurrentReceiptsSchema(db, await tableColumns(db, 'receipts')))) throw error;
  }
}

async function ensureDefaultUser(db, initialPassword) {
  if (!initialPassword || initialPassword === DEFAULT_PASSWORD) return;
  const now = new Date().toISOString();
  const password = await hashPassword(initialPassword);
  const legacy = await hashPassword(DEFAULT_PASSWORD, DEFAULT_PASSWORD_SALT);
  await db.prepare(
    `INSERT INTO users (id, name, role, passwordHash, passwordSalt, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET passwordHash = excluded.passwordHash, passwordSalt = excluded.passwordSalt, updatedAt = excluded.updatedAt
     WHERE users.passwordHash = ? AND users.passwordSalt = ?`
  ).bind(DEFAULT_USER.id, DEFAULT_USER.name, DEFAULT_USER.role, password.passwordHash, password.passwordSalt, now, now, legacy.passwordHash, legacy.passwordSalt).run();
}

export async function ensureDatabase(db, initialPassword) {
  if (initializedDatabases.has(db)) return;

  // 标记表仅在全部旧库迁移完成后创建。新隔离实例只需一次只读检查。
  const marker = await db.prepare(
    "SELECT name FROM sqlite_master WHERE name IN ('receipt_request_results', 'idx_receipt_items_parent', 'idx_receipt_items_page', 'daily_profits')"
  ).run();
  const marks = new Set(marker.results?.map(({ name }) => name));
  if (marks.has('receipt_request_results')) {
    if (initialPassword && initialPassword !== DEFAULT_PASSWORD) {
      const { results } = await db.prepare('SELECT passwordHash, passwordSalt FROM users WHERE id = ?')
        .bind(DEFAULT_USER.id).run();
      const admin = results[0];
      const legacy = await hashPassword(DEFAULT_PASSWORD, DEFAULT_PASSWORD_SALT);
      if (!admin || (admin.passwordHash === legacy.passwordHash && admin.passwordSalt === legacy.passwordSalt)) {
        await ensureDefaultUser(db, initialPassword);
      }
    }
    if (!marks.has('idx_receipt_items_parent') || !marks.has('idx_receipt_items_page')) await ensureReceiptItems(db);
    if (!marks.has('daily_profits')) await db.prepare(DAILY_PROFITS_SQL).run();
    await ensureAnalysisTables(db);
    await ensureCategoryTables(db);
    initializedDatabases.add(db);
    return;
  }

  // D1 操作留在发起它的请求中，跨请求只记录已经完成的初始化。
  await db.prepare('CREATE TABLE IF NOT EXISTS receipt_write_guards (id TEXT PRIMARY KEY, valid INTEGER NOT NULL CHECK (valid = 1))').run();
  await ensureSchema(db, initialPassword);
  await ensureSessions(db);
  await db.prepare('CREATE TABLE IF NOT EXISTS receipt_revision (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL)').run();
  await db.prepare('INSERT OR IGNORE INTO receipt_revision (id, revision) VALUES (1, 0)').run();
  for (const operation of ['INSERT', 'UPDATE', 'DELETE']) {
    await db.prepare(`CREATE TRIGGER IF NOT EXISTS receipt_revision_${operation.toLowerCase()} AFTER ${operation} ON receipts BEGIN UPDATE receipt_revision SET revision = revision + 1 WHERE id = 1; END`).run();
  }
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS receipt_request_results (userId TEXT NOT NULL, requestId TEXT NOT NULL, requestHash TEXT NOT NULL, result TEXT NOT NULL, createdAt INTEGER NOT NULL, PRIMARY KEY (userId, requestId))'
  ).run();
  await ensureReceiptItems(db);
  await db.prepare(DAILY_PROFITS_SQL).run();
  await ensureAnalysisTables(db);
  await ensureCategoryTables(db);
  initializedDatabases.add(db);
}

async function receiptRevision(db) {
  const { results } = await db.prepare('SELECT revision FROM receipt_revision WHERE id = 1').run();
  return Number(results[0].revision);
}

async function readReceipts(db, { userId, channel, granularity, period, prefix, prefixes, id, withItems = false } = {}) {
  const conditions = [];
  const parameters = [];
  for (const [column, value] of Object.entries({ userId, channel, granularity, period, id })) {
    if (value) {
      conditions.push(`${column} = ?`);
      parameters.push(value);
    }
  }
  if (prefix) {
    conditions.push('period >= ? AND period < ?');
    parameters.push(prefix, `${prefix}~`);
  }
  if (prefixes?.length) {
    conditions.push(`(${prefixes.map(() => '(period >= ? AND period < ?)').join(' OR ')})`);
    for (const item of prefixes) parameters.push(item, `${item}~`);
  }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  const columns = withItems
    ? 'receipts.*, EXISTS (SELECT 1 FROM receipt_items WHERE receipt_items.userId = receipts.userId AND receiptId = receipts.id AND voidedAt IS NULL) AS hasItems'
    : '*';
  const query = await db.prepare(`SELECT ${columns} FROM receipts${where} ORDER BY period DESC, updatedAt DESC, rowid ASC`)
    .bind(...parameters).run();
  const { results, meta } = query;
  if (meta?.duration >= 100 || (meta?.rows_read > 1000 && Math.random() < 0.1)) {
    console.info('台账查询指标', { durationMs: meta.duration, rowsRead: meta.rows_read, rowsReturned: results?.length });
  }
  return Array.isArray(results)
    ? results.map((item) => ({
        ...item,
        userId: normalizeUserId(item.userId) || DEFAULT_USER.id,
        entryMode: normalizeEntryMode(item.entryMode),
        remark: item.remark || '',
        attachmentStatus: normalizeAttachmentStatus(item.attachmentStatus),
        categoryId: item.categoryId || null
      }))
    : [];
}

async function writeReceipts(db, userId, previousReceipts, nextReceipts, expectedRevision, requestRecord, itemStatements = []) {
  const guardId = crypto.randomUUID();
  const previous = new Map(previousReceipts.map((item) => [item.id, item]));
  const next = new Map(nextReceipts.map((item) => [item.id, item]));
  const removed = previousReceipts.filter((item) => !next.has(item.id));
  const changed = nextReceipts.filter((item) => JSON.stringify(previous.get(item.id)) !== JSON.stringify(item));
  const statements = [
    db.prepare('INSERT INTO receipt_write_guards (id, valid) SELECT ?, CASE WHEN revision = ? THEN 1 ELSE 0 END FROM receipt_revision WHERE id = 1').bind(guardId, expectedRevision),
    ...itemStatements,
    ...removed.map((item) => db.prepare('DELETE FROM receipts WHERE userId = ? AND id = ?').bind(userId, item.id)),
    ...changed.map((item) => previous.has(item.id)
      ? db.prepare(
        `UPDATE receipts SET channel = ?, granularity = ?, period = ?, date = ?, amount = ?,
          people = ?, entryMode = ?, remark = ?, attachmentStatus = ?, categoryId = ?, updatedAt = ?
         WHERE userId = ? AND id = ?`
      ).bind(item.channel, item.granularity, item.period, item.date, item.amount, item.people,
        normalizeEntryMode(item.entryMode), item.remark || '', normalizeAttachmentStatus(item.attachmentStatus), item.categoryId || null,
        item.updatedAt, userId, item.id)
      : db.prepare(
      `INSERT INTO receipts
        (id, userId, channel, granularity, period, date, amount, people, entryMode, remark, attachmentStatus, categoryId, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(item.id, userId, item.channel, item.granularity, item.period, item.date, item.amount, item.people, normalizeEntryMode(item.entryMode), item.remark || '', normalizeAttachmentStatus(item.attachmentStatus), item.categoryId || null, item.createdAt, item.updatedAt)),
    ...(requestRecord ? [db.prepare(
      'INSERT INTO receipt_request_results (userId, requestId, requestHash, result, createdAt) VALUES (?, ?, ?, ?, ?)'
    ).bind(userId, requestRecord.id, requestRecord.hash, JSON.stringify(requestRecord.result), Date.now())] : []),
    db.prepare('DELETE FROM receipt_write_guards WHERE id = ?').bind(guardId)
  ];
  // D1 batch 在一个事务中执行；快照过期或任何一行失败均整体回滚。
  const startedAt = Date.now();
  const results = await db.batch(statements);
  const duration = Date.now() - startedAt;
  if (duration >= 1000 || Math.random() < 0.1) {
    console.info('台账写入指标', {
      durationMs: duration,
      rowsWritten: results.reduce((total, result) => total + (result.meta?.rows_written || 0), 0),
      statementCount: statements.length
    });
  }
}

async function storedRequest(db, userId, requestId, hash) {
  const { results } = await db.prepare(
    'SELECT requestHash, result FROM receipt_request_results WHERE userId = ? AND requestId = ?'
  ).bind(userId, requestId).run();
  const record = results[0];
  if (!record) return null;
  if (record.requestHash !== hash) return fail(409, '提交标识已用于其他操作，请重新提交');
  const result = JSON.parse(record.result);
  return json(result.data, result.message);
}

async function prepareRequest(db, userId, body, operation) {
  if (body.requestId === undefined) return {};
  if (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(body.requestId)) {
    return { response: fail(400, '提交标识格式不正确') };
  }
  const hash = await sha256(JSON.stringify([operation, body]));
  const response = await storedRequest(db, userId, body.requestId, hash);
  return { id: body.requestId, hash, response };
}

async function saveReceiptChanges(db, userId, previous, next, revision, requestRecord, data, message, itemStatements = []) {
  const record = requestRecord.id ? { ...requestRecord, result: { data, message } } : null;
  try {
    await writeReceipts(db, userId, previous, next, revision, record, itemStatements);
  } catch (error) {
    // 同一提交可能已经在另一个请求中完成，必须先核对已提交结果。
    if (record) {
      const response = await storedRequest(db, userId, record.id, record.hash);
      if (response) return response;
    }
    throw error;
  }
  return json(data, message);
}

async function readUsers(db, includeSecrets = false) {
  const { results } = await db.prepare('SELECT * FROM users ORDER BY role ASC, createdAt ASC').run();
  const users = Array.isArray(results) ? results : [];
  return includeSecrets ? users : users.map(sanitizeUser);
}

async function requireCurrentUser(db, request) {
  const user = await findSessionUser(db, request);
  return user ? { userId: user.id } : { response: fail(401, '请先登录') };
}

function attachDerivedMonthFlags(receipts) {
  const dayMonthSummaryMap = new Map();

  for (const item of receipts) {
    if (item.granularity !== 'day') continue;

    const key = monthKey(item.channel, item.period.slice(0, 7));
    const current = dayMonthSummaryMap.get(key) || { amount: 0, people: 0 };
    current.amount += Number(item.amount);
    current.people += Number(item.people);
    dayMonthSummaryMap.set(key, current);
  }

  return receipts.map((item) => {
    const key = monthKey(item.channel, item.period);
    const isOverridden = item.granularity === 'month' && dayMonthSummaryMap.has(key);
    const derivedMonth = dayMonthSummaryMap.get(key);
    return {
      ...item,
      isOverridden,
      effectiveAmount: isOverridden ? Math.round(derivedMonth.amount * 100) / 100 : null,
      effectivePeople: isOverridden ? derivedMonth.people : null
    };
  });
}

// 月记录视图可按需补全“只有日记录、没有月记录”的渠道月份，供小程序只读展示；默认不返回。
function buildDerivedMonthRows(receipts, { userId, channel, period, parentPeriod }) {
  const manualMonths = new Set(
    receipts
      .filter((item) => item.granularity === 'month'
        && (!channel || item.channel === channel)
        && (period ? item.period === period : true)
        && (parentPeriod ? getParentPeriod('month', item.period) === parentPeriod : true))
      .map((item) => monthKey(item.channel, item.period))
  );
  const inScope = (item) => {
    if (item.granularity !== 'day' || (channel && item.channel !== channel)) return false;
    const month = item.period.slice(0, 7);
    if (period) return month === period;
    if (parentPeriod) return month.slice(0, 4) === parentPeriod;
    return true;
  };
  const derived = new Map();

  for (const item of receipts) {
    if (!inScope(item)) continue;
    const month = item.period.slice(0, 7);
    const key = monthKey(item.channel, month);
    if (manualMonths.has(key)) continue;
    const current = derived.get(key) || {
      id: `derived-${item.channel}-${month}`,
      userId,
      channel: item.channel,
      granularity: 'month',
      period: month,
      date: `${month}-01`,
      amount: 0,
      people: 0,
      entryMode: 'manual',
      remark: '',
      attachmentStatus: 'none',
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      derivedFrom: 'day',
      isOverridden: false,
      effectiveAmount: null,
      effectivePeople: null
    };
    current.amount += Number(item.amount);
    current.people += Number(item.people);
    if (item.createdAt < current.createdAt) current.createdAt = item.createdAt;
    if (item.updatedAt > current.updatedAt) current.updatedAt = item.updatedAt;
    derived.set(key, current);
  }

  return [...derived.values()].map((item) => ({
    ...item,
    amount: Math.round(item.amount * 100) / 100
  }));
}

export async function handleHealth() {
  return json({ status: 'running' });
}

export async function handleUsersList(db, request) {
  const user = await findSessionUser(db, request);
  if (!user) return fail(401, '请先登录');
  if (user.role !== 'admin') return fail(403, '仅管理员可以查看用户列表');
  return json(await readUsers(db));
}

export async function handleUsersMe(db, request) {
  const user = await findSessionUser(db, request);
  return user ? json(user) : fail(401, '请先登录');
}

export async function handleUsersUpdateStoreName(db, request) {
  const user = await findSessionUser(db, request);
  if (!user) return fail(401, '请先登录');

  const body = await request.json().catch(() => null);
  const storeName = normalizeStoreName(body?.storeName);
  if (storeName === null) return fail(400, `请输入最多 ${MAX_STORE_NAME_LENGTH} 字的单行商店名称`);

  const updatedAt = new Date().toISOString();
  const result = await db.prepare('UPDATE users SET storeName = ?, updatedAt = ? WHERE id = ?')
    .bind(storeName, updatedAt, user.id)
    .run();
  if (result.meta?.changes === 0) return fail(401, '请先登录');
  return json({ ...user, storeName, updatedAt }, '商店名称已保存');
}

export async function handleUsersLogout(db, request) {
  await revokeSession(db, request);
  return json();
}

export async function handleUsersLogin(db, request) {
  const body = await request.json().catch(() => null);
  const account = String(body?.account || body?.userId || '').trim();
  const password = normalizePassword(body?.password);
  if (!account || !password) return fail(400, '请输入账号和密码');

  const user = findUserByAccount(await readUsers(db, true), account);
  if (!user || (user.id === DEFAULT_USER.id && password === DEFAULT_PASSWORD)) return fail(401, '账号或密码不正确');

  const expected = await hashPassword(password, user.passwordSalt || '');
  if (!user.passwordHash || expected.passwordHash !== user.passwordHash) {
    return fail(401, '账号或密码不正确');
  }

  return json({ ...sanitizeUser(user), ...await issueSession(db, user.id) }, '登录成功');
}

export async function handleUsersCreate(db, request) {
  const body = await request.json().catch(() => null);
  const name = normalizeUserName(body?.name);
  const id = normalizeUserId(body?.id) || `user-${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const password = normalizePassword(body?.password);

  if (!name) return fail(400, '用户名称不能为空');
  if (isReservedAdminAccount(id, name)) return fail(400, '该账号名称为系统保留');
  if (password.length < 6) return fail(400, '密码至少 6 位');

  const users = await readUsers(db);
  if (users.some((item) => item.id === id || item.name === name)) return fail(409, '用户已存在');

  const now = new Date().toISOString();
  const passwordFields = await hashPassword(password);
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO users (id, name, role, passwordHash, passwordSalt, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, name, 'user', passwordFields.passwordHash, passwordFields.passwordSalt, now, now)
    .run();

  if (result.meta?.changes === 0) return fail(409, '用户已存在');

  return json({ id, name, role: 'user', storeName: '', createdAt: now, updatedAt: now }, '新增成功');
}

function nextMonthPeriod(period) {
  const [year, month] = period.split('-').map(Number);
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

// 台账卡片只按逐笔毛利汇总：日记录按 receiptId，月记录按渠道与月份；
// 两次聚合查询覆盖整页记录，撤销与未填毛利的逐笔均不参与。
async function attachItemProfits(db, userId, receipts) {
  const dayIds = receipts.filter((item) => item.granularity === 'day').map((item) => item.id);
  const monthRows = receipts.filter((item) => item.granularity === 'month');
  const dayProfits = new Map();
  const monthProfits = new Map();

  for (let start = 0; start < dayIds.length; start += 50) {
    const ids = dayIds.slice(start, start + 50);
    const { results } = await db.prepare(
      `SELECT receiptId, SUM(profitCents) AS profitCents FROM receipt_items
       WHERE userId = ? AND voidedAt IS NULL AND profitCents IS NOT NULL
         AND receiptId IN (${ids.map(() => '?').join(',')})
       GROUP BY receiptId`
    ).bind(userId, ...ids).run();
    for (const row of results || []) dayProfits.set(row.receiptId, Number(row.profitCents));
  }

  if (monthRows.length) {
    const periods = monthRows.map((item) => item.period).sort();
    const { results } = await db.prepare(
      `SELECT r.channel AS channel, substr(i.period, 1, 7) AS month, SUM(i.profitCents) AS profitCents
       FROM receipt_items i
       JOIN receipts r ON r.userId = i.userId AND r.id = i.receiptId
       WHERE i.userId = ? AND i.voidedAt IS NULL AND i.profitCents IS NOT NULL
         AND i.period >= ? AND i.period < ?
       GROUP BY r.channel, month`
    ).bind(userId, `${periods[0]}-01`, `${nextMonthPeriod(periods[periods.length - 1])}-01`).run();
    for (const row of results || []) monthProfits.set(monthKey(row.channel, row.month), Number(row.profitCents));
  }

  return receipts.map((item) => ({
    ...item,
    itemProfitCents: item.granularity === 'day'
      ? dayProfits.get(item.id) ?? null
      : monthProfits.get(monthKey(item.channel, item.period)) ?? null
  }));
}

export async function handleList(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const userId = auth.userId;
  const granularity = url.searchParams.get('granularity')
    ? normalizeGranularity(url.searchParams.get('granularity'), ENTRY_GRANULARITIES)
    : null;
  const channel = url.searchParams.get('channel') ? normalizeChannel(url.searchParams.get('channel')) : null;
  const period = granularity && url.searchParams.get('period') ? normalizePeriod(granularity, url.searchParams.get('period')) : null;
  const parentPeriod = url.searchParams.get('parentPeriod') || '';

  if (url.searchParams.has('granularity') && !granularity) return fail(400, '录入台账仅支持 month 或 day');
  if (url.searchParams.has('channel') && !channel) return fail(400, '渠道必须为 wechat、alipay、cash 或 other');
  if (url.searchParams.has('period') && !period) return fail(400, '日期格式与粒度不匹配');
  if (granularity && !validateParentPeriod(granularity, parentPeriod)) return fail(400, '父级日期格式不正确');

  const includeDerived = granularity === 'month' && url.searchParams.get('includeDerived') === '1';
  const receipts = await readReceipts(db, {
    userId,
    channel,
    granularity: granularity === 'day' ? 'day' : null,
    period: granularity === 'day' ? period : null,
    prefix: granularity === 'month' && period ? period : parentPeriod,
    withItems: granularity !== 'month'
  });
  const result = attachDerivedMonthFlags(receipts)
    .filter((item) => (granularity ? item.granularity === granularity : true))
    .filter((item) => (period ? item.period === period : true))
    .filter((item) => (parentPeriod ? getParentPeriod(item.granularity, item.period) === parentPeriod : true))
    .filter((item) => (channel ? item.channel === channel : true));
  if (includeDerived) {
    result.push(...buildDerivedMonthRows(receipts, { userId, channel, period, parentPeriod }));
  }
  result.sort((left, right) => right.period.localeCompare(left.period) || right.updatedAt.localeCompare(left.updatedAt));

  return json(await attachItemProfits(db, userId, result));
}

export async function handleSingle(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const userId = auth.userId;
  const granularity = normalizeGranularity(url.searchParams.get('granularity'), ENTRY_GRANULARITIES);
  const channel = normalizeChannel(url.searchParams.get('channel'));
  const period = normalizePeriod(granularity, url.searchParams.get('period'));

  if (!granularity) return fail(400, '录入台账仅支持 month 或 day');
  if (!channel) return fail(400, '渠道必须为 wechat、alipay、cash 或 other');
  if (!period) return fail(400, '日期格式与粒度不匹配');

  const receipts = await readReceipts(db, { userId, granularity, channel, period });
  const result = receipts
    .filter((item) => item.granularity === granularity)
    .filter((item) => item.channel === channel)
    .filter((item) => item.period === period)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  return json(result);
}

export async function handleSummary(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const userId = auth.userId;
  const dimension = normalizeGranularity(url.searchParams.get('dimension') || 'month');
  const period = url.searchParams.get('period') ? normalizePeriod(dimension, url.searchParams.get('period')) : null;

  if (!dimension) return fail(400, '统计粒度必须为 year、month 或 day');
  if (url.searchParams.has('period') && !period) return fail(400, '日期格式与粒度不匹配');

  const receipts = await readReceipts(db, {
    userId,
    granularity: dimension === 'day' ? 'day' : null,
    period: dimension === 'day' ? period : null,
    prefix: dimension !== 'day' ? period : null
  });
  const records = getRecordsForDimension(receipts, dimension);
  const scoped = records.filter((item) => (period ? item.period === period : true));

  return json({
    dimension,
    period: period || 'all',
    summary: summarizeReceipts(scoped)
  });
}

export async function handleTrend(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const url = new URL(request.url);
  const userId = auth.userId;
  const dimension = normalizeGranularity(url.searchParams.get('dimension') || 'month');
  const parentPeriod = url.searchParams.get('parentPeriod') || '';
  const parentPeriods = url.searchParams.has('parentPeriods')
    ? url.searchParams.get('parentPeriods').split(',')
    : null;

  if (!dimension) return fail(400, '统计粒度必须为 year、month 或 day');
  if (!validateParentPeriod(dimension, parentPeriod)) return fail(400, '父级日期格式不正确');
  if (parentPeriods && (dimension !== 'day' || parentPeriod || parentPeriods.length > 32
    || parentPeriods.some((item) => !PERIOD_PATTERNS.month.test(item)))) {
    return fail(400, '日期范围格式不正确');
  }

  const receipts = await readReceipts(db, {
    userId,
    granularity: dimension === 'day' ? 'day' : null,
    prefix: dimension === 'year' ? null : parentPeriod,
    prefixes: parentPeriods
  });
  const records = getRecordsForDimension(receipts, dimension).filter((item) =>
    parentPeriod ? getParentPeriod(dimension, item.period) === parentPeriod
      : parentPeriods ? parentPeriods.includes(getParentPeriod(dimension, item.period)) : true
  );

  return json(buildTrend(records, dimension));
}

// 批量趋势：一次鉴权、一次读取，返回与 queries 顺序对应的多份趋势结果。
// 当所有查询都是带父级限定的 day 粒度时，把 prefixes 与 granularity 下推到 SQL；
// 只要含 month/year 或无父级的查询，就读取该用户全量后按各查询条件分派。
export async function handleTrends(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const queries = body?.queries;
  if (!Array.isArray(queries) || queries.length === 0) return fail(400, '趋势查询列表不能为空');
  if (queries.length > 64) return fail(400, '单次趋势查询数量过多');

  const normalized = [];
  for (const query of queries) {
    const dimension = normalizeGranularity(query?.dimension || 'month');
    const parentPeriod = query?.parentPeriod || '';
    const parentPeriods = query?.parentPeriods;
    if (!dimension) return fail(400, '统计粒度必须为 year、month 或 day');
    if (!validateParentPeriod(dimension, parentPeriod)) return fail(400, '父级日期格式不正确');
    if (parentPeriods !== undefined && (dimension !== 'day' || parentPeriod || !Array.isArray(parentPeriods)
      || parentPeriods.length > 32 || parentPeriods.some((item) => !PERIOD_PATTERNS.month.test(item)))) {
      return fail(400, '日期范围格式不正确');
    }
    normalized.push({ dimension, parentPeriod, parentPeriods: parentPeriods || null });
  }

  const allDayScoped = normalized.every((query) => query.dimension === 'day' && (query.parentPeriod || query.parentPeriods));
  const prefixes = allDayScoped
    ? [...new Set(normalized.flatMap((query) => query.parentPeriod ? [query.parentPeriod] : query.parentPeriods))]
    : null;
  const receipts = await readReceipts(db, {
    userId: auth.userId,
    granularity: allDayScoped ? 'day' : null,
    prefixes
  });

  const results = normalized.map(({ dimension, parentPeriod, parentPeriods }) => {
    const records = getRecordsForDimension(receipts, dimension).filter((item) =>
      parentPeriod ? getParentPeriod(dimension, item.period) === parentPeriod
        : parentPeriods ? parentPeriods.includes(getParentPeriod(dimension, item.period)) : true
    );
    return buildTrend(records, dimension);
  });
  return json(results);
}

export async function handleCreate(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const userId = auth.userId;
  const body = await request.json().catch(() => null);
  const { errors, value } = validateEntryPayload(body || {});
  if (errors.length) return fail(400, errors.join('；'));
  const category = await resolveCategoryForWrite(db, userId, body?.categoryId);
  if (category.error) return fail(400, category.error);
  value.categoryId = category.provided ? category.categoryId : undefined;

  const submission = await prepareRequest(db, userId, body, 'create');
  if (submission.response) return submission.response;
  const expectedRevision = await receiptRevision(db);
  const receipts = await readReceipts(db, { userId, channel: value.channel, prefix: value.period.slice(0, 7), withItems: true });
  if (value.granularity === 'month' && hasDayDataForMonth(receipts, value.channel, value.period)) {
    return fail(409, '该月已有日数据，月统计将自动汇总日数据，不支持再录入月数据');
  }

  const duplicated = receipts.find(
    (item) =>
      item.channel === value.channel &&
      item.granularity === value.granularity &&
      item.period === value.period
  );
  if (duplicated) {
    if (duplicated.hasItems) return fail(409, ITEM_PROTECTION_MESSAGE);
    const appended = appendToReceipt(duplicated, value, body);
    if (appended.error) return fail(409, appended.error);
    const nextReceipts = receipts.map((item) => item.id === duplicated.id ? appended.value : item);
    const recent = recentCategoryStatement(db, userId, appended.value.categoryId, appended.value.updatedAt);
    return saveReceiptChanges(db, userId, receipts, nextReceipts, expectedRevision, submission, appended.value, '已确认累计收款',
      recent ? [recent] : []);
  }

  if (body.appendToExisting === true) return fail(409, '原记录已删除或日期渠道已变化，请重新核对');

  const now = new Date().toISOString();
  const receipt = {
    id: crypto.randomUUID().replace(/-/g, '').slice(0, 10),
    userId,
    ...value,
    categoryId: value.categoryId || null,
    createdAt: now,
    updatedAt: now
  };

  const recent = recentCategoryStatement(db, userId, receipt.categoryId, receipt.updatedAt);
  return saveReceiptChanges(db, userId, receipts, [...receipts, receipt], expectedRevision, submission, receipt, '新增成功',
    recent ? [recent] : []);
}

export async function handleImport(db, request) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const userId = auth.userId;
  const body = await request.json().catch(() => null);
  const { errors, values } = validateImportPayload(body || {});
  if (errors.length) return fail(400, errors.join('；'));
  const submission = body.preview === true ? {} : await prepareRequest(db, userId, body, 'import');
  if (submission.response) return submission.response;
  const expectedRevision = await receiptRevision(db);
  const receipts = await readReceipts(db, { userId, withItems: true });
  const plan = buildImportPlan(values, receipts);
  const previewToken = await importPreviewToken(userId, values, receipts);
  if (body.preview === true) return json({ ...plan, previewToken }, '核对完成，尚未写入');
  if (plan.blocked) return fail(409, '存在受保护的逐笔汇总、文件重复或日/月冲突，请检查预览');
  if (body.previewToken !== previewToken) return fail(409, '台账或导入内容已变化，请重新核对后再确认');
  if (plan.needsConfirmation && body.confirmed !== true) return fail(409, '存在同周期同渠道冲突或月汇总口径变化，请明确确认后再导入');
  const nextReceipts = applyImportPlan(values, receipts, plan, userId, () => crypto.randomUUID().replace(/-/g, '').slice(0, 10), new Date().toISOString());
  const result = { created: plan.counts.new, updated: plan.counts.conflict, skipped: plan.counts.duplicate, total: values.length };
  if (plan.counts.new + plan.counts.conflict > 0 || submission.id) {
    return saveReceiptChanges(db, userId, receipts, nextReceipts, expectedRevision, submission, result, '导入成功');
  }
  return json(result, '导入成功');
}

export async function handleUpdate(db, request, id) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const userId = auth.userId;
  const body = await request.json().catch(() => null);
  const { errors, value } = validateEntryPayload(body || {});
  if (errors.length) return fail(400, errors.join('；'));
  const category = await resolveCategoryForWrite(db, userId, body?.categoryId);
  if (category.error) return fail(400, category.error);

  const submission = await prepareRequest(db, userId, body, `update:${id}`);
  if (submission.response) return submission.response;
  const expectedRevision = await receiptRevision(db);
  const [existing] = await readReceipts(db, { userId, id, withItems: true });
  if (!existing) return fail(404, '数据不存在');
  if (existing.hasItems) return fail(409, ITEM_PROTECTION_MESSAGE);
  const related = await readReceipts(db, { userId, channel: value.channel, prefix: value.period.slice(0, 7) });
  const receipts = related.some((item) => item.id === id) ? related : [...related, existing];
  const index = receipts.findIndex((item) => item.id === id);
  if (index === -1) return fail(404, '数据不存在');
  if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== receipts[index].updatedAt) {
    return fail(409, '记录已更新，请重新核对');
  }

  const duplicated = receipts.find(
    (item) =>
      item.id !== id &&
      item.channel === value.channel &&
      item.granularity === value.granularity &&
      item.period === value.period
  );
  if (duplicated) return fail(409, '相同渠道与周期的数据已存在，请直接编辑原记录');

  if (value.granularity === 'month' && hasDayDataForMonth(receipts, value.channel, value.period, id)) {
    return fail(409, '该月已有日数据，月统计将自动汇总日数据，不支持再录入月数据');
  }

  const updated = {
    ...receipts[index],
    ...value,
    categoryId: category.provided ? category.categoryId : (receipts[index].categoryId || null),
    updatedAt: nextReceiptUpdatedAt(receipts[index].updatedAt)
  };

  const nextReceipts = receipts.map((item) => item.id === id ? updated : item);
  const recent = recentCategoryStatement(db, userId, updated.categoryId, updated.updatedAt);
  return saveReceiptChanges(db, userId, receipts, nextReceipts, expectedRevision, submission, updated, '修改成功',
    recent ? [recent] : []);
}

export async function handleDelete(db, request, id) {
  const auth = await requireCurrentUser(db, request);
  if (auth.response) return auth.response;
  const userId = auth.userId;
  const expectedRevision = await receiptRevision(db);
  const receipts = await readReceipts(db, { userId, id, withItems: true });
  if (receipts[0]?.hasItems) return fail(409, ITEM_PROTECTION_MESSAGE);
  const nextReceipts = receipts.filter((item) => item.id !== id);
  if (nextReceipts.length === receipts.length) return fail(404, '数据不存在');

  await writeReceipts(db, userId, receipts, nextReceipts, expectedRevision, null);
  return json({ id }, '删除成功');
}

function itemMoney(value) {
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) && Math.abs(cents) <= 99999999999 ? cents : null;
}

async function readItemTotals(db, userId, receiptId) {
  const { results } = await db.prepare(
    'SELECT COUNT(*) AS count, COALESCE(SUM(amountCents), 0) AS amountCents FROM receipt_items WHERE userId = ? AND receiptId = ? AND voidedAt IS NULL'
  ).bind(userId, receiptId).run();
  return results[0];
}

const MAX_ITEM_PAGE_SIZE = 50;

function readPageInteger(params, key, fallback) {
  const values = params.getAll(key);
  if (!values.length) return fallback;
  if (values.length > 1 || !/^\d+$/.test(values[0])) return null;
  const value = Number(values[0]);
  return Number.isSafeInteger(value) ? value : null;
}

export async function handleReceiptItemsRead(db, request) {
  const { userId, response } = await requireCurrentUser(db, request);
  if (response) return response;
  const params = new URL(request.url).searchParams;
  const receiptId = params.get('receiptId');
  if (receiptId) {
    const offset = readPageInteger(params, 'offset', 0);
    const limit = readPageInteger(params, 'limit', MAX_ITEM_PAGE_SIZE);
    if (offset === null || limit === null || limit < 1 || limit > MAX_ITEM_PAGE_SIZE) {
      return fail(400, '分页参数不正确');
    }
    const [receipt] = await readReceipts(db, { userId, id: receiptId, granularity: 'day' });
    if (!receipt) return fail(404, '日汇总不存在');
    const { results } = await db.prepare(
      `SELECT i.id, i.productName, i.amountCents, i.profitCents, i.categoryId,
        c.name AS categoryName, c.iconKey AS categoryIconKey, i.createdAt
       FROM receipt_items i
       LEFT JOIN product_categories c ON c.userId = i.userId AND c.id = i.categoryId
       WHERE i.userId = ? AND i.receiptId = ? AND i.voidedAt IS NULL
       ORDER BY i.createdAt DESC, i.id DESC LIMIT ? OFFSET ?`
    ).bind(userId, receiptId, limit + 1, offset).run();
    return json({ items: results.slice(0, limit), hasMore: results.length > limit });
  }

  const from = normalizePeriod('day', params.get('from'));
  const to = normalizePeriod('day', params.get('to'));
  const today = normalizePeriod('day', params.get('today'));
  if (!from || !to || !today || from > today || today > to || Number(to.slice(0, 4)) - Number(from.slice(0, 4)) > 40) {
    return fail(400, '毛利统计日期范围不正确');
  }
  // 每天只选一种毛利来源。全店日毛利使用各渠道日汇总，零笔数也允许登记。
  const { results } = await db.prepare(`
    SELECT d.period, 'daily' AS source, d.profitCents,
      COALESCE(SUM(r.people), 0) AS covered,
      COALESCE(SUM(CAST(ROUND(r.amount * 100) AS INTEGER)), 0) AS coveredAmountCents
    FROM daily_profits d
    LEFT JOIN receipts r ON r.userId = d.userId AND r.period = d.period AND r.granularity = 'day'
    WHERE d.userId = ? AND d.period BETWEEN ? AND ?
    GROUP BY d.period, d.profitCents
    UNION ALL
    SELECT i.period, 'items' AS source, SUM(i.profitCents), COUNT(*), SUM(i.amountCents)
    FROM receipt_items i
    WHERE i.userId = ? AND i.period BETWEEN ? AND ? AND i.voidedAt IS NULL AND i.profitCents IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM daily_profits d WHERE d.userId = i.userId AND d.period = i.period)
    GROUP BY i.period
    ORDER BY 1
  `).bind(userId, from, to, userId, from, to).run();
  const month = today.slice(0, 7);
  const receipts = await readReceipts(db, { userId, prefix: month });
  const toDate = receipts.filter((row) => row.granularity === 'month' || row.period <= today);
  return json({
    days: results,
    todayPeople: summarizeReceipts(toDate.filter((row) => row.period === today)).total.people,
    monthPeople: summarizeReceipts(buildEffectiveMonthRecords(toDate)).total.people
  });
}

async function addReceiptItem(db, userId, body, submission, revision) {
  const channel = normalizeChannel(body.channel);
  const period = normalizePeriod('day', body.period);
  const amountCents = itemMoney(body.amount);
  const profitCents = body.profit == null || body.profit === '' ? null : itemMoney(body.profit);
  const productName = typeof body.productName === 'string' ? body.productName.trim() : '';
  if (!channel || !period) return fail(400, '请选择有效的日期和收款渠道');
  if (!(amountCents > 0)) return fail(400, '收款金额须大于 0，最多两位小数');
  if (body.profit != null && body.profit !== '' && profitCents === null) return fail(400, '毛利金额格式不正确');
  if (productName.length > 60) return fail(400, '商品名最多 60 字');
  const category = await resolveCategoryForWrite(db, userId, body.categoryId);
  if (category.error) return fail(400, category.error);
  const categoryId = category.categoryId || null;

  const month = period.slice(0, 7);
  const related = await readReceipts(db, { userId, channel, prefix: month });
  if (related.some((row) => row.granularity === 'month') && !hasDayDataForMonth(related, channel, month)) {
    return fail(409, '该渠道本月只有月汇总，请先核对月账并补齐日记录');
  }
  const existing = related.find((row) => row.granularity === 'day' && row.period === period);
  const now = new Date().toISOString();
  const receipt = existing
    ? { ...existing, amount: (Math.round(existing.amount * 100) + amountCents) / 100, people: existing.people + 1, categoryId: null, updatedAt: nextReceiptUpdatedAt(existing.updatedAt) }
    : { id: crypto.randomUUID(), userId, granularity: 'day', channel, period, date: period, amount: amountCents / 100, people: 1, categoryId: null, createdAt: now, updatedAt: now };
  const item = { id: crypto.randomUUID(), receiptId: receipt.id, period, channel, productName, amountCents, profitCents, categoryId, createdAt: now };
  const insert = db.prepare(
    'INSERT INTO receipt_items (id, userId, receiptId, period, productName, amountCents, profitCents, categoryId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(item.id, userId, item.receiptId, period, productName, amountCents, profitCents, categoryId, now);
  const recent = recentCategoryStatement(db, userId, categoryId, now);
  return saveReceiptChanges(db, userId, existing ? [existing] : [], [receipt], revision, submission, item, '已记一笔',
    [insert, ...(recent ? [recent] : [])]);
}

async function undoReceiptItem(db, userId, body, submission, revision) {
  if (typeof body.id !== 'string') return fail(400, '缺少逐笔记录标识');
  const { results: [item] } = await db.prepare(
    'SELECT * FROM receipt_items WHERE id = ? AND userId = ?'
  ).bind(body.id, userId).run();
  if (!item) return fail(404, '逐笔记录不存在');
  if (item.voidedAt) return json({ id: item.id }, '已撤销');
  const [receipt] = await readReceipts(db, { userId, id: item.receiptId, granularity: 'day' });
  if (!receipt) return fail(409, '日汇总已变化，请重新核对');
  const remainingCents = Math.round(receipt.amount * 100) - item.amountCents;
  const remainingPeople = receipt.people - 1;
  if (remainingCents < 0 || remainingPeople < 0) return fail(409, '日汇总低于明细，请重新核对');
  const next = { ...receipt, amount: remainingCents / 100, people: remainingPeople, updatedAt: nextReceiptUpdatedAt(receipt.updatedAt) };
  const markVoided = db.prepare('UPDATE receipt_items SET voidedAt = ? WHERE userId = ? AND id = ?')
    .bind(new Date().toISOString(), userId, item.id);
  return saveReceiptChanges(db, userId, [receipt], remainingCents || remainingPeople ? [next] : [], revision, submission,
    { id: item.id }, '已撤销', [markVoided]);
}

async function updateReceiptItem(db, userId, body, submission, revision) {
  if (typeof body.id !== 'string' || !body.id) return fail(400, '缺少逐笔记录标识');
  const channel = normalizeChannel(body.channel);
  const amountCents = itemMoney(body.amount);
  const profitCents = body.profit == null || body.profit === '' ? null : itemMoney(body.profit);
  const productName = typeof body.productName === 'string' ? body.productName.trim() : '';
  if (!channel) return fail(400, '请选择有效的收款渠道');
  if (!(amountCents > 0)) return fail(400, '收款金额须大于 0，最多两位小数');
  if (body.profit != null && body.profit !== '' && profitCents === null) return fail(400, '毛利金额格式不正确');
  if (productName.length > 60) return fail(400, '商品名最多 60 字');
  const category = await resolveCategoryForWrite(db, userId, body.categoryId);
  if (category.error) return fail(400, category.error);

  const { results: [item] } = await db.prepare(
    'SELECT * FROM receipt_items WHERE id = ? AND userId = ?'
  ).bind(body.id, userId).run();
  if (!item) return fail(404, '逐笔记录不存在');
  if (item.voidedAt) return fail(409, '该笔记录已撤销，请刷新后重试');

  const [source] = await readReceipts(db, { userId, id: item.receiptId, granularity: 'day' });
  if (!source) return fail(409, '日汇总已变化，请重新核对');
  if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== source.updatedAt) {
    return fail(409, '日汇总已更新，请刷新后重试');
  }

  const now = new Date().toISOString();
  const updatedAt = nextReceiptUpdatedAt(source.updatedAt);
  const categoryId = category.provided ? category.categoryId : (item.categoryId || null);
  const recent = recentCategoryStatement(db, userId, categoryId, now);
  const itemView = (receiptId) => ({
    id: item.id, receiptId, period: item.period, channel, productName, amountCents, profitCents, categoryId, createdAt: item.createdAt
  });

  if (channel === source.channel) {
    const nextAmountCents = Math.round(source.amount * 100) - item.amountCents + amountCents;
    if (nextAmountCents < 0) return fail(409, '日汇总低于明细，请重新核对');
    const next = { ...source, amount: nextAmountCents / 100, categoryId: null, updatedAt };
    const update = db.prepare(
      'UPDATE receipt_items SET productName = ?, amountCents = ?, profitCents = ?, categoryId = ? WHERE userId = ? AND id = ? AND voidedAt IS NULL'
    ).bind(productName, amountCents, profitCents, categoryId, userId, item.id);
    return saveReceiptChanges(db, userId, [source], [next], revision, submission,
      itemView(source.id), '已修改', [update, ...(recent ? [recent] : [])]);
  }

  const remainingCents = Math.round(source.amount * 100) - item.amountCents;
  const remainingPeople = source.people - 1;
  if (remainingCents < 0 || remainingPeople < 0) return fail(409, '日汇总低于明细，请重新核对');
  const month = item.period.slice(0, 7);
  const related = await readReceipts(db, { userId, channel, prefix: month });
  if (related.some((row) => row.granularity === 'month') && !hasDayDataForMonth(related, channel, month)) {
    return fail(400, '该渠道本月只有月汇总，请先核对月账并补齐日记录');
  }
  const target = related.find((row) => row.granularity === 'day' && row.period === item.period);
  const targetReceipt = target
    ? {
        ...target,
        amount: (Math.round(target.amount * 100) + amountCents) / 100,
        people: target.people + 1,
        categoryId: null,
        updatedAt: nextReceiptUpdatedAt(target.updatedAt)
      }
    : {
        id: crypto.randomUUID(), userId, channel, granularity: 'day', period: item.period, date: item.period,
        amount: amountCents / 100, people: 1, entryMode: 'manual', remark: '', attachmentStatus: 'none',
        categoryId: null,
        createdAt: now, updatedAt: now
      };
  const sourceNext = remainingCents || remainingPeople
    ? { ...source, amount: remainingCents / 100, people: remainingPeople, categoryId: null, updatedAt }
    : null;
  const move = db.prepare(
    'UPDATE receipt_items SET receiptId = ?, productName = ?, amountCents = ?, profitCents = ?, categoryId = ? WHERE userId = ? AND id = ? AND voidedAt IS NULL'
  ).bind(targetReceipt.id, productName, amountCents, profitCents, categoryId, userId, item.id);
  const previous = target ? [source, target] : [source];
  const next = sourceNext ? [sourceNext, targetReceipt] : [targetReceipt];
  return saveReceiptChanges(db, userId, previous, next, revision, submission,
    itemView(targetReceipt.id), '已修改', [move, ...(recent ? [recent] : [])]);
}

async function reconcileReceiptItems(db, userId, body, submission, revision) {
  const amountCents = itemMoney(body.amount);
  const people = body.people;
  if (amountCents === null || amountCents < 0 || !Number.isSafeInteger(people) || people < 0) {
    return fail(400, '请输入有效的全天金额与笔数');
  }
  if (typeof body.id !== 'string') return fail(400, '缺少日汇总标识');
  const [receipt] = await readReceipts(db, { userId, id: body.id, granularity: 'day' });
  if (!receipt) return fail(404, '日汇总不存在');
  if (receipt.updatedAt !== body.expectedUpdatedAt) return fail(409, '日汇总已更新，请刷新后核对');
  const totals = await readItemTotals(db, userId, receipt.id);
  if (amountCents < totals.amountCents || people < totals.count) return fail(400, '全天金额和笔数不能低于已记明细，请先撤销错记的记录');
  const next = { ...receipt, amount: amountCents / 100, people, updatedAt: nextReceiptUpdatedAt(receipt.updatedAt) };
  return saveReceiptChanges(db, userId, [receipt], amountCents || people ? [next] : [], revision, submission, next, '已核对全天总额');
}

export async function handleReceiptItemsWrite(db, request) {
  const { userId, response } = await requireCurrentUser(db, request);
  if (response) return response;
  const body = await request.json().catch(() => null);
  const actions = { add: addReceiptItem, undo: undoReceiptItem, update: updateReceiptItem, reconcile: reconcileReceiptItems };
  if (!body || !Object.hasOwn(actions, body.action) || !body.requestId) return fail(400, '无效的逐笔操作或提交标识');
  const submission = await prepareRequest(db, userId, body, 'item-' + body.action);
  if (submission.response) return submission.response;
  // 并发追加或撤销可在新快照上重算。核对总额依赖人工看到的版本。
  for (let attempt = 0; ; attempt += 1) {
    const revision = await receiptRevision(db);
    try {
      return await actions[body.action](db, userId, body, submission, revision);
    } catch (error) {
      if (attempt >= 2 || body.action === 'reconcile' || !String(error?.message).includes('CHECK constraint failed')) throw error;
    }
  }
}

function profitPeriod(value) {
  const day = normalizePeriod('day', value);
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  return day && day >= '2020-01-01' && day <= today ? day : null;
}

export async function handleDailyProfitRead(db, request) {
  const { userId, response } = await requireCurrentUser(db, request);
  if (response) return response;
  const period = profitPeriod(new URL(request.url).searchParams.get('period'));
  if (!period) return fail(400, '请选择 2020 年至今天的有效日期');
  const { results: [record] } = await db.prepare(`
    SELECT
      (SELECT COALESCE(SUM(CAST(ROUND(amount * 100) AS INTEGER)), 0) FROM receipts
        WHERE userId = ? AND period = ? AND granularity = 'day') AS amountCents,
      (SELECT SUM(profitCents) FROM receipt_items
        WHERE userId = ? AND period = ? AND voidedAt IS NULL) AS itemProfitCents,
      d.profitCents, d.updatedAt
    FROM (SELECT 1) LEFT JOIN daily_profits d ON d.userId = ? AND d.period = ?
  `).bind(userId, period, userId, period, userId, period).run();
  return json({ period, ...record });
}

export async function handleDailyProfitWrite(db, request) {
  const { userId, response } = await requireCurrentUser(db, request);
  if (response) return response;
  const body = await request.json().catch(() => null);
  const period = profitPeriod(body?.period);
  if (!period || !body.requestId || !['save', 'clear'].includes(body.action)) return fail(400, '无效的日毛利提交');
  const clear = body.action === 'clear';
  const profitCents = clear ? null : itemMoney(body.profit);
  if (!clear && profitCents === null) return fail(400, '请输入有效的毛利金额，最多两位小数');
  const submission = await prepareRequest(db, userId, body, 'daily-profit');
  if (submission.response) return submission.response;

  const revision = await receiptRevision(db);
  const { results: [existing] } = await db.prepare(
    'SELECT updatedAt FROM daily_profits WHERE userId = ? AND period = ?'
  ).bind(userId, period).run();
  if ((existing?.updatedAt ?? null) !== body.expectedUpdatedAt || (clear && !existing)) {
    return await storedRequest(db, userId, submission.id, submission.hash)
      ?? fail(409, '全店毛利已变化，请重新加载后核对');
  }

  const updatedAt = clear ? null : existing ? nextReceiptUpdatedAt(existing.updatedAt) : new Date().toISOString();
  const statement = clear
    ? db.prepare('DELETE FROM daily_profits WHERE userId = ? AND period = ?').bind(userId, period)
    : db.prepare(`INSERT INTO daily_profits (userId, period, profitCents, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(userId, period) DO UPDATE SET
        profitCents = excluded.profitCents, updatedAt = excluded.updatedAt`)
      .bind(userId, period, profitCents, updatedAt, updatedAt);
  // 日毛利独立于 receipts，显式更新共享版本，让同一快照的并发写入整体回滚。
  return saveReceiptChanges(db, userId, [], [], revision, submission,
    { period, profitCents, updatedAt }, clear ? '已清除全店毛利' : '已保存全店毛利',
    [statement, db.prepare('UPDATE receipt_revision SET revision = revision + 1 WHERE id = 1')]);
}

// 经营分析的补录草稿不写入正式台账。确认后一次提交，原月记录留作核对。
export async function handleMonthBackfill(db, request) {
  const { userId, response } = await requireCurrentUser(db, request);
  if (response) return response;
  const body = await request.json().catch(() => null);
  const month = normalizePeriod('month', body?.month);
  const channel = normalizeChannel(body?.channel);
  if (!month || !channel || !Array.isArray(body.days) || !body.days.length || body.days.length > 31
      || !body.requestId || body.confirmed !== true) return fail(400, '请确认补录的月份、渠道和日明细');
  const submission = await prepareRequest(db, userId, body, 'backfill');
  if (submission.response) return submission.response;
  const revision = await receiptRevision(db);
  const original = await readReceipts(db, { userId, channel, prefix: month });
  const source = original.find((row) => row.granularity === 'month');
  if (!source || original.some((row) => row.granularity === 'day')
      || Math.round(source.amount * 100) !== body.originalCents || source.people !== body.originalPeople) {
    return fail(409, '原月汇总已变化或已有日明细，请刷新后核对');
  }
  const dates = new Set();
  const rows = [];
  const now = new Date().toISOString();
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  let cents = 0;
  let people = 0;
  for (const day of body.days) {
    if (!Number.isSafeInteger(day?.amountCents) || day.amountCents <= 0 || day.amountCents > 99999999999
        || !Number.isSafeInteger(day.people) || day.people < 0) return fail(400, '日金额或笔数无效');
    const { value, errors } = validateEntryPayload({
      granularity: 'day', channel, period: day.period, amount: day.amountCents / 100, people: day.people
    });
    if (errors.length || !value.period.startsWith(month + '-') || value.period > today || dates.has(value.period)) {
      return fail(400, '日明细日期无效或重复');
    }
    dates.add(value.period);
    cents += day.amountCents;
    people += day.people;
    if (!Number.isSafeInteger(people)) return fail(400, '合计笔数超出范围');
    rows.push({ ...value, id: crypto.randomUUID(), userId, createdAt: now, updatedAt: now });
  }
  if ((cents !== body.originalCents || people !== body.originalPeople) && body.acceptDifference !== true) {
    return fail(409, '金额或笔数不一致，请再次确认');
  }
  return saveReceiptChanges(db, userId, original, [...original, ...rows], revision, submission,
    { month, channel, cents, people }, '已切换为日明细汇总');
}
