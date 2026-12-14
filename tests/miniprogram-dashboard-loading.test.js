import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, reactive, ref, shallowRef } from '../miniprogram/node_modules/vue/index.mjs';
import { createTrendBatcher, estimateMonthTotal, loadDailyOverview, loadDashboard } from '../miniprogram/src/services/dashboard.js';
import { dueReports, loadReport } from '../miniprogram/src/services/reports.js';

const page = await readFile(new URL('../miniprogram/src/pages/dashboard/index.vue', import.meta.url), 'utf8');
const script = page.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '');

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function createPage({ currentUser = { id: 'admin' }, overrides = {} } = {}) {
  const sessionUser = shallowRef(currentUser);
  const pendingSession = deferred();
  const pendingDaily = deferred();
  const pendingDashboards = [];
  const state = { token: 'token-admin', mutation: 0 };
  const dependencies = {
    computed, reactive, ref, shallowRef,
    onShow(fn) { state.show = fn; }, onHide(fn) { state.hide = fn; }, onPullDownRefresh() {},
    dueReports, loadReport, estimateMonthTotal,
    createTripleTap: () => () => {}, openDebugLog: () => {},
    useNetworkRecovery: () => ref(''),
    channels: [], todayPeriod: () => '2026-12-11',
    getSessionToken: () => state.token, getMutationCount: () => state.mutation,
    sessionUser, requireUser: () => pendingSession.promise,
    receiptApi: { trends() {} }, createTrendBatcher: () => () => {},
    loadDashboard: (selection) => {
      const request = deferred();
      pendingDashboards.push({ selection, ...request });
      return request.promise;
    },
    loadDailyOverview: () => pendingDaily.promise,
    ...overrides
  };
  const execute = new Function(...Object.keys(dependencies), `${script}\nreturn { load, changeRange, dashboard, dailyOverview, reportCards, loading };`);
  return { ...execute(...Object.values(dependencies)), state, sessionUser, pendingSession, pendingDaily, pendingDashboards };
}

test('已有会话时看板无需等待资料刷新或今日速览', async () => {
  const page = createPage();
  const loading = page.load({ refreshDaily: true });
  const result = { selection: page.pendingDashboards[0].selection };
  page.pendingDashboards[0].resolve({ data: result });
  await Promise.resolve();
  await Promise.resolve();
  assert.strictEqual(page.dashboard.value, result);
  assert.equal(page.loading.value, false);
  page.pendingDaily.resolve([]);
  page.pendingSession.resolve({ data: page.sessionUser.value });
  await loading;
});

test('首次恢复会话时，旧令牌的查询结果不能展示', async () => {
  const page = createPage({ currentUser: null });
  const loading = page.load({ refreshDaily: true });
  page.pendingDashboards[0].resolve({ data: { old: true } });
  page.state.token = 'token-other';
  page.sessionUser.value = { id: 'other' };
  page.pendingSession.resolve({ data: { id: 'admin' } });
  page.pendingDaily.resolve([]);
  await loading;
  assert.equal(page.dashboard.value, null);
});

test('切换筛选复用缓存，发生写入后重新请求', async () => {
  const page = createPage();
  const firstLoad = page.load({ refreshDaily: true });
  const first = { selection: page.pendingDashboards[0].selection };
  page.pendingDashboards[0].resolve({ data: first });
  page.pendingDaily.resolve([]);
  page.pendingSession.resolve({ data: page.sessionUser.value });
  await firstLoad;

  page.changeRange('last7');
  const second = { selection: page.pendingDashboards[1].selection };
  page.pendingDashboards[1].resolve({ data: second });
  await Promise.resolve();
  await Promise.resolve();
  page.changeRange('current');
  assert.strictEqual(page.dashboard.value, first);
  assert.equal(page.pendingDashboards.length, 2);

  page.state.mutation += 1;
  page.changeRange('last7');
  assert.equal(page.pendingDashboards.length, 3);
  page.pendingDashboards[2].resolve({ data: second });
});

test('周一元旦的三种概览与看板、速览合批，写入后同时刷新', async () => {
  const batches = [];
  const page = createPage({ overrides: {
    todayPeriod: () => '2024-01-01', createTrendBatcher, loadDailyOverview, loadDashboard,
    receiptApi: { trends: async (queries) => {
      batches.push(queries);
      return { data: queries.map(() => []) };
    } }
  } });
  await page.load({ refreshDaily: true });
  assert.equal(batches.length, 1);
  assert.equal(new Set(batches[0].map((query) => JSON.stringify(query))).size, batches[0].length);
  assert.deepEqual(page.reportCards.value.map((card) => card.preview.data.current.type), ['week', 'month', 'year']);
  const previous = [page.dashboard.value, page.dailyOverview.value, page.reportCards.value[0].preview];
  page.state.hide();
  page.state.show();
  assert.strictEqual(page.dashboard.value, previous[0]);
  assert.equal(batches.length, 1);
  page.state.hide();
  page.state.mutation++;
  page.state.show();
  await new Promise(setImmediate);
  assert.equal(batches.length, 2);
  assert.notStrictEqual(page.dashboard.value, previous[0]);
  assert.notStrictEqual(page.dailyOverview.value, previous[1]);
  assert.notStrictEqual(page.reportCards.value[0].preview, previous[2]);
  assert.ok(page.reportCards.value.every((card) => card.preview.data));
});

test('隐藏后速览和周报未完成，返回时即使图表已缓存也会重新加载，旧请求不能覆盖', async () => {
  const first = deferred();
  let count = 0;
  const page = createPage({ overrides: {
    todayPeriod: () => '2026-12-14',
    loadDailyOverview: async () => ++count === 1 ? first.promise : [{ date: '2026-12-14' }],
    loadReport: async () => count === 1 ? first.promise : { data: { current: { amount: 12 } } }
  } });
  const old = page.load({ refreshDaily: true });
  page.pendingDashboards[0].resolve({ data: { cached: true } });
  await new Promise(setImmediate);
  assert.ok(page.dashboard.value.cached);
  page.state.hide();
  page.state.show();
  page.pendingDashboards[1].resolve({ data: { refreshed: true } });
  await new Promise(setImmediate);
  first.resolve([]);
  await old;
  assert.equal(page.dailyOverview.value.rows[0].date, '2026-12-14');
  assert.equal(page.reportCards.value[0].preview.data.current.amount, 12);
  assert.ok(page.dashboard.value.refreshed);
});
