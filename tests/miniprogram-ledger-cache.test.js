import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, nextTick, reactive, ref, shallowRef } from '../miniprogram/node_modules/vue/index.mjs';
import { filterLedgerRows, ledgerQuery, parseLedgerFilters } from '../miniprogram/src/services/ledger.js';
import { channelLabel, formatMoney } from '../miniprogram/src/services/period.js';

const page = await readFile(new URL('../miniprogram/src/pages/ledger/index.vue', import.meta.url), 'utf8');
const script = page.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '');

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function createPage({ currentUser = { id: 'admin' }, overrides = {} } = {}) {
  const sessionUser = shallowRef(currentUser);
  const state = {
    token: 'token-admin', mutation: 0, today: '2026-12-11', filter: null,
    show: null, pull: null, list: [], requireCalls: 0
  };
  const dependencies = {
    computed, nextTick, reactive, ref, shallowRef,
    onHide() {},
    onShow(fn) { state.show = fn; },
    onPullDownRefresh(fn) { state.pull = fn; },
    useToast: () => ({ error() {}, success() {} }),
    useDialog: () => ({ confirm: () => Promise.reject(new Error('cancel')) }),
    filterLedgerRows, ledgerQuery, parseLedgerFilters,
    receiptApi: { list: (params) => {
      const request = deferred();
      state.list.push({ params, ...request });
      return request.promise;
    } },
    requireUser: async () => {
      state.requireCalls += 1;
      return { data: sessionUser.value };
    },
    sessionUser,
    getSessionToken: () => state.token,
    getMutationCount: () => state.mutation,
    channelLabel, formatMoney,
    takeLedgerFilter: () => {
      const filter = state.filter;
      state.filter = null;
      return filter;
    },
    todayPeriod: () => state.today,
    useNetworkRecovery: () => ref(''),
    ...overrides
  };
  const execute = new Function(...Object.keys(dependencies),
    `${script}\nreturn { load, sourceRows, sourceOwner, loading, error, limit, filtered, query, granularity, parentPeriod, changeGranularity, ledgerCache, openDetail, closeDetail, handleDetailVisibility, detailRow, detailReceiptId };`);
  return { ...execute(...Object.values(dependencies)), state, sessionUser };
}

const tick = () => new Promise(setImmediate);
const row = (id, period = '2026-12-01', channel = 'wechat') => ({
  id, period, channel, amount: 10, people: 1, remark: '', updatedAt: '2026-12-01T00:00:00.000Z'
});

async function started(page, index) {
  for (let attempt = 0; attempt < 20 && page.state.list.length <= index; attempt += 1) await tick();
  return page.state.list[index];
}

test('同一账号与查询在 30 秒内重复 onShow 命中缓存，不重新鉴权或拉取', async () => {
  const page = createPage();
  const first = page.load();
  (await started(page, 0)).resolve({ data: [row('a')] });
  await first;
  assert.equal(page.state.list.length, 1);
  assert.equal(page.state.requireCalls, 1);

  page.state.show();
  assert.equal(page.state.list.length, 1);
  assert.equal(page.state.requireCalls, 1);
  assert.deepEqual(page.sourceRows.value.map((item) => item.id), ['a']);
});

test('30 秒过期、写入计数与 token 或账号变化后重新拉取', async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const page = createPage();
  const first = page.load();
  (await started(page, 0)).resolve({ data: [row('a')] });
  await first;

  now += 29_999;
  page.state.show();
  assert.equal(page.state.list.length, 1);

  now += 2;
  const expired = page.load();
  (await started(page, 1)).resolve({ data: [row('a2')] });
  await expired;

  page.state.mutation += 1;
  const afterWrite = page.load();
  (await started(page, 2)).resolve({ data: [row('a3')] });
  await afterWrite;

  page.state.token = 'token-other';
  const afterToken = page.load();
  (await started(page, 3)).resolve({ data: [row('a4')] });
  await afterToken;

  page.sessionUser.value = { id: 'other' };
  const afterUser = page.load();
  (await started(page, 4)).resolve({ data: [row('a5')] });
  await afterUser;
  assert.equal(page.sourceOwner.value, 'other');
});

test('下拉刷新和失败重试强制刷新，失败不会让下一次展示命中旧缓存', async () => {
  const page = createPage();
  const first = page.load();
  (await started(page, 0)).resolve({ data: [row('old')] });
  await first;

  const originalUni = globalThis.uni;
  globalThis.uni = { stopPullDownRefresh() {} };
  try {
    const pull = page.state.pull();
    (await started(page, 1)).resolve({ error: '网络失败', status: 0 });
    await pull;
  } finally {
    globalThis.uni = originalUni;
  }
  assert.equal(page.error.value, '网络失败');

  const retry = page.load();
  (await started(page, 2)).resolve({ data: [row('fresh')] });
  await retry;
  assert.deepEqual(page.sourceRows.value.map((item) => item.id), ['fresh']);
});

test('从看板带筛选进入先应用视图状态，再按查询走网络与缓存', async () => {
  const page = createPage();
  page.state.filter = {
    granularity: 'day', parentPeriod: '2026-11', channel: 'wechat', period: '2026-11-30', receiptId: 'target', saved: false
  };
  page.state.show();
  assert.equal(page.granularity.value, 'day');
  assert.equal(page.parentPeriod.value, '2026-11');
  assert.deepEqual(page.query.value, { granularity: 'day', period: '2026-11-30' });
  const request = await started(page, 0);
  assert.deepEqual(request.params, { granularity: 'day', period: '2026-11-30' });
  request.resolve({ data: [row('target', '2026-11-30')] });
  await tick();
  assert.deepEqual(page.sourceRows.value.map((item) => item.id), ['target']);

  page.state.show();
  assert.equal(page.state.list.length, 1);
});

test('缓存命中与查询切换都会作废在途旧响应', async () => {
  const page = createPage();
  const first = page.load();
  (await started(page, 0)).resolve({ data: [row('day')] });
  await first;

  page.changeGranularity('month');
  await started(page, 1);
  assert.deepEqual(page.state.list[1].params, { granularity: 'month', parentPeriod: '2026', includeDerived: 1 });
  assert.equal(page.state.list.length, 2);
  page.changeGranularity('day');
  assert.equal(page.state.list.length, 2);
  assert.deepEqual(page.sourceRows.value.map((item) => item.id), ['day']);

  page.state.list[1].resolve({ data: [row('stale-month')] });
  await tick();
  assert.deepEqual(page.sourceRows.value.map((item) => item.id), ['day']);
});

test('月记录筛选合计按有效金额和笔数统计', async () => {
  const page = createPage();
  const first = page.load();
  (await started(page, 0)).resolve({ data: [{
    ...row('month-effective', '2026-06'), granularity: 'month', amount: 100, people: 10,
    effectiveAmount: 30, effectivePeople: 3
  }] });
  await first;
  assert.equal(page.filtered.value.amount, 30);
  assert.equal(page.filtered.value.people, 3);
});

test('缓存最多保留 8 条查询，超出后淘汰最旧条目', async () => {
  const page = createPage();
  const months = ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04'];
  for (const [index, month] of months.entries()) {
    page.parentPeriod.value = month;
    const request = page.load();
    (await started(page, index)).resolve({ data: [row(month)] });
    await request;
  }
  assert.equal(page.ledgerCache.size, 8);

  page.parentPeriod.value = '2026-12';
  const evicted = page.load();
  (await started(page, 9)).resolve({ data: [row('2026-12')] });
  await evicted;

  page.parentPeriod.value = '2026-05';
  page.load();
  assert.equal(page.state.list.length, 10);
});

test('逐笔明细从底部卡片打开，不在台账卡片下方展开', async () => {
  const ledger = createPage();
  const first = ledger.load();
  const target = { ...row('detail'), hasItems: true };
  (await started(ledger, 0)).resolve({ data: [target] });
  await first;

  assert.equal(ledger.detailRow.value, null);
  ledger.openDetail(target);
  assert.equal(ledger.detailReceiptId.value, 'detail');
  assert.equal(ledger.detailRow.value.id, 'detail');
  ledger.handleDetailVisibility(false);
  assert.equal(ledger.detailReceiptId.value, null);
  assert.equal(ledger.detailRow.value, null);

  assert.match(page, /<wd-popup :model-value="!!detailRow"[^>]*position="bottom"/);
  assert.match(page, /<ledger-receipt-items v-if="detailRow" :row="detailRow"/);
  assert.doesNotMatch(page, /<ledger-receipt-items v-if="row\.hasItems/);
});
