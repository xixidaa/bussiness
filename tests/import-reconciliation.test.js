import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { appendToReceipt, applyImportPlan, buildImportPlan, importPreviewToken } from '../shared/import-reconciliation.js';
import { ensureDatabase, handleCreate, handleImport, handleList, handleSummary, handleTrend, handleUpdate, handleUsersCreate, handleUsersLogin, handleUsersLogout, handleUsersMe, withErrorHandling } from '../functions/_shared/receipts.js';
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
    assert.equal(initializationCalls, 2);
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
  db.sqlite.exec('ALTER TABLE users DROP COLUMN storeName');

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
