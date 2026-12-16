import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, ref, shallowRef } from '../miniprogram/node_modules/vue/index.mjs';
import { reportTypes, reportWindow } from '../miniprogram/src/services/reports.js';

const page = await readFile(new URL('../miniprogram/src/pages/reports/index.vue', import.meta.url), 'utf8');
const script = page.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '');
const settle = async () => {
  await new Promise(setImmediate);
  await new Promise(setImmediate);
};

const reportData = {
  earliest: '2020-01-01',
  current: { type: 'week', start: '2026-12-07', end: '2026-12-13', hasData: true, amount: 200, people: 8, average: 25 },
  previous: { type: 'week', start: '2026-11-30', end: '2026-12-06', hasData: true, amount: 100, people: 4, average: 25 },
  change: { amount: 100, people: 100, average: 0 },
  slices: [],
  trend: { peak: 0, recorded: 0, series: [{ points: [] }] },
  highlights: [],
  unsplit: '',
  previousUnsplit: ''
};

function createPage({ loadReportImpl, loadProfitImpl } = {}) {
  const sessionUser = shallowRef({ id: 'admin' });
  const state = { token: 'token-admin', mutation: 0, show: null, pull: null, stops: 0 };
  let reportCalls = 0;
  let profitCalls = 0;
  const dependencies = {
    computed, ref, shallowRef,
    onLoad(fn) { state.load = fn; },
    onShow(fn) { state.show = fn; },
    onPullDownRefresh(fn) { state.pull = fn; },
    getMutationCount: () => state.mutation,
    getSessionToken: () => state.token,
    receiptApi: { trend() {} },
    receiptItemsApi: { read() {} },
    requireUser: async () => ({ data: sessionUser.value }),
    sessionUser,
    formatMoney: (value) => `¥${Number(value).toFixed(2)}`,
    todayPeriod: () => '2026-12-16',
    changeText: () => '',
    shareText: () => '',
    reportTypes, reportWindow,
    loadReport: async () => {
      reportCalls += 1;
      return loadReportImpl ? loadReportImpl(reportCalls) : { data: reportData };
    },
    loadReportProfit: async () => {
      profitCalls += 1;
      return loadProfitImpl ? loadProfitImpl(profitCalls) : {
        data: {
          current: { hasData: true, profitCents: 100, covered: 1, coveredAmountCents: 1000, fullDays: 0 },
          previous: { hasData: false, profitCents: 0, covered: 0, coveredAmountCents: 0, fullDays: 0 },
          rows: []
        }
      };
    },
    buildReportInsights: () => ({ insights: [], notes: [] }),
    useNetworkRecovery: () => ref(''),
    uni: { stopPullDownRefresh() { state.stops += 1; } }
  };
  const execute = new Function(...Object.keys(dependencies), `${script}
    return { load, refresh, data, profit, error, loading, profitLoading, profitError, selected, type, earliest };`);
  return {
    ...execute(...Object.values(dependencies)),
    state, sessionUser,
    calls: () => ({ report: reportCalls, profit: profitCalls })
  };
}

test('概览在 TTL 内复用缓存，写入计数或令牌变化后重新加载', async () => {
  const page = createPage();
  page.state.show();
  await settle();
  assert.deepEqual(page.calls(), { report: 1, profit: 1 });
  assert.equal(page.data.value, reportData);
  assert.equal(page.profit.value.current.profitCents, 100);

  page.state.show();
  await settle();
  assert.deepEqual(page.calls(), { report: 1, profit: 1 });

  page.state.mutation += 1;
  page.state.show();
  await settle();
  assert.deepEqual(page.calls(), { report: 2, profit: 2 });

  page.state.token = 'token-other';
  page.state.show();
  await settle();
  assert.deepEqual(page.calls(), { report: 3, profit: 3 });
});

test('下拉刷新绕过缓存并重新加载，结束后停止刷新动画', async () => {
  const page = createPage();
  page.state.show();
  await settle();
  assert.deepEqual(page.calls(), { report: 1, profit: 1 });

  await page.state.pull();
  assert.deepEqual(page.calls(), { report: 2, profit: 2 });
  assert.equal(page.state.stops, 1);
});

test('毛利加载失败时保留收款概览、显示独立错误且不写入缓存', async () => {
  const page = createPage({ loadProfitImpl: () => ({ error: '毛利接口失败' }) });
  page.state.show();
  await settle();
  assert.equal(page.data.value, reportData);
  assert.equal(page.profit.value, null);
  assert.equal(page.profitError.value, '毛利数据加载失败，本次结论未包含毛利分析');
  assert.equal(page.loading.value, false);
  assert.equal(page.profitLoading.value, false);

  page.state.show();
  await settle();
  assert.deepEqual(page.calls(), { report: 2, profit: 2 });
});

test('概览主数据加载失败时不保留旧数据并显示错误', async () => {
  const page = createPage({ loadReportImpl: () => ({ error: '报告接口失败' }) });
  page.state.show();
  await settle();
  assert.equal(page.data.value, null);
  assert.equal(page.error.value, '报告接口失败');
  assert.equal(page.loading.value, false);
  assert.equal(page.profitLoading.value, false);
});
