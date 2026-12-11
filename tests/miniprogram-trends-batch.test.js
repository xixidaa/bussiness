import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ensureDatabase, handleTrend, handleTrends, handleUsersLogin, withErrorHandling } from '../functions/_shared/receipts.js';
import { onRequestPost as postTrendsPage } from '../functions/api/receipts/trends.js';
import { createReceiptApi } from '../shared/receipt-api.js';
import { createTrendBatcher, loadDashboard } from '../miniprogram/src/services/dashboard.js';
import { annualTrend } from '../miniprogram/src/services/annual-dashboard.js';

class D1TestDatabase {
  constructor() { this.sqlite = new DatabaseSync(':memory:'); }
  prepare(sql) {
    const database = this;
    return { sql, params: [], bind(...params) { this.params = params; return this; }, async run() { return database.run(this); } };
  }
  run(statement) {
    const query = this.sqlite.prepare(statement.sql);
    if (/^\s*(SELECT|PRAGMA)/i.test(statement.sql)) return { results: query.all(...statement.params) };
    return { results: [], meta: query.run(...statement.params) };
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map((statement) => this.run(statement));
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
  close() { this.sqlite.close(); }
}

const row = (period, amount = 100, channel = 'wechat') => ({ granularity: 'day', period, channel, amount, people: 2, remark: '', entryMode: 'import', attachmentStatus: 'none' });
const request = (payload, token, route = '/api/receipts/trends') => new Request(`https://test.local${route}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(payload)
});
const invoke = async (handler, db, payload, token = db.adminToken) =>
  (await withErrorHandling(() => handler(db, request(payload, token)))).json();
const insert = (db, receipt) => db.sqlite.prepare(
  'INSERT INTO receipts (id,userId,channel,granularity,period,date,amount,people,entryMode,remark,attachmentStatus,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)'
).run(`id-${Math.random().toString(36).slice(2)}`, 'admin', receipt.channel, receipt.granularity, receipt.period,
  receipt.period, receipt.amount, receipt.people, receipt.entryMode, receipt.remark, receipt.attachmentStatus,
  '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

async function setup(t) {
  const db = new D1TestDatabase();
  t.after(() => db.close());
  await ensureDatabase(db, 'Batch-Trend-Admin-Test');
  const loginRequest = new Request('https://test.local/api/users/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ account: 'admin', password: 'Batch-Trend-Admin-Test' })
  });
  const login = await (await withErrorHandling(() => handleUsersLogin(db, loginRequest))).json();
  db.adminToken = login.data.token;
  insert(db, row('2026-12-01', 100));
  insert(db, row('2026-12-02', 200, 'alipay'));
  insert(db, row('2026-11-15', 50));
  insert(db, row('2025-12-20', 80));
  insert(db, { ...row('2026-12'), granularity: 'month' });
  return db;
}

test('批量趋势结果与逐条请求一致，且保持 queries 顺序', async (t) => {
  const db = await setup(t);
  const queries = [
    { dimension: 'day', parentPeriod: '2026-12' },
    { dimension: 'month' },
    { dimension: 'day', parentPeriod: '2026-11' }
  ];
  const batch = await invoke(handleTrends, db, { queries });
  assert.equal(batch.code, 0);
  assert.equal(batch.data.length, 3);

  for (let index = 0; index < queries.length; index += 1) {
    const query = queries[index];
    const url = `https://test.local/api/receipts/trend?dimension=${query.dimension}${query.parentPeriod ? `&parentPeriod=${query.parentPeriod}` : ''}`;
    const single = await (await withErrorHandling(() => handleTrend(db, request(undefined, db.adminToken, url)))).json();
    assert.deepEqual(batch.data[index], single.data, `第 ${index} 项应与单条一致`);
  }
});

test('批量趋势支持 day parentPeriods 并集一次取多组', async (t) => {
  const db = await setup(t);
  const batch = await invoke(handleTrends, db, {
    queries: [{ dimension: 'day', parentPeriods: ['2026-12', '2026-11'] }]
  });
  assert.equal(batch.code, 0);
  assert.deepEqual(batch.data[0].map((item) => item.period), ['2026-11-15', '2026-12-01', '2026-12-02']);
});

test('小程序年度对比使用真实客户端和 D1 接口读取多个截止月', async (t) => {
  const db = await setup(t);
  insert(db, row('2025-12-05', 40));
  insert(db, row('2024-12-02', 20));
  const sent = [];
  const api = createReceiptApi(async (method, path, payload) => {
    assert.equal(method, 'POST');
    assert.equal(path, '/receipts/trends');
    sent.push(payload.queries);
    const body = await invoke(handleTrends, db, payload);
    return body.code === 0 ? { data: body.data, status: 200 } : { error: body.message, status: body.code };
  });
  const result = await loadDashboard({
    range: 'yearCompare', years: ['2025', '2026'], today: '2026-12-11'
  }, createTrendBatcher(api.trends));

  assert.equal(result.error, undefined);
  assert.equal(sent.length, 1, '月汇总与截止月日明细应合并为一轮请求');
  assert.deepEqual(sent[0][0], { dimension: 'month' });
  const { parentPeriods } = sent[0][1];
  assert.ok(Array.isArray(parentPeriods));
  assert.deepEqual([...parentPeriods].sort(), ['2024-12', '2025-12', '2026-12']);
  const chart = annualTrend(result.data, { metric: 'amount', channel: 'all', yearView: 'monthly' });
  assert.deepEqual(chart.series.map(({ points }) => [points[11].value, points[11].yoy]), [[40, 100], [300, 650]]);
});

test('批量趋势对非法 query 整体 400，未登录 401', async (t) => {
  const db = await setup(t);
  const bad = await invoke(handleTrends, db, { queries: [{ dimension: 'day', parentPeriod: 'bad' }] });
  assert.equal(bad.code, 400);
  const empty = await invoke(handleTrends, db, { queries: [] });
  assert.equal(empty.code, 400);
  const unauthorized = await invoke(handleTrends, db, { queries: [{ dimension: 'month' }] }, null);
  assert.equal(unauthorized.code, 401);
});

test('Worker 路由 POST /api/receipts/trends 连通且返回批量结果', async (t) => {
  const db = await setup(t);
  const response = await postTrendsPage({
    request: request({ queries: [{ dimension: 'day', parentPeriod: '2026-12' }, { dimension: 'month' }] }, db.adminToken),
    env: { DB: db }
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.code, 0);
  assert.equal(body.data.length, 2);
});
