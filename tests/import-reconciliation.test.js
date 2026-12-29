import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { appendToReceipt, applyImportPlan, buildImportPlan, importPreviewToken } from '../shared/import-reconciliation.js';
import { ensureDatabase, handleCreate, handleDelete, handleImport, handleList, handleSummary, handleTrend, handleUpdate, handleUsersCreate, handleUsersLogin, handleUsersLogout, handleUsersMe, withErrorHandling } from '../functions/_shared/receipts.js';
import { onRequestGet as getDailyProfit, onRequestPost as saveDailyProfit } from '../functions/api/daily-profits.js';
import { onRequestGet as getItemsPage, onRequestPost as writeItemsPage } from '../functions/api/receipt-items.js';
import { onRequestGet as getTrendPage } from '../functions/api/receipts/trend.js';
import { onRequestGet as getProfilePage, onRequestPatch as updateProfilePage } from '../functions/api/users/me.js';
import { MAX_STORE_NAME_LENGTH } from '../shared/user-account.js';

// 真正的隔离 SQLite 事务适配器；不连接已有 MongoDB 或 D1 数据。
class D1TestDatabase {
  constructor() { this.sqlite = new DatabaseSync(':memory:'); this.beforeBatch = null; this.failAt = -1; }
  prepare(sql) {
    const database = this;
    return {
      sql, params: [],
      bind(...params) { this.params = params; return this; },
      async run() { return database.run(this); }
    };
  }
  run(statement) {
    const query = this.sqlite.prepare(statement.sql);
    if (/^\s*(SELECT|PRAGMA)/i.test(statement.sql)) return { results: query.all(...statement.params) };
    return { results: [], meta: query.run(...statement.params) };
  }
  async batch(statements) {
    if (this.beforeBatch) { const callback = this.beforeBatch; this.beforeBatch = null; callback(); }
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map((statement, index) => {
        if (index === this.failAt) throw new Error('模拟批次中途写入失败');
        return this.run(statement);
      });
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
  close() { this.sqlite.close(); }
  receipts() { return this.sqlite.prepare('SELECT * FROM receipts ORDER BY id').all(); }
}

const row = (period = '2026-09-20', amount = 100, channel = 'wechat') => ({ granularity: 'day', period, channel, amount, people: 2, remark: '', entryMode: 'import', attachmentStatus: 'none' });
const existing = (payload = row()) => ({ id: 'original', userId: 'admin', ...payload, createdAt: '2026-09-20T01:00:00.000Z', updatedAt: '2026-09-20T01:00:00.000Z' });
const adminPassword = 'Isolated-Admin-Session-Test';
const request = (payload, token, route = '/api/receipts/import', extraHeaders = {}) => new Request(`https://test.local${route}`, {
  method: payload === undefined ? 'GET' : 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extraHeaders },
  body: payload === undefined ? undefined : JSON.stringify(payload)
});
const invoke = async (handler, db, payload) => (await withErrorHandling(() => handler(db, request(payload, db.adminToken)))).json();
const insert = (db, receipt) => db.sqlite.prepare('INSERT INTO receipts (id,userId,channel,granularity,period,date,amount,people,entryMode,remark,attachmentStatus,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(receipt.id,receipt.userId,receipt.channel,receipt.granularity,receipt.period,receipt.granularity === 'month' ? `${receipt.period}-01` : receipt.period,receipt.amount,receipt.people,receipt.entryMode,receipt.remark,receipt.attachmentStatus,receipt.createdAt,receipt.updatedAt);

async function setup(t) {
  const db = new D1TestDatabase();
  t.after(() => db.close());
  await ensureDatabase(db, adminPassword);
  const login = await invoke(handleUsersLogin, db, { account: 'admin', password: adminPassword });
  db.adminToken = login.data.token;
  return db;
}

test('文件同键重复均阻断；月汇总和同月日明细不能同时导入', () => {
  const duplicates = buildImportPlan([row(), row(undefined, 200)], []);
  assert.equal(duplicates.counts.fileDuplicate, 2);
  assert.equal(duplicates.blocked, true);
  const mixed = buildImportPlan([{ ...row('2026-09'), granularity: 'month' }, row()], []);
  assert.equal(mixed.rows[0].status, 'blocked');
  assert.equal(mixed.blocked, true);
});

test('差额核对区分同键冲突、完全重复和新增，保留不相关日期渠道', () => {
  const values = [row(undefined, 150), row('2026-09-21', 50, 'cash')];
  const source = [existing(), { ...existing(row('2026-09-22', 60, 'alipay')), id: 'unrelated' }];
  const plan = buildImportPlan(values, source);
  assert.deepEqual(plan.counts, { new: 1, conflict: 1, duplicate: 0, blocked: 0, fileDuplicate: 0 });
  assert.equal(plan.rows[0].difference, 50);
  assert.equal(plan.needsConfirmation, true);
  const applied = applyImportPlan(values, source, plan, 'admin', () => 'new-row', '2026-09-30T00:00:00.000Z');
  assert.equal(applied.find((item) => item.id === 'original').amount, 150);
  assert.equal(applied.find((item) => item.id === 'unrelated').amount, 60);
  assert.equal(buildImportPlan([row()], [existing()]).counts.duplicate, 1);
});

test('预览token绑定用户、导入内容、现有金额和新增台账', async () => {
  const token = await importPreviewToken('admin', [row()], [existing()]);
  assert.notEqual(token, await importPreviewToken('admin', [row(undefined, 200)], [existing()]));
  assert.notEqual(token, await importPreviewToken('other', [row()], [existing()]));
  assert.notEqual(token, await importPreviewToken('admin', [row()], [existing(row(undefined, 150))]));
  assert.notEqual(token, await importPreviewToken('admin', [row()], [existing(), { ...existing(row('2026-09-21')), id: 'later' }]));
});

test('D1 并发趋势请求各自初始化，首个请求中断后其他请求仍能读台账', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  db.sqlite.exec('DROP TABLE receipt_request_results');
  const binding = Object.create(db);
  const release = Promise.withResolvers();
  let initializationCalls = 0;
  const diagnostic = t.mock.method(console, 'error', () => {});
  binding.run = (statement) => {
    if (statement.sql.startsWith('CREATE TABLE IF NOT EXISTS') && ++initializationCalls === 1) {
      return release.promise.then(() => { throw new Error('模拟发起初始化的请求已结束'); });
    }
    return db.run(statement);
  };

  const getTrend = (dimension) => getTrendPage({
    env: { DB: binding, INITIAL_ADMIN_PASSWORD: adminPassword },
    request: request(undefined, db.adminToken, `/api/receipts/trend?dimension=${dimension}`)
  });
  const first = getTrend('month');
  const second = getTrend('day');
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(initializationCalls >= 2);
    const result = await (await second).json();
    assert.equal(result.code, 0);
    assert.equal(result.data[0].summary.total.amount, 100);
  } finally {
    release.resolve();
    await Promise.all([first, second]);
  }
  const failure = await (await first).json();
  assert.equal(failure.code, 500);
  assert.equal(failure.message, '台账服务暂时不可用，请稍后重试');
  assert.equal(diagnostic.mock.calls.length, 1);
  const completedCalls = initializationCalls;
  assert.equal((await getTrend('month')).status, 200);
  assert.equal(initializationCalls, completedCalls);
});

function setupLegacyReceipts(t) {
  const db = new D1TestDatabase();
  t.after(() => db.close());
  db.sqlite.exec(`
    CREATE TABLE receipts (
      id TEXT PRIMARY KEY, channel TEXT NOT NULL, granularity TEXT NOT NULL,
      period TEXT NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL, people INTEGER NOT NULL,
      createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, UNIQUE(channel, granularity, period)
    );
    INSERT INTO receipts VALUES (
      'legacy', 'wechat', 'day', '2026-09-20', '2026-09-20', 100, 2,
      '2026-09-20T01:00:00.000Z', '2026-09-20T01:00:00.000Z'
    );
  `);
  return db;
}

test('D1 并发迁移旧表时按实际表结构校验，保留已完成迁移后的新记录和归属', { timeout: 5000 }, async (t) => {
  const db = setupLegacyReceipts(t);
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const runBatch = db.batch.bind(db);
  let migrations = 0;
  db.batch = async (statements) => {
    if (statements.some(({ sql }) => sql === 'DROP TABLE receipts') && ++migrations === 1) {
      entered.resolve();
      await release.promise;
    }
    return runBatch(statements);
  };

  const first = ensureDatabase(db);
  try {
    await entered.promise;
    await ensureDatabase(db);
    insert(db, { ...existing(), id: 'new-user-row', userId: 'another-user', remark: '迁移后的有效备注' });
  } finally {
    release.resolve();
    await first;
  }
  assert.equal(migrations, 2);
  assert.deepEqual(db.receipts().map(({ id, userId, remark }) => [id, userId, remark]), [
    ['legacy', 'admin', ''], ['new-user-row', 'another-user', '迁移后的有效备注']
  ]);
  assert.equal(db.sqlite.prepare('SELECT revision FROM receipt_revision WHERE id = 1').get().revision, 1);
});

test('D1 旧表迁移中途失败时保留原始记录，同一绑定后续可以重试', async (t) => {
  const db = setupLegacyReceipts(t);
  db.failAt = 5;
  await assert.rejects(ensureDatabase(db), /模拟批次中途写入失败/);
  assert.equal(db.receipts()[0].id, 'legacy');
  assert.equal(db.receipts()[0].amount, 100);
  assert.equal(db.receipts()[0].userId, undefined);
  db.failAt = -1;
  await ensureDatabase(db);
  assert.equal(db.receipts()[0].userId, 'admin');
  assert.equal(db.receipts()[0].amount, 100);
});

test('D1空库不灌入演示记录，初始化保留既有管理员密码且默认密码不绕过校验', async (t) => {
  const db = await setup(t);
  assert.equal(db.receipts().length, 0);
  db.sqlite.prepare("UPDATE users SET passwordHash = 'custom-hash', passwordSalt = 'custom-salt' WHERE id = 'admin'").run();
  await ensureDatabase(db);
  assert.equal(db.sqlite.prepare("SELECT passwordHash FROM users WHERE id = 'admin'").get().passwordHash, 'custom-hash');
  const result = await invoke(handleUsersLogin, db, { account: 'admin', password: 'admin123' });
  assert.equal(result.code, 401);
});

test('D1预览不写入；冲突未经确认整批拒绝；确认后替换且重复导入跳过', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  const values = [row(undefined, 150), row('2026-09-21', 20, 'cash')];
  const preview = await invoke(handleImport, db, { rows: values, preview: true });
  assert.equal(preview.code, 0);
  assert.equal(db.receipts().length, 1);
  assert.equal(preview.data.rows[0].difference, 50);
  const blocked = await invoke(handleImport, db, { rows: values, previewToken: preview.data.previewToken });
  assert.equal(blocked.code, 409);
  assert.equal(db.receipts().length, 1);
  assert.equal(db.receipts()[0].amount, 100);
  const saved = await invoke(handleImport, db, { rows: values, previewToken: preview.data.previewToken, confirmed: true });
  assert.deepEqual(saved.data, { created: 1, updated: 1, skipped: 0, total: 2 });
  const repeatedPreview = await invoke(handleImport, db, { rows: values, preview: true });
  assert.equal(repeatedPreview.data.counts.duplicate, 2);
  const before = db.receipts();
  const repeated = await invoke(handleImport, db, { rows: values, previewToken: repeatedPreview.data.previewToken });
  assert.equal(repeated.data.skipped, 2);
  assert.deepEqual(db.receipts(), before);
});

test('D1确认旧token或文件内重复不写入任何一行', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  const values = [row(undefined, 150), row('2026-09-21', 20)];
  const preview = await invoke(handleImport, db, { rows: values, preview: true });
  db.sqlite.prepare("UPDATE receipts SET amount = 120 WHERE id = 'original'").run();
  assert.equal((await invoke(handleImport, db, { rows: values, previewToken: preview.data.previewToken, confirmed: true })).code, 409);
  assert.equal(db.receipts().length, 1);
  assert.equal(db.receipts()[0].amount, 120);
  assert.equal((await invoke(handleImport, db, { rows: [row(), row()] })).code, 400);
  assert.equal(db.receipts().length, 1);
});

test('D1快照读取后并发新增触发批次guard拒绝，保存并发记录', async (t) => {
  const db = await setup(t);
  const values = [row()];
  const preview = await invoke(handleImport, db, { rows: values, preview: true });
  db.beforeBatch = () => insert(db, { ...existing(row('2026-09-22', 300, 'cash')), id: 'concurrent' });
  const result = await invoke(handleImport, db, { rows: values, previewToken: preview.data.previewToken });
  assert.equal(result.code, 409);
  assert.equal(db.receipts().length, 1);
  assert.equal(db.receipts()[0].id, 'concurrent');
});

test('D1批次中途失败回滚删除和已写行，不留下部分导入', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  const values = [row(undefined, 150), row('2026-09-21', 20)];
  const preview = await invoke(handleImport, db, { rows: values, preview: true });
  const before = db.receipts();
  db.failAt = 3;
  const result = await invoke(handleImport, db, { rows: values, previewToken: preview.data.previewToken, confirmed: true });
  assert.equal(result.code, 500);
  assert.deepEqual(db.receipts(), before);
});

test('同日同渠道累计只接受明确确认和最新快照，金额按分累计', async (t) => {
  const db = await setup(t);
  insert(db, existing(row(undefined, 0.1)));
  const before = db.receipts()[0];
  const payload = { ...row(undefined, 0.2), entryMode: 'manual' };
  assert.equal((await invoke(handleCreate, db, payload)).code, 409);
  assert.equal(db.receipts()[0].amount, 0.1);
  const confirmation = { appendToExisting: true, existingId: before.id, expectedUpdatedAt: before.updatedAt };
  const saved = await invoke(handleCreate, db, { ...payload, ...confirmation });
  assert.equal(saved.code, 0);
  assert.equal(saved.data.amount, 0.3);
  assert.equal(saved.data.people, 4);
  assert.equal(db.receipts().length, 1);
  assert.equal((await invoke(handleCreate, db, { ...payload, ...confirmation })).code, 409);
  assert.equal(db.receipts()[0].amount, 0.3);
  assert.equal(appendToReceipt(existing(), row(), { ...confirmation, existingId: 'wrong' }).error, '原记录已变化，请重新核对后确认累计');
});

test('D1同批月汇总与日明细拒绝，不因行顺序改变结果', async (t) => {
  const db = await setup(t);
  for (const values of [[{ ...row('2026-09'), granularity: 'month' }, row()], [row(), { ...row('2026-09'), granularity: 'month' }]]) {
    const preview = await invoke(handleImport, db, { rows: values, preview: true });
    assert.equal(preview.data.blocked, true);
    const saved = await invoke(handleImport, db, { rows: values, previewToken: preview.data.previewToken, confirmed: true });
    assert.equal(saved.code, 409);
    assert.equal(db.receipts().length, 0);
  }
});

test('已确认累计的原记录被删除后返回409，不悄悄创建新记录', async (t) => {
  const db = await setup(t);
  const result = await invoke(handleCreate, db, { ...row(), appendToExisting: true, existingId: 'deleted', expectedUpdatedAt: '2026-09-20T01:00:00.000Z' });
  assert.equal(result.code, 409);
  assert.equal(db.receipts().length, 0);
});

test('历史月汇总已有同月日明细时，明确累计月金额仍拒绝且原金额不变', async (t) => {
  const db = await setup(t);
  const monthly = { ...existing({ ...row('2026-09', 500), granularity: 'month' }), id: 'monthly' };
  insert(db, monthly);
  assert.equal((await invoke(handleCreate, db, row('2026-09-20', 100))).code, 0);
  const result = await invoke(handleCreate, db, { ...row('2026-09', 25), granularity: 'month', appendToExisting: true, existingId: monthly.id, expectedUpdatedAt: monthly.updatedAt });
  assert.equal(result.code, 409);
  assert.equal(db.receipts().find((item) => item.id === monthly.id).amount, 500);
  assert.equal(db.receipts().length, 2);
});

test('D1 默认管理员改名可重跑，保留密码、会话和历史台账', async (t) => {
  const db = await setup(t);
  insert(db, existing(row(undefined, 560)));
  const admin = db.sqlite.prepare("SELECT * FROM users WHERE id = 'admin'");
  const setName = db.sqlite.prepare('UPDATE users SET name = ? WHERE id = ?');
  const renameSql = readFileSync(new URL('../scripts/rename-default-admin-d1.sql', import.meta.url), 'utf8');
  const migrate = () => db.sqlite.prepare(renameSql).run().changes;
  const summary = async () => (await (await handleSummary(db, request(undefined, db.adminToken,
    '/api/receipts/summary?dimension=month&period=2026-09'))).json()).data;

  assert.equal(admin.get().name, 'admin');
  assert.equal(migrate(), 0);
  setName.run('管理员', 'admin');
  assert.equal((await invoke(handleUsersLogin, db, { account: '管理员', password: adminPassword })).code, 401);
  assert.equal((await invoke(handleUsersCreate, db, { id: 'staff-1', name: '管理员', password: adminPassword })).code, 400);
  assert.equal((await invoke(handleUsersCreate, db, { id: 'staff-1', name: '业务员', password: adminPassword })).code, 0);

  setName.run('ADMIN', 'staff-1');
  assert.equal(migrate(), 0);
  assert.equal(admin.get().name, '管理员');
  setName.run('业务员', 'staff-1');
  db.sqlite.prepare("UPDATE users SET role = 'user' WHERE id = 'admin'").run();
  assert.equal(migrate(), 0);
  db.sqlite.prepare("UPDATE users SET role = 'admin', updatedAt = '2026-01-01T00:00:00.000Z' WHERE id = 'admin'").run();

  const { name: beforeName, updatedAt: beforeUpdatedAt, ...beforeUser } = admin.get();
  const beforeReceipts = db.receipts();
  const beforeSummary = await summary();
  const beforeSessions = db.sqlite.prepare('SELECT * FROM user_sessions').all();
  assert.equal(beforeName, '管理员');
  assert.equal(migrate(), 1);
  const { name, updatedAt, ...afterUser } = admin.get();
  assert.equal(name, 'admin');
  assert.notEqual(updatedAt, beforeUpdatedAt);
  assert.deepEqual(afterUser, beforeUser);
  assert.equal(migrate(), 0);
  assert.equal(admin.get().updatedAt, updatedAt);
  assert.deepEqual(db.receipts(), beforeReceipts);
  assert.deepEqual(await summary(), beforeSummary);
  assert.deepEqual(db.sqlite.prepare('SELECT * FROM user_sessions').all(), beforeSessions);

  const me = await invoke(handleUsersMe, db);
  assert.deepEqual([me.data.id, me.data.name, me.data.role], ['admin', 'admin', 'admin']);
  const login = await invoke(handleUsersLogin, db, { userId: ' admin ', password: adminPassword });
  assert.equal(login.data.name, 'admin');
  assert.equal((await invoke(handleUsersLogin, db, { account: '管理员', password: adminPassword })).code, 401);
  assert.equal((await invoke(handleUsersLogin, db, { account: '业务员', password: adminPassword })).data.id, 'staff-1');
});

test('D1 会话强制账号隔离，支持注销、过期和管理员初始化', async (t) => {
  const db = await setup(t);
  insert(db, existing(row(undefined, 560)));
  const create = await invoke(handleUsersCreate, db, { name: '体验账号', id: 'reviewer', password: 'Isolated-User-Session-Test' });
  assert.equal(create.code, 0);
  const login = await invoke(handleUsersLogin, db, { account: 'reviewer', password: 'Isolated-User-Session-Test' });
  const token = login.data.token;
  const rivalHeaders = { 'x-user-id': 'admin' };
  const list = (value) => handleList(db, request(undefined, value, '/api/receipts?userId=admin', rivalHeaders));
  assert.equal((await list(null)).status, 401);
  assert.deepEqual((await (await list(token)).json()).data, []);

  const me = await (await handleUsersMe(db, request(undefined, token))).json();
  assert.equal(me.data.id, 'reviewer');
  assert.equal(Object.hasOwn(me.data, 'passwordHash'), false);
  const save = await handleCreate(db, request({ ...row(undefined, 100), userId: 'admin' }, token));
  assert.equal(save.status, 200);
  const own = (await save.json()).data;
  assert.equal(own.userId, 'reviewer');
  assert.equal((await handleUpdate(db, request(row(), token), 'original')).status, 404);
  assert.equal((await handleUpdate(db, request({ ...row(), expectedUpdatedAt: 'stale' }, token), own.id)).status, 409);

  const month = await (await handleSummary(db, request(undefined, token, '/api/receipts/summary?dimension=month&period=2026-09'))).json();
  const days = await (await handleTrend(db, request(undefined, token, '/api/receipts/trend?dimension=day&parentPeriod=2026-09'))).json();
  assert.equal(month.data.summary.total.amount, 100);
  assert.equal(days.data[0].summary.total.amount, 100);
  assert.equal(db.receipts().find((item) => item.id === 'original').amount, 560);

  await handleUsersLogout(db, request({}, token));
  assert.equal((await list(token)).status, 401);
  db.sqlite.prepare('UPDATE user_sessions SET expiresAt = 0').run();
  assert.equal((await list(db.adminToken)).status, 401);
});

test('D1 兼容旧用户表，商店名称仅保存在当前账号资料中', async (t) => {
  const db = await setup(t);
  insert(db, existing(row()));
  const receiptsBefore = db.receipts();
  const account = { id: 'staff-1', name: '业务员', password: 'Isolated-Store-Name-Test' };
  assert.equal((await invoke(handleUsersCreate, db, account)).code, 0);
  const login = () => invoke(handleUsersLogin, db, { account: account.name, password: account.password });
  const { data: session } = await login();
  db.sqlite.exec('DROP TABLE receipt_request_results; ALTER TABLE users DROP COLUMN storeName');

  const env = { DB: Object.create(db), INITIAL_ADMIN_PASSWORD: adminPassword };
  const me = async (token) => (await getProfilePage({ env, request: request(undefined, token, '/api/users/me') })).json();
  const setStore = (token, body) => updateProfilePage({
    env,
    request: new Request('https://test.local/api/users/me', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body)
    })
  });

  const before = (await me(session.token)).data;
  assert.equal(before.storeName, '');
  assert.equal((await setStore(null, { storeName: '海边门店' })).status, 401);
  for (const storeName of [undefined, null, 123, '海'.repeat(MAX_STORE_NAME_LENGTH + 1), '海边\n门店']) {
    assert.equal((await setStore(session.token, { storeName })).status, 400);
  }
  assert.deepEqual((await me(session.token)).data, before);

  const response = await setStore(session.token, { storeName: '  海边门店  ', id: 'admin', role: 'admin' });
  assert.equal(response.status, 200);
  const { data: saved } = await response.json();
  assert.deepEqual(saved, { ...before, storeName: '海边门店', updatedAt: saved.updatedAt });
  assert.equal(Object.hasOwn(saved, 'passwordHash'), false);
  assert.equal((await me(db.adminToken)).data.storeName, '');
  assert.deepEqual((await me(session.token)).data, saved);
  assert.equal((await login()).data.storeName, saved.storeName);

  assert.equal((await setStore(session.token, { storeName: '  ' })).status, 200);
  assert.equal((await me(session.token)).data.storeName, '');
  assert.deepEqual(db.receipts(), receiptsBefore);
});

test('D1 新库缺少初始化配置时不会创建默认账号', async (t) => {
  const db = new D1TestDatabase();
  t.after(() => db.close());
  await ensureDatabase(db);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  const result = await invoke(handleUsersCreate, db, { id: 'admin', name: '冒用测试', password: 'Isolated-User-Session-Test' });
  assert.equal(result.code, 400);
});

test('D1 提交标识支持响应丢失后重试，并拒绝相同标识用于不同内容', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  const payload = {
    ...row(undefined, 20),
    appendToExisting: true,
    existingId: 'original',
    expectedUpdatedAt: existing().updatedAt,
    requestId: 'retry-append-00000001'
  };
  const first = await invoke(handleCreate, db, payload);
  const second = await invoke(handleCreate, db, payload);
  assert.deepEqual(second, first);
  assert.equal(first.data.amount, 120);
  assert.equal(db.receipts()[0].amount, 120);
  assert.equal((await invoke(handleCreate, db, { ...payload, amount: 99 })).code, 409);
  assert.equal(db.receipts()[0].amount, 120);

  const updated = { ...row(undefined, 75), expectedUpdatedAt: first.data.updatedAt, requestId: 'retry-update-00000001' };
  const update = async () => (await withErrorHandling(() => handleUpdate(db, request(updated, db.adminToken), 'original'))).json();
  assert.deepEqual(await update(), await update());
  assert.equal(db.receipts()[0].amount, 75);

  const rows = [row('2026-09-21', 50, 'cash')];
  const preview = await invoke(handleImport, db, { rows, preview: true });
  const batch = { rows, previewToken: preview.data.previewToken, requestId: 'retry-import-00000001' };
  assert.deepEqual(await invoke(handleImport, db, batch), await invoke(handleImport, db, batch));
  assert.equal(db.receipts().length, 2);
});

test('D1 并发重试同一提交返回同一结果，只累计一次', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  const payload = {
    ...row(undefined, 20),
    appendToExisting: true,
    existingId: 'original',
    expectedUpdatedAt: existing().updatedAt,
    requestId: 'concurrent-retry-00001'
  };
  const proceed = Promise.withResolvers();
  const batch = db.batch.bind(db);
  let writes = 0;
  db.batch = async (statements) => {
    if (statements.some((statement) => statement.sql.startsWith('INSERT INTO receipt_request_results'))) {
      writes += 1;
      if (writes === 2) proceed.resolve();
      await proceed.promise;
    }
    return batch(statements);
  };
  const [first, second] = await Promise.all([invoke(handleCreate, db, payload), invoke(handleCreate, db, payload)]);
  assert.deepEqual(second, first);
  assert.equal(first.code, 0);
  assert.equal(db.receipts()[0].amount, 120);
});

test('D1 范围查询与单条写入随目标数据量变化，保留其他账号的记录', async (t) => {
  const db = await setup(t);
  db.sqlite.exec('BEGIN');
  for (let index = 0; index < 1000; index += 1) {
    const day = new Date(Date.UTC(2022, 0, 1 + index)).toISOString().slice(0, 10);
    insert(db, { ...existing(row(day, 10)), id: `admin-${index}` });
    insert(db, { ...existing(row(day, 20)), id: `other-${index}`, userId: 'other-user' });
  }
  db.sqlite.exec('COMMIT');
  const queries = [];
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    if (/^SELECT (?:\*|receipts\.\*).* FROM receipts(?:\s|$)/.test(sql)) queries.push(sql);
    return prepare(sql);
  };
  let writeStatements;
  const batch = db.batch.bind(db);
  db.batch = async (statements) => {
    writeStatements = statements.map((statement) => statement.sql);
    return batch(statements);
  };
  const selected = await handleList(db, request(undefined, db.adminToken, '/api/receipts?granularity=day&period=2022-01-01&channel=wechat'));
  assert.equal((await selected.json()).data.length, 1);
  assert.match(queries.at(-1), /WHERE userId = \? AND channel = \? AND granularity = \? AND period = \?/);
  const plan = db.sqlite.prepare("EXPLAIN QUERY PLAN SELECT * FROM receipts WHERE userId = 'admin' AND channel = 'wechat' AND granularity = 'day' AND period = '2022-01-01'").all();
  assert.match(plan[0].detail, /SEARCH receipts USING INDEX/);
  const saved = await invoke(handleCreate, db, { ...row('2026-09-20', 30, 'cash'), requestId: 'large-ledger-write-001' });
  assert.equal(saved.code, 0);
  assert.equal(writeStatements.filter((sql) => /^INSERT INTO receipts\s/.test(sql)).length, 1);
  assert.equal(writeStatements.some((sql) => sql === 'DELETE FROM receipts'), false);
  assert.equal(db.receipts().length, 2001);
  assert.equal(db.receipts().filter((item) => item.userId === 'other-user').length, 1000);
  const removed = await withErrorHandling(() => handleDelete(db, request(undefined, db.adminToken), saved.data.id));
  assert.equal(removed.status, 200);
  assert.equal(db.receipts().length, 2000);
});

test('D1 合并查询多个月份时仅返回选中月份的日趋势', async (t) => {
  const db = await setup(t);
  insert(db, { ...existing(row('2025-02-03', 10)), id: 'first' });
  insert(db, { ...existing(row('2025-03-03', 20)), id: 'middle' });
  insert(db, { ...existing(row('2026-02-03', 30)), id: 'last' });
  const response = await handleTrend(db, request(undefined, db.adminToken,
    '/api/receipts/trend?dimension=day&parentPeriods=2025-02,2026-02'));
  const body = await response.json();
  assert.deepEqual(body.data.map((item) => item.period), ['2025-02-03', '2026-02-03']);
  const invalid = await handleTrend(db, request(undefined, db.adminToken,
    '/api/receipts/trend?dimension=day&parentPeriods=2025-02,invalid'));
  assert.equal(invalid.status, 400);
});

test('D1 筛选后保留同日期和更新时间记录的原有顺序', async (t) => {
  const db = await setup(t);
  insert(db, { ...existing(row('2026-09-20', 10, 'cash')), id: 'cash' });
  insert(db, { ...existing(row('2026-09-20', 20, 'wechat')), id: 'wechat' });
  const response = await handleList(db, request(undefined, db.adminToken, '/api/receipts?granularity=day'));
  assert.deepEqual((await response.json()).data.map((item) => item.id), ['cash', 'wechat']);
});

function readItemPage(db, query) {
  return getItemsPage({
    env: { DB: db }, request: request(undefined, db.adminToken, '/api/receipt-items?' + query)
  });
}

test('逐笔明细按日期渠道分页，兼容默认 50 笔且同时间按 ID 倒序', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  insert(db, { ...existing(row(undefined, 10, 'cash')), id: 'cash' });
  insert(db, { ...existing(row('2026-09-21')), id: 'next-day' });
  insert(db, { ...existing(), id: 'private', userId: 'staff' });
  const add = db.sqlite.prepare(`
    INSERT INTO receipt_items (id, userId, receiptId, period, productName, amountCents, profitCents, createdAt, voidedAt)
    SELECT ?, userId, id, period, '牛奶', 300, 78, ?, ? FROM receipts WHERE id = ?
  `);
  const time = '2026-09-20T01:00:00.000Z';
  add.run('voided', time, time, 'original');
  add.run('cash-item', time, null, 'cash');
  add.run('other-day-item', '2026-09-21T01:00:00.000Z', null, 'next-day');
  add.run('private-item', time, null, 'private');
  assert.equal((await readItemPage(db, 'receiptId=private&limit=20')).status, 404);

  const expected = [];
  for (const count of [0, 20, 21, 50, 51]) {
    while (expected.length < count) {
      const id = String(expected.length).padStart(2, '0');
      add.run(id, time, null, 'original');
      expected.unshift(id);
    }
    for (const limit of [20, 50]) {
      const ids = [];
      const size = limit === 50 ? '' : '&limit=20';
      for (let offset = 0; offset <= count; offset += limit) {
        const response = await readItemPage(db, `receiptId=original&offset=${offset}${size}`);
        assert.equal(response.status, 200);
        const { items, hasMore } = (await response.json()).data;
        assert.equal(items.length, Math.min(limit, count - offset));
        assert.equal(hasMore, count > offset + limit);
        ids.push(...items.map(({ id }) => id));
      }
      assert.deepEqual(ids, expected);
    }
  }
  add.run('00-newer', '2026-09-20T02:00:00.000Z', null, 'original');
  const first = (await (await readItemPage(db, 'receiptId=original&limit=1')).json()).data;
  assert.deepEqual(first, {
    items: [{
      id: '00-newer', productName: '牛奶', amountCents: 300, profitCents: 78, categoryId: null,
      categoryName: null, categoryIconKey: null, createdAt: '2026-09-20T02:00:00.000Z'
    }],
    hasMore: true
  });
  const last = (await (await readItemPage(db, 'receiptId=original&limit=50&offset=52')).json()).data;
  assert.deepEqual(last, { items: [], hasMore: false });
});

test('逐笔明细拒绝非法分页参数，毛利汇总不受分页参数影响', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  for (const query of [
    'limit=', 'limit=0', 'limit=-1', 'limit=51', 'limit=1.5', 'limit=20&limit=10', 'limit=2e1',
    'offset=', 'offset=-1', 'offset=0.5', 'offset=invalid', 'offset=9007199254740992'
  ]) {
    const response = await readItemPage(db, 'receiptId=original&' + query);
    assert.equal(response.status, 400, query);
    assert.equal((await response.json()).code, 400);
  }
  const stats = 'from=2026-09-01&to=2026-09-20&today=2026-09-20';
  const response = await readItemPage(db, stats + '&limit=0&offset=-1');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), await (await readItemPage(db, stats)).json());
});

test('逐笔排序索引可自动升级、重复执行脚本，大列表首屏按索引读取 21 条', async (t) => {
  const db = await setup(t);
  insert(db, existing());
  db.sqlite.exec(`
    DROP INDEX idx_receipt_items_page;
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 10000)
    INSERT INTO receipt_items (id, userId, receiptId, period, productName, amountCents, createdAt)
    SELECT printf('%05d', n), 'admin', 'original', '2026-09-20', '', 100, '2026-09-20T01:00:00.000Z' FROM seq
  `);
  // 用新绑定模拟旧库升级后第一次初始化，旧版的其他标记和业务数据均保留。
  await ensureDatabase(Object.create(db));
  const queries = t.mock.method(db, 'run');
  const response = await readItemPage(db, 'receiptId=original&limit=20');
  const { items, hasMore } = (await response.json()).data;
  assert.equal(items.length, 20);
  assert.equal(items[0].id, '10000');
  assert.equal(hasMore, true);
  const query = queries.mock.calls.find((call) => call.arguments[0].sql.includes('FROM receipt_items'));
  assert.equal(query.result.results.length, 21);
  const { sql, params } = query.arguments[0];
  const assertIndexedPage = () => {
    const plan = db.sqlite.prepare('EXPLAIN QUERY PLAN ' + sql).all(...params).map((row) => row.detail).join(' ');
    assert.match(plan, /USING INDEX idx_receipt_items_page/);
    assert.doesNotMatch(plan, /TEMP B-TREE/);
  };
  assertIndexedPage();
  const migration = readFileSync(new URL('../scripts/add-receipt-items-d1.sql', import.meta.url), 'utf8');
  db.sqlite.exec('DROP INDEX idx_receipt_items_page');
  db.sqlite.exec(migration);
  db.sqlite.exec(migration);
  assertIndexedPage();
});

test('逐笔接口支持并发追加、弱网重试、日终核对、毛利覆盖与单笔撤销', async (t) => {
  const db = await setup(t);
  const write = async (payload, token = db.adminToken) => (await writeItemsPage({
    env: { DB: db }, request: request(payload, token, '/api/receipt-items')
  })).json();
  const read = async (query, token = db.adminToken) => (await getItemsPage({
    env: { DB: db }, request: request(undefined, token, '/api/receipt-items?' + query)
  })).json();
  const base = { action: 'add', channel: 'cash', period: '2026-09-20', productName: '牛奶', profit: '' };
  const first = { ...base, amount: '10.10', profit: '-2.20', requestId: 'test-receipt-item-0001' };
  const second = { ...base, amount: '4.20', profit: '0', requestId: 'test-receipt-item-0002' };
  const [a, repeated, b] = await Promise.all([write(first), write(first), write(second)]);
  assert.equal(a.code, 0);
  assert.equal(b.code, 0);
  assert.deepEqual(a, repeated);
  assert.equal(db.receipts()[0].amount, 14.30);
  assert.equal(db.receipts()[0].people, 2);
  assert.equal((await write({ ...first, amount: '20' })).code, 409);
  assert.equal((await invoke(handleCreate, db, row(base.period, 20, 'cash'))).code, 409);
  const preview = await invoke(handleImport, db, { preview: true, rows: [row(base.period, 20, 'cash')] });
  assert.equal(preview.data.blocked, true);
  assert.match(preview.data.rows[0].message, /逐笔/);
  const receiptId = a.data.receiptId;
  assert.equal((await handleDelete(db, request(undefined, db.adminToken), receiptId)).status, 409);
  assert.equal((await handleUpdate(db, request(row(base.period, 20, 'cash'), db.adminToken), receiptId)).status, 409);
  const reconcile = {
    action: 'reconcile', id: receiptId, people: 5, expectedUpdatedAt: db.receipts()[0].updatedAt
  };
  assert.equal((await write({ ...reconcile, amount: '10', requestId: 'test-reconcile-invalid' })).code, 400);
  assert.equal((await write({ ...reconcile, amount: '80', requestId: 'test-reconcile-valid-1' })).code, 0);
  assert.equal(db.receipts()[0].amount, 80);
  assert.equal((await write({ ...reconcile, amount: '90', requestId: 'test-reconcile-stale-1' })).code, 409);
  const c = await write({ ...base, amount: '5', requestId: 'test-receipt-item-0003' });
  assert.equal(c.code, 0);
  const stats = 'from=2026-09-01&to=2026-09-20&today=2026-09-20';
  assert.deepEqual((await read(stats)).data, {
    days: [{ period: base.period, source: 'items', covered: 2, profitCents: -220, coveredAmountCents: 1430 }],
    todayPeople: 6, monthPeople: 6
  });
  assert.equal((await read('receiptId=' + receiptId)).data.items.length, 3);
  const undo = { action: 'undo', id: a.data.id, requestId: 'test-receipt-undo-0001' };
  const other = await invoke(handleUsersCreate, db, { id: 'staff-test', name: '员工', password: adminPassword });
  assert.equal(other.code, 0);
  const login = await invoke(handleUsersLogin, db, { account: 'staff-test', password: adminPassword });
  const otherToken = login.data.token;
  assert.equal((await read('receiptId=' + receiptId, otherToken)).code, 404);
  assert.equal((await write(undo, otherToken)).code, 404);
  assert.deepEqual((await read(stats, otherToken)).data.days, []);
  const undone = await write(undo);
  assert.equal(undone.code, 0);
  assert.deepEqual(await write(undo), undone);
  assert.equal((await write({ ...undo, requestId: 'test-receipt-undo-0002' })).code, 0);
  assert.equal(db.receipts()[0].amount, 74.90);
  assert.equal(db.receipts()[0].people, 5);
  assert.equal((await read(stats)).data.days[0].profitCents, 0);
});

test('逐笔接口保护仅有月汇总的渠道，原子批次失败后可安全重试', async (t) => {
  const db = await setup(t);
  const monthly = { ...row('2026-09', 400, 'cash'), granularity: 'month' };
  insert(db, existing(monthly));
  const payload = { action: 'add', period: '2026-09-20', channel: 'cash', amount: '10', requestId: 'test-item-batch-write' };
  const post = (body) => writeItemsPage({ env: { DB: db }, request: request(body, db.adminToken) });
  assert.equal((await post(payload)).status, 409);
  assert.equal(db.receipts().length, 1);
  const newPayload = { ...payload, channel: 'alipay' };
  const log = t.mock.method(console, 'error', () => {});
  db.failAt = 2;
  assert.equal((await post(newPayload)).status, 500);
  assert.equal(log.mock.calls.length, 1);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS count FROM receipt_items').get().count, 0);
  assert.equal(db.receipts().length, 1);
  db.failAt = -1;
  const saved = await (await post(newPayload)).json();
  assert.equal(saved.code, 0);
  assert.equal((await post({ action: 'undo', id: saved.data.id, requestId: 'test-item-batch-undo-1' })).status, 200);
  assert.equal(db.receipts().length, 1);
});

test('逐笔接口支持修改金额、毛利、商品名与渠道，并同步迁移两侧日汇总', async (t) => {
  const db = await setup(t);
  const write = async (payload, token = db.adminToken) => (await writeItemsPage({
    env: { DB: db }, request: request(payload, token, '/api/receipt-items')
  })).json();
  const read = async (query) => (await getItemsPage({
    env: { DB: db }, request: request(undefined, db.adminToken, '/api/receipt-items?' + query)
  })).json();
  const base = { action: 'add', channel: 'cash', period: '2026-09-20', productName: '牛奶', profit: '' };
  const first = await write({ ...base, amount: '10.10', profit: '-2.20', requestId: 'test-update-item-add-1' });
  const second = await write({ ...base, amount: '4.20', profit: '0', requestId: 'test-update-item-add-2' });
  assert.equal(first.code, 0);
  assert.equal(second.code, 0);
  const cash = () => db.receipts().find((row) => row.channel === 'cash' && row.period === '2026-09-20');
  const wechat = () => db.receipts().find((row) => row.channel === 'wechat' && row.period === '2026-09-20');
  assert.equal(cash().amount, 14.30);
  assert.equal(cash().people, 2);

  const updatePayload = {
    action: 'update', id: first.data.id, channel: 'cash', amount: '12.50', productName: '酸奶', profit: '3.30',
    expectedUpdatedAt: cash().updatedAt, requestId: 'test-update-item-0001'
  };
  const updated = await write(updatePayload);
  assert.equal(updated.code, 0);
  assert.equal(updated.data.channel, 'cash');
  assert.equal(updated.data.amountCents, 1250);
  assert.equal(updated.data.profitCents, 330);
  assert.equal(updated.data.productName, '酸奶');
  assert.equal(cash().amount, 16.70);
  assert.equal(cash().people, 2);
  assert.deepEqual(await write(updatePayload), updated);
  assert.equal((await write({ ...updatePayload, amount: '99' })).code, 409);

  const moved = await write({
    ...updatePayload, channel: 'wechat', profit: '', expectedUpdatedAt: cash().updatedAt, requestId: 'test-update-item-0002'
  });
  assert.equal(moved.code, 0);
  assert.equal(moved.data.channel, 'wechat');
  assert.equal(moved.data.profitCents, null);
  const wechatId = wechat().id;
  assert.equal(cash().amount, 4.20);
  assert.equal(cash().people, 1);
  assert.equal(wechat().amount, 12.50);
  assert.equal(wechat().people, 1);
  assert.equal(wechat().entryMode, 'manual');
  assert.deepEqual((await read('receiptId=' + cash().id)).data.items.map((item) => item.id), [second.data.id]);
  const wechatItems = (await read('receiptId=' + wechatId)).data.items;
  assert.deepEqual(wechatItems.map((item) => item.id), [first.data.id]);
  assert.equal(wechatItems[0].profitCents, null);
  assert.deepEqual((await read('from=2026-09-01&to=2026-09-20&today=2026-09-20')).data.days, [
    { period: '2026-09-20', source: 'items', covered: 1, profitCents: 0, coveredAmountCents: 420 }
  ]);

  const back = await write({
    ...updatePayload, channel: 'cash', profit: '1.50', expectedUpdatedAt: wechat().updatedAt, requestId: 'test-update-item-0003'
  });
  assert.equal(back.code, 0);
  assert.equal(back.data.receiptId, cash().id);
  assert.equal(cash().amount, 16.70);
  assert.equal(cash().people, 2);
  assert.equal(db.receipts().some((row) => row.channel === 'wechat'), false);
  assert.equal((await read('receiptId=' + wechatId)).code, 404);
  assert.deepEqual((await read('from=2026-09-01&to=2026-09-20&today=2026-09-20')).data.days, [
    { period: '2026-09-20', source: 'items', covered: 2, profitCents: 150, coveredAmountCents: 1670 }
  ]);

  insert(db, existing({ ...row('2026-09', 400, 'alipay'), granularity: 'month' }));
  const blocked = await write({
    ...updatePayload, channel: 'alipay', expectedUpdatedAt: cash().updatedAt, requestId: 'test-update-item-0004'
  });
  assert.equal(blocked.code, 400);
  assert.match(blocked.message, /月汇总/);
  assert.equal(cash().amount, 16.70);
  assert.equal(cash().people, 2);

  const stale = await write({
    ...updatePayload, expectedUpdatedAt: '2026-01-01T00:00:00.000Z', requestId: 'test-update-item-0005'
  });
  assert.equal(stale.code, 409);
  for (const invalid of [
    { ...updatePayload, amount: '0', requestId: 'test-update-item-0006' },
    { ...updatePayload, profit: '1.001', requestId: 'test-update-item-0007' },
    { ...updatePayload, channel: 'card', requestId: 'test-update-item-0008' },
    { ...updatePayload, productName: 'x'.repeat(61), requestId: 'test-update-item-0009' }
  ]) {
    assert.equal((await write(invalid)).code, 400);
  }
  assert.equal((await write({ ...updatePayload, id: 'missing-item', requestId: 'test-update-item-0010' })).code, 404);

  assert.equal((await write({ action: 'undo', id: second.data.id, requestId: 'test-update-item-undo-1' })).code, 0);
  const voided = await write({
    ...updatePayload, id: second.data.id, expectedUpdatedAt: cash().updatedAt, requestId: 'test-update-item-0011'
  });
  assert.equal(voided.code, 409);
  assert.match(voided.message, /已撤销/);
});

function profitClient(db, token = db.adminToken) {
  const call = async (route, url, body) => {
    const response = await route({ env: { DB: db }, request: request(body, token, url) });
    return response.json();
  };
  return {
    day: (period) => call(getDailyProfit, '/api/daily-profits?period=' + period),
    write: (body) => call(saveDailyProfit, '/api/daily-profits', body),
    item: (body) => call(writeItemsPage, '/api/receipt-items', body),
    stats: () => call(getItemsPage, '/api/receipt-items?from=2024-02-01&today=2024-03-01&to=2024-03-01')
  };
}

test('全店毛利取代同日逐笔统计，后续追加与撤销不改日毛利，清除后恢复逐笔', async (t) => {
  const db = await setup(t);
  const api = profitClient(db);
  const period = '2024-02-29';
  insert(db, existing(row(period, 100, 'wechat')));
  const item = { period, action: 'add', amount: '50.12', profit: '20', channel: 'cash', requestId: 'daily-profit-item-1' };
  await api.item(item);
  assert.deepEqual((await api.day(period)).data, {
    period, amountCents: 15012, itemProfitCents: 2000, profitCents: null, updatedAt: null
  });
  const save = { period, action: 'save', profit: '100', expectedUpdatedAt: null, requestId: 'daily-profit-save-1' };
  const saved = await api.write(save);
  assert.equal(saved.code, 0);
  assert.deepEqual(await api.write(save), saved);
  assert.equal((await api.write({ ...save, profit: '101' })).code, 409);
  const second = await api.item({ ...item, requestId: 'daily-profit-item-2', profit: '-7.50' });
  assert.deepEqual((await api.stats()).data.days, [
    { period, source: 'daily', covered: 4, coveredAmountCents: 20024, profitCents: 10000 }
  ]);
  await api.item({ action: 'undo', id: second.data.id, requestId: 'daily-profit-undo-1' });
  assert.equal((await api.day(period)).data.profitCents, 10000);
  const zero = await api.write({ ...save, profit: '0', expectedUpdatedAt: saved.data.updatedAt, requestId: 'daily-profit-zero-1' });
  assert.equal((await api.stats()).data.days[0].profitCents, 0);
  const clear = { action: 'clear', period, expectedUpdatedAt: zero.data.updatedAt, requestId: 'daily-profit-clear-1' };
  const cleared = await api.write(clear);
  assert.equal(cleared.code, 0);
  assert.deepEqual(await api.write(clear), cleared);
  assert.deepEqual((await api.stats()).data.days, [
    { period, source: 'items', covered: 1, coveredAmountCents: 5012, profitCents: 2000 }
  ]);
});

test('跨月取数时逐日选择毛利来源，未填毛利的逐笔收款仅计入全店日的分母', async (t) => {
  const db = await setup(t);
  const api = profitClient(db);
  const item = { action: 'add', amount: '50', channel: 'cash' };
  for (const period of ['2024-02-29', '2024-03-01']) {
    assert.equal((await api.item({ ...item, period, profit: '20', requestId: 'with-profit-' + period })).code, 0);
    assert.equal((await api.item({ ...item, period, requestId: 'no-profit-' + period })).code, 0);
  }
  assert.equal((await api.write({
    period: '2024-02-29', action: 'save', profit: '30', expectedUpdatedAt: null, requestId: 'mixed-profit-2024-02'
  })).code, 0);
  assert.deepEqual((await api.stats()).data.days, [
    { period: '2024-02-29', source: 'daily', covered: 2, coveredAmountCents: 10000, profitCents: 3000 },
    { period: '2024-03-01', source: 'items', covered: 1, coveredAmountCents: 5000, profitCents: 2000 }
  ]);
});

test('全店毛利独立于收款笔数与账号，校验日期、金额和并发版本，迁移可重复执行', async (t) => {
  const db = await setup(t);
  const sql = readFileSync(new URL('../scripts/add-daily-profits-d1.sql', import.meta.url), 'utf8');
  db.sqlite.exec(sql);
  const api = profitClient(db);
  const period = '2024-03-01';
  const save = { period, profit: '-30.01', action: 'save', expectedUpdatedAt: null, requestId: 'profit-concurrent-1' };
  assert.equal((await api.day('2024-02-30')).code, 400);
  for (const invalid of [{ period: '2019-12-31' }, { period: '2999-12-31' }, { profit: '1.002' }, { profit: '' }]) {
    assert.equal((await api.write({ ...save, ...invalid })).code, 400);
  }
  const results = await Promise.all([api.write(save), api.write({ ...save, requestId: 'profit-concurrent-2' })]);
  assert.deepEqual(results.map((result) => result.code).sort(), [0, 409]);
  db.sqlite.exec(sql);
  assert.deepEqual((await api.stats()).data.days, [
    { period, source: 'daily', covered: 0, coveredAmountCents: 0, profitCents: -3001 }
  ]);
  const version = (await api.day(period)).data.updatedAt;
  assert.equal((await api.write({ ...save, expectedUpdatedAt: null, requestId: 'profit-stale-write' })).code, 409);
  await invoke(handleUsersCreate, db, { id: 'profit-user', name: '店员', password: adminPassword });
  const login = await invoke(handleUsersLogin, db, { account: 'profit-user', password: adminPassword });
  const other = profitClient(db, login.data.token);
  assert.equal((await other.day(period)).data.profitCents, null);
  assert.equal((await other.write({ ...save, action: 'clear', expectedUpdatedAt: version })).code, 409);
  assert.equal((await other.write({ ...save, profit: '0' })).code, 0);
  assert.equal((await other.stats()).data.days[0].profitCents, 0);
  assert.equal((await api.day(period)).data.profitCents, -3001);
});

test('台账返回日记录与月记录的逐笔毛利合计，跳过未填与撤销并隔离账号', async (t) => {
  const db = await setup(t);
  const add = async (body, token = db.adminToken) => {
    const response = await writeItemsPage({ env: { DB: db }, request: request(body, token) });
    const result = await response.json();
    assert.equal(result.code, 0);
    return result.data;
  };
  const wechat = await add({ action: 'add', channel: 'wechat', period: '2026-09-01', amount: '100', profit: '10', requestId: 'ledger-profit-item-01' });
  await add({ action: 'add', channel: 'wechat', period: '2026-09-02', amount: '50', profit: '-2.50', requestId: 'ledger-profit-item-02' });
  await add({ action: 'add', channel: 'wechat', period: '2026-09-03', amount: '20', profit: '0', requestId: 'ledger-profit-item-03' });
  await add({ action: 'add', channel: 'alipay', period: '2026-09-01', amount: '30', profit: '', requestId: 'ledger-profit-item-04' });
  await add({ action: 'add', channel: 'alipay', period: '2026-09-01', amount: '10', profit: '3', requestId: 'ledger-profit-item-06' });
  await add({ action: 'add', channel: 'other', period: '2026-09-05', amount: '15', profit: '', requestId: 'ledger-profit-item-07' });
  const voided = await add({ action: 'add', channel: 'cash', period: '2026-09-04', amount: '40', profit: '5', requestId: 'ledger-profit-item-05' });
  const undo = await (await writeItemsPage({
    env: { DB: db }, request: request({ action: 'undo', id: voided.id, requestId: 'ledger-profit-undo-01' }, db.adminToken)
  })).json();
  assert.equal(undo.code, 0);

  assert.equal((await invoke(handleUsersCreate, db, { id: 'ledger-staff', name: '台账店员', password: adminPassword })).code, 0);
  const otherLogin = await invoke(handleUsersLogin, db, { account: 'ledger-staff', password: adminPassword });
  await add({ action: 'add', channel: 'wechat', period: '2026-09-01', amount: '60', profit: '6', requestId: 'ledger-profit-other-01' }, otherLogin.data.token);

  insert(db, {
    ...existing({ granularity: 'month', period: '2026-09', channel: 'wechat', amount: 1000, people: 20, remark: '', entryMode: 'manual', attachmentStatus: 'none' }),
    id: 'month-wechat-sept'
  });
  insert(db, { ...existing(row('2026-08-15', 80, 'other')), id: 'legacy-day' });

  const list = async (query, token = db.adminToken) =>
    (await handleList(db, request(undefined, token, '/api/receipts?' + query))).json();

  const days = await list('granularity=day&parentPeriod=2026-09');
  const byKey = new Map(days.data.map((item) => [item.channel + '@' + item.period, item]));
  assert.equal(byKey.get('wechat@2026-09-01').itemProfitCents, 1000);
  assert.equal(byKey.get('wechat@2026-09-02').itemProfitCents, -250);
  assert.equal(byKey.get('wechat@2026-09-03').itemProfitCents, 0);
  assert.equal(byKey.get('alipay@2026-09-01').itemProfitCents, 300);
  assert.equal(byKey.get('other@2026-09-05').itemProfitCents, null);
  assert.equal(byKey.has('cash@2026-09-04'), false);
  assert.equal((await list('granularity=day&period=2026-08-15')).data[0].itemProfitCents, null);

  const month = (await list('granularity=month&parentPeriod=2026')).data
    .find((item) => item.period === '2026-09' && item.channel === 'wechat');
  assert.equal(month.itemProfitCents, 750);
  assert.equal(month.amount, 1000);

  const filtered = await list('granularity=day&period=2026-09-01&channel=wechat');
  assert.deepEqual(filtered.data.map((item) => [item.id, item.amount, item.itemProfitCents]),
    [[wechat.receiptId, 100, 1000]]);

  const otherDays = await list('granularity=day&period=2026-09-01&channel=wechat', otherLogin.data.token);
  assert.deepEqual(otherDays.data.map((item) => [item.amount, item.itemProfitCents]), [[60, 600]]);
});

test('月记录可按需补全仅有日记录的渠道月份，默认列表保持不变', async (t) => {
  const db = await setup(t);
  const add = async (body, token = db.adminToken) => {
    const response = await writeItemsPage({ env: { DB: db }, request: request(body, token) });
    const result = await response.json();
    assert.equal(result.code, 0);
    return result.data;
  };
  await add({ action: 'add', channel: 'wechat', period: '2026-07-01', amount: '10', profit: '10', requestId: 'derived-item-0001' });
  await add({ action: 'add', channel: 'wechat', period: '2026-07-02', amount: '20', profit: '-2.50', requestId: 'derived-item-0002' });
  await add({ action: 'add', channel: 'cash', period: '2026-08-03', amount: '15', profit: '3', requestId: 'derived-item-0003' });
  await add({ action: 'add', channel: 'wechat', period: '2026-06-10', amount: '40', profit: '4', requestId: 'derived-item-0004' });
  insert(db, {
    ...existing({ granularity: 'month', period: '2026-06', channel: 'wechat', amount: 999, people: 9, remark: '', entryMode: 'manual', attachmentStatus: 'none' }),
    id: 'manual-june-wechat'
  });
  assert.equal((await invoke(handleUsersCreate, db, { id: 'derived-staff', name: '派生店员', password: adminPassword })).code, 0);
  const login = await invoke(handleUsersLogin, db, { account: 'derived-staff', password: adminPassword });
  await add({ action: 'add', channel: 'wechat', period: '2026-09-01', amount: '50', profit: '5', requestId: 'derived-item-0005' }, login.data.token);

  const list = async (query, token = db.adminToken) =>
    (await handleList(db, request(undefined, token, '/api/receipts?' + query))).json();

  const manualOnly = await list('granularity=month&parentPeriod=2026');
  assert.deepEqual(manualOnly.data.map((item) => [item.period, item.channel]), [['2026-06', 'wechat']]);

  const derived = await list('granularity=month&parentPeriod=2026&includeDerived=1');
  assert.deepEqual(derived.data.map((item) => [item.period, item.channel, item.derivedFrom || null]), [
    ['2026-08', 'cash', 'day'], ['2026-07', 'wechat', 'day'], ['2026-06', 'wechat', null]
  ]);
  const july = derived.data.find((item) => item.period === '2026-07');
  assert.deepEqual([july.amount, july.people, july.itemProfitCents], [30, 2, 750]);
  const august = derived.data.find((item) => item.period === '2026-08');
  assert.deepEqual([august.amount, august.people, august.itemProfitCents], [15, 1, 300]);
  const june = derived.data.find((item) => item.period === '2026-06');
  assert.equal(june.isOverridden, true);
  assert.equal(june.amount, 999);

  const scoped = await list('granularity=month&period=2026-07&includeDerived=1');
  assert.deepEqual(scoped.data.map((item) => [item.period, item.channel, item.derivedFrom]), [['2026-07', 'wechat', 'day']]);

  const dayView = await list('granularity=day&period=2026-07-01&includeDerived=1');
  assert.deepEqual(dayView.data.map((item) => [item.period, item.granularity]), [['2026-07-01', 'day']]);

  const other = await list('granularity=month&parentPeriod=2026&includeDerived=1', login.data.token);
  assert.deepEqual(other.data.map((item) => [item.period, item.channel, item.derivedFrom]), [['2026-09', 'wechat', 'day']]);
});
