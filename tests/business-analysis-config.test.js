import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  ensureDatabase,
  handleUsersCreate,
  handleUsersLogin,
  withErrorHandling
} from '../functions/_shared/receipts.js';
import {
  ensureAnalysisTables,
  handleAnalysisCostsRead,
  handleAnalysisCostsWrite,
  handleAnalysisSettingsRead,
  handleAnalysisSettingsWrite
} from '../functions/_shared/analysis.js';
import { onRequestGet as getCostsRoute, onRequestPost as saveCostsRoute } from '../functions/api/analysis/costs.js';

class D1TestDatabase {
  constructor() { this.sqlite = new DatabaseSync(':memory:'); }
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
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map((statement) => this.run(statement));
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}

const adminPassword = 'Analysis-Config-Test-Password';
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const future = (days) => new Date(Date.now() + 8 * 3600000 + days * 86400000).toISOString().slice(0, 10);
const request = (payload, token, route = '/api/analysis/costs') => new Request(`https://test.local${route}`, {
  method: payload === undefined ? 'GET' : 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: payload === undefined ? undefined : JSON.stringify(payload)
});
const invoke = async (handler, db, payload, token = db.adminToken) => (await withErrorHandling(() =>
  handler(db, request(payload, token)))).json();
const login = (db, account, password) => invoke(handleUsersLogin, db, { account, password }, null);

async function setup(t) {
  const db = new D1TestDatabase();
  t.after(() => db.close());
  await ensureDatabase(db, adminPassword);
  const result = await login(db, 'admin', adminPassword);
  assert.equal(result.code, 0);
  db.adminToken = result.data.token;
  return db;
}

const budget = (overrides = {}) => ({
  action: 'saveBudget',
  requestId: `budget-${Math.random().toString(36).slice(2)}-${Date.now()}`,
  category: 'rent',
  scope: 'global',
  periodKey: '*',
  amountCents: 100000,
  note: '门店房租',
  expectedVersion: 0,
  ...overrides
});

const settings = (overrides = {}) => ({
  action: 'save',
  requestId: `settings-${Math.random().toString(36).slice(2)}-${Date.now()}`,
  scope: 'global',
  periodKey: '*',
  missingRevenueRatioBps: null,
  fallbackMarginBps: null,
  businessDays: null,
  includeOwnerCost: false,
  expectedVersion: 0,
  ...overrides
});

test('自动创建经营分析配置表并校验登录', async (t) => {
  const db = await setup(t);
  const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'analysis_%'").all()
    .map(({ name }) => name);
  assert.deepEqual(tables.sort(), [
    'analysis_cost_actuals', 'analysis_cost_budgets', 'analysis_request_results', 'analysis_settings'
  ]);
  assert.equal((await invoke(handleAnalysisCostsRead, db, undefined, null)).code, 401);
  assert.equal((await invoke(handleAnalysisSettingsRead, db, undefined, null)).code, 401);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, budget(), null)).code, 401);
});

test('预算作用域支持保存、显式零、清除和版本冲突', async (t) => {
  const db = await setup(t);
  const first = await invoke(handleAnalysisCostsWrite, db, budget());
  assert.equal(first.code, 0);
  assert.equal(first.data.version, 1);
  const update = await invoke(handleAnalysisCostsWrite, db, budget({
    amountCents: 120000,
    expectedVersion: 1
  }));
  assert.equal(update.code, 0);
  assert.equal(update.data.version, 2);
  const zero = await invoke(handleAnalysisCostsWrite, db, budget({
    scope: 'month', periodKey: '2026-12', amountCents: 0, expectedVersion: 0
  }));
  assert.equal(zero.code, 0);
  assert.equal(zero.data.amountCents, 0);
  const list = await invoke(handleAnalysisCostsRead, db, undefined);
  assert.deepEqual(list.data.budgets.map(({ scope, periodKey, amountCents }) => [scope, periodKey, amountCents]), [
    ['global', '*', 120000], ['month', '2026-12', 0]
  ]);
  const stale = await invoke(handleAnalysisCostsWrite, db, budget({ amountCents: 130000, expectedVersion: 1 }));
  assert.equal(stale.code, 409);
  const clear = await invoke(handleAnalysisCostsWrite, db, {
    action: 'clearBudget', requestId: 'clear-month-budget-0001', category: 'rent',
    scope: 'month', periodKey: '2026-12', expectedVersion: 1
  });
  assert.equal(clear.code, 0);
  const after = await invoke(handleAnalysisCostsRead, db, undefined);
  assert.equal(after.data.budgets.length, 1);
  assert.equal(after.data.budgets[0].amountCents, 120000);
});

test('预算和实际支出拒绝非法金额、日期和期间', async (t) => {
  const db = await setup(t);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, budget({ amountCents: -1 }))).code, 400);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, budget({ amountCents: 1.5 }))).code, 400);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, budget({ category: 'tax' }))).code, 400);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, budget({ scope: 'year', periodKey: '2026-01' }))).code, 400);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, budget({ scope: 'month', periodKey: '2026-13' }))).code, 400);
  const actual = {
    action: 'saveActual', requestId: 'actual-invalid-date-0001', category: 'utilities',
    occurredOn: future(1), amountCents: 100, note: '', expectedVersion: 0
  };
  assert.equal((await invoke(handleAnalysisCostsWrite, db, actual)).code, 400);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, { ...actual, occurredOn: '2026-02-30', requestId: 'actual-invalid-date-0002' })).code, 400);
});

test('实际支出支持新增、编辑、零金额、删除和版本检查', async (t) => {
  const db = await setup(t);
  const created = await invoke(handleAnalysisCostsWrite, db, {
    action: 'saveActual', requestId: 'actual-create-00000001', category: 'utilities',
    occurredOn: today(), amountCents: 0, note: '本月水电', expectedVersion: 0
  });
  assert.equal(created.code, 0);
  assert.equal(created.data.version, 1);
  assert.equal(created.data.amountCents, 0);
  const id = created.data.id;
  const updated = await invoke(handleAnalysisCostsWrite, db, {
    action: 'saveActual', requestId: 'actual-update-00000001', id, category: 'utilities',
    occurredOn: today(), amountCents: 8800, note: '已核对', expectedVersion: 1
  });
  assert.equal(updated.code, 0);
  assert.equal(updated.data.version, 2);
  const list = await invoke(handleAnalysisCostsRead, db, undefined);
  assert.equal(list.data.actuals.length, 1);
  assert.equal(list.data.actuals[0].amountCents, 8800);
  const staleDelete = await invoke(handleAnalysisCostsWrite, db, {
    action: 'deleteActual', requestId: 'actual-delete-stale-001', id, expectedVersion: 1
  });
  assert.equal(staleDelete.code, 409);
  const deleted = await invoke(handleAnalysisCostsWrite, db, {
    action: 'deleteActual', requestId: 'actual-delete-00000001', id, expectedVersion: 2
  });
  assert.equal(deleted.code, 0);
  assert.equal((await invoke(handleAnalysisCostsRead, db, undefined)).data.actuals.length, 0);
});

test('同一 requestId 幂等重试返回首次结果，不同请求体冲突', async (t) => {
  const db = await setup(t);
  const payload = budget({ requestId: 'idempotent-budget-0001' });
  const first = await invoke(handleAnalysisCostsWrite, db, payload);
  assert.equal(first.code, 0);
  const replay = await invoke(handleAnalysisCostsWrite, db, payload);
  assert.equal(replay.code, 0);
  assert.deepEqual(replay.data, first.data);
  const list = await invoke(handleAnalysisCostsRead, db, undefined);
  assert.equal(list.data.budgets.length, 1);
  assert.equal(list.data.budgets[0].version, 1);
  const conflict = await invoke(handleAnalysisCostsWrite, db, { ...payload, amountCents: 999 });
  assert.equal(conflict.code, 409);
});

test('分析设置区分未配置与零，月份覆盖可保存和清除', async (t) => {
  const db = await setup(t);
  const initial = await invoke(handleAnalysisSettingsWrite, db, settings());
  assert.equal(initial.code, 0);
  assert.equal(initial.data.missingRevenueRatioBps, null);
  assert.equal(initial.data.fallbackMarginBps, null);
  assert.equal(initial.data.includeOwnerCost, false);
  const saved = await invoke(handleAnalysisSettingsWrite, db, settings({
    missingRevenueRatioBps: 1000, fallbackMarginBps: 0, businessDays: 26,
    includeOwnerCost: true, expectedVersion: 1, requestId: 'settings-global-000001'
  }));
  assert.equal(saved.code, 0);
  assert.equal(saved.data.fallbackMarginBps, 0);
  assert.equal(saved.data.includeOwnerCost, true);
  const month = await invoke(handleAnalysisSettingsWrite, db, settings({
    scope: 'month', periodKey: '2026-12', missingRevenueRatioBps: 0,
    fallbackMarginBps: 1372, businessDays: 31, requestId: 'settings-month-0000001'
  }));
  assert.equal(month.code, 0);
  const list = await invoke(handleAnalysisSettingsRead, db, undefined);
  assert.equal(list.data.configs.length, 2);
  assert.equal(list.data.configs.find(({ scope }) => scope === 'month').fallbackMarginBps, 1372);
  const clear = await invoke(handleAnalysisSettingsWrite, db, {
    action: 'clear', requestId: 'settings-clear-0000001', scope: 'month', periodKey: '2026-12', expectedVersion: 1
  });
  assert.equal(clear.code, 0);
  assert.equal((await invoke(handleAnalysisSettingsRead, db, undefined)).data.configs.length, 1);
  const invalid = await invoke(handleAnalysisSettingsWrite, db, settings({
    missingRevenueRatioBps: 10000, expectedVersion: 2, requestId: 'settings-invalid-000001'
  }));
  assert.equal(invalid.code, 400);
});

test('不同账号的预算、实际支出和设置互相隔离', async (t) => {
  const db = await setup(t);
  assert.equal((await invoke(handleUsersCreate, db, {
    id: 'analysis-staff', name: '分析员工', password: adminPassword
  })).code, 0);
  const staffLogin = await login(db, 'analysis-staff', adminPassword);
  const staffToken = staffLogin.data.token;
  assert.equal((await invoke(handleAnalysisCostsRead, db, undefined, staffToken)).data.budgets.length, 0);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, budget({ requestId: 'staff-budget-00000001' }), staffToken)).code, 0);
  const adminBudget = await invoke(handleAnalysisCostsWrite, db, budget({
    category: 'labor', requestId: 'admin-labor-budget-001'
  }));
  assert.equal(adminBudget.code, 0);
  const adminList = await invoke(handleAnalysisCostsRead, db, undefined);
  assert.equal(adminList.data.budgets.length, 1);
  assert.equal(adminList.data.budgets[0].category, 'labor');
  const staffList = await invoke(handleAnalysisCostsRead, db, undefined, staffToken);
  assert.equal(staffList.data.budgets.length, 1);
  assert.equal(staffList.data.budgets[0].category, 'rent');
  const staffClearAdmin = await invoke(handleAnalysisCostsWrite, db, {
    action: 'clearBudget', requestId: 'staff-clear-admin-0001', category: 'labor',
    scope: 'global', periodKey: '*', expectedVersion: 1
  }, staffToken);
  assert.equal(staffClearAdmin.code, 409);
});

test('路由包装器读取成本配置并返回统一格式', async (t) => {
  const db = await setup(t);
  const response = await getCostsRoute({ env: { DB: db }, request: request(undefined, db.adminToken) });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.code, 0);
  assert.deepEqual(body.data, { budgets: [], actuals: [] });
  const saveResponse = await saveCostsRoute({
    env: { DB: db },
    request: request(budget({ requestId: 'route-budget-000000001' }), db.adminToken)
  });
  assert.equal(saveResponse.status, 200);
  assert.equal((await saveResponse.json()).data.amountCents, 100000);
});

test('实际支出支持跨年、部分付款、旧版编辑保留分摊和非法周期校验', async (t) => {
  const db = await setup(t);
  const allocation = { start: '2023-12', end: '2024-11', status: 'partial' };
  const data = { action: 'saveActual', occurredOn: '2023-11-30', amountCents: 70000, category: 'rent',
    expectedVersion: 0, requestId: 'period-allocation-001' };
  const saved = await invoke(handleAnalysisCostsWrite, db, { ...data, action: 'saveAllocatedActual', allocation });
  assert.equal(saved.code, 0);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, {
    ...data, requestId: 'period-allocation-002', id: saved.data.id, expectedVersion: 1, amountCents: 80000
  })).code, 0);
  const list = await invoke(handleAnalysisCostsRead, db);
  assert.deepEqual(list.data.actuals[0].allocation, allocation);
  assert.equal((await invoke(handleAnalysisCostsWrite, db, {
    ...data, requestId: 'period-allocation-003', allocation: { ...allocation, end: '2022-01' }
  })).code, 400);
});

test('历史补录按渠道原子切换、保留原月汇总、校验差额并幂等重试', async (t) => {
  const db = await setup(t);
  const { handleCreate, handleMonthBackfill, handleSummary } = await import('../functions/_shared/receipts.js');
  const channel = 'wechat';
  const month = '2023-10';
  const entry = { granularity: 'month', channel, period: month, amount: 100, people: 5 };
  assert.equal((await invoke(handleCreate, db, entry)).code, 0);
  const data = { month, channel, originalCents: 10000, originalPeople: 5, requestId: 'backfill-month-00001',
    confirmed: true, days: [{period: '2023-10-01', amountCents: 9500, people: 4}] };
  assert.equal((await invoke(handleMonthBackfill, db, data)).code, 409);
  assert.equal((await invoke(handleMonthBackfill, db, { ...data, days: [...data.days, ...data.days] })).code, 400);
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM receipts WHERE granularity='day'").get().n, 0);
  const body = { ...data, acceptDifference: true };
  const result = await invoke(handleMonthBackfill, db, body);
  assert.equal(result.code, 0);
  assert.deepEqual(await invoke(handleMonthBackfill, db, body), result);
  assert.equal((await invoke(handleMonthBackfill, db, { ...body, requestId: 'backfill-month-00002' })).code, 409);
  assert.equal(db.sqlite.prepare("SELECT amount FROM receipts WHERE granularity='month'").get().amount, 100);
  const summary = await handleSummary(db, request(undefined, db.adminToken, '/api/receipts/summary?dimension=month&period=2023-10'));
  assert.equal((await summary.json()).data.summary.total.amount, 95);
});

test('未记录收入停止月份按账号保存，旧版写入不重置，可取消截止限制', async (t) => {
  const db = await setup(t);
  const read = async () => (await invoke(handleAnalysisSettingsRead, db, undefined)).data.configs[0];
  const first = settings({ action: 'saveWithRevenueStop', missingRevenueRatioBps: 500, missingRevenueStopMonth: '2026-07' });
  const saved = await invoke(handleAnalysisSettingsWrite, db, first);
  assert.equal(saved.code, 0);
  assert.equal(saved.data.missingRevenueStopMonth, '2026-07');
  assert.deepEqual(await invoke(handleAnalysisSettingsWrite, db, first), saved);
  assert.equal((await read()).missingRevenueStopMonth, '2026-07');
  const oldSave = await invoke(handleAnalysisSettingsWrite, db, settings({ expectedVersion: 1, missingRevenueRatioBps: 600 }));
  assert.equal(oldSave.code, 0);
  assert.equal((await read()).missingRevenueStopMonth, '2026-07');
  for (const payload of [
    { scope: 'month', periodKey: '2026-12', missingRevenueStopMonth: '2027-01' },
    { action: 'saveWithRevenueStop' },
    ...['2027-13', '2027-1', '2027-00', '2019-12', '', false].map(missingRevenueStopMonth => ({ missingRevenueStopMonth }))
  ]) {
    assert.equal((await invoke(handleAnalysisSettingsWrite, db, settings({ expectedVersion: 2, ...payload }))).code, 400);
  }
  const unlimit = await invoke(handleAnalysisSettingsWrite, db, settings({
    action: 'saveWithRevenueStop', expectedVersion: 2, missingRevenueRatioBps: 500, missingRevenueStopMonth: null
  }));
  assert.equal(unlimit.code, 0);
  assert.equal((await read()).missingRevenueStopMonth, null);
  assert.equal((await invoke(handleAnalysisSettingsWrite, db, settings({
    expectedVersion: 2, missingRevenueStopMonth: '2027-04'
  }))).code, 409);
  assert.equal((await read()).missingRevenueStopMonth, null);
});

test('旧分析表自动升级，原有比例、版本和月份覆盖保留，默认从 2027-01 起停估', async (t) => {
  const db = await setup(t);
  await invoke(handleAnalysisSettingsWrite, db, settings({ missingRevenueRatioBps: 500 }));
  await invoke(handleAnalysisSettingsWrite, db, settings({ scope: 'month', periodKey: '2026-10', missingRevenueRatioBps: 300 }));
  db.sqlite.exec('ALTER TABLE analysis_settings DROP COLUMN missingRevenueStopMonth');
  await ensureAnalysisTables(db);
  await ensureAnalysisTables(db);
  const { configs } = (await invoke(handleAnalysisSettingsRead, db, undefined)).data;
  assert.equal(configs[0].missingRevenueRatioBps, 500);
  assert.equal(configs[0].missingRevenueStopMonth, '2027-01');
  assert.equal(configs[0].version, 1);
  assert.equal(configs[1].missingRevenueRatioBps, 300);
  assert.equal(Object.hasOwn(configs[1], 'missingRevenueStopMonth'), false);
});
