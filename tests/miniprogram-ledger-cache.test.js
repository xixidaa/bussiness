import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, nextTick, reactive, ref, shallowRef } from '../miniprogram/node_modules/vue/index.mjs';
import {
  ALL_CHANNEL_VALUES, buildMonthCalendar, filterLedgerRows, groupChannelTotals, groupDayRecords, ledgerQuery,
  parseLedgerFilters, quickRangeDates, requiredMonthScopes, shiftMonth, sumLedgerRows
} from '../miniprogram/src/services/ledger.js';
import { channelLabel, formatMoney } from '../miniprogram/src/services/period.js';

const page = await readFile(new URL('../miniprogram/src/pages/ledger/index.vue', import.meta.url), 'utf8');
const script = page.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];/g, '');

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
    ALL_CHANNEL_VALUES, buildMonthCalendar, groupChannelTotals, groupDayRecords, quickRangeDates, requiredMonthScopes, shiftMonth, sumLedgerRows,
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
    `${script}\nreturn {
      load, sourceRows, sourceOwner, loading, error, limit, filtered, query, granularity, parentPeriod, changeGranularity,
      ledgerCache, openDetail, closeDetail, handleDetailVisibility, detailRow, detailReceiptId,
      viewMode, selectedChannels, quickRange, filterCount, filterSheetOpen, allSelected, dayGroups, visibleDayGroups,
      toggleChannel, selectAllChannels, applyQuickRange, openFilterSheet, applyAdvanced, resetFilterFields, clearAllFilters,
      isDayExpanded, toggleDay, draft, applied, selectedDate, monthChannelTotals, restoreMonthView, selectCalendarDay, setViewMode, onNativePeriodChange
    };`);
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

test('台账日列表与日历单日明细的所有行均可左滑，行内不再重复编辑入口', () => {
  const dayListStart = page.indexOf('<!-- 日记录：按天列表视图 -->');
  const calendarStart = page.indexOf('<!-- 日记录：日历热力视图 -->');
  const monthStart = page.indexOf('<!-- 月记录列表');
  assert.ok(dayListStart > 0 && calendarStart > dayListStart && monthStart > calendarStart);
  for (const [label, section] of [
    ['按天列表', page.slice(dayListStart, calendarStart)],
    ['日历单日明细', page.slice(calendarStart, monthStart)]
  ]) {
    assert.doesNotMatch(section, />编辑 ›</, `${label}行内不再显示编辑入口`);
    assert.doesNotMatch(section, /:disabled="!!row\.hasItems/, `${label}不因逐笔明细禁用左滑`);
    assert.match(section, /:disabled="row\.derivedFrom === 'day'"/);
    assert.match(section, /<template v-if="row\.derivedFrom !== 'day'" #right>[\s\S]*?<template v-if="row\.hasItems">[\s\S]*?openDetail\(row\)">明细<\/view>[\s\S]*?<template v-else>[\s\S]*?edit\(row\)[\s\S]*?removeReceipt\(row\)/);
    assert.match(section, /v-if="row\.hasItems" class="ch-link"[^>]*@tap\.stop="openDetail\(row\)">明细 ›<\/text>/);
  }
  assert.equal(page.match(/class="record-action detail"/g)?.length, 2, '普通行左滑编辑删除，逐笔行左滑打开明细');
  assert.equal(page.match(/class="ch-link"[^>]*edit\(row\)/g), null, '列表项不再渲染编辑链接');
});

test('渠道筛选默认全选，取消勾选纯前端生效且至少保留一个', async (t) => {
  const toasts = [];
  const originalUni = globalThis.uni;
  globalThis.uni = { showToast: (options) => toasts.push(options) };
  t.after(() => { globalThis.uni = originalUni; });

  const page = createPage();
  assert.deepEqual(page.selectedChannels.value, ['wechat', 'alipay', 'cash', 'other']);
  assert.equal(page.allSelected.value, true);
  assert.equal(page.filterCount.value, 0);
  assert.equal(page.viewMode.value, 'list');

  const first = page.load();
  (await started(page, 0)).resolve({
    data: [row('w1', '2026-12-11', 'wechat'), { ...row('a1', '2026-12-11', 'alipay'), amount: 30 }]
  });
  await first;
  assert.equal(page.filtered.value.amount, 40);

  page.toggleChannel('wechat');
  assert.deepEqual(page.selectedChannels.value, ['alipay', 'cash', 'other']);
  assert.equal(page.filterCount.value, 1);
  assert.equal(page.allSelected.value, false);
  assert.equal(page.filtered.value.amount, 30);
  assert.deepEqual(page.dayGroups.value[0].rows.map((item) => item.channel), ['alipay']);
  assert.equal(page.state.list.length, 1, '切换渠道不应发起新的网络请求');

  page.toggleChannel('alipay');
  assert.deepEqual(page.selectedChannels.value, ['cash', 'other']);
  page.toggleChannel('cash');
  assert.deepEqual(page.selectedChannels.value, ['other']);
  page.toggleChannel('other');
  assert.deepEqual(page.selectedChannels.value, ['other']);
  assert.equal(toasts.at(-1).title, '至少保留一个收款渠道');

  page.selectAllChannels();
  assert.equal(page.allSelected.value, true);
  assert.equal(page.filterCount.value, 0);
});

test('快捷日期筛选与本月恢复更新查询条件', () => {
  const page = createPage();
  page.applyQuickRange('today');
  assert.equal(page.quickRange.value, 'today');
  assert.deepEqual(page.query.value, { granularity: 'day', period: '2026-12-11' });

  page.applyQuickRange('7d');
  assert.equal(page.quickRange.value, '7d');
  assert.deepEqual(page.query.value, { granularity: 'day', parentPeriod: '2026-12' });

  page.applyQuickRange('month');
  assert.equal(page.quickRange.value, 'month');
  assert.deepEqual(page.query.value, { granularity: 'day', parentPeriod: '2026-12' });
});

test('筛选抽屉应用备注与金额、文字重置保留渠道子集且不重拉列表', async () => {
  const page = createPage();
  const first = page.load();
  (await started(page, 0)).resolve({
    data: [
      { ...row('r1', '2026-12-11', 'alipay'), amount: 50, remark: '团购套餐' },
      { ...row('r2', '2026-12-11', 'alipay'), amount: 5, remark: '团购' },
      { ...row('r3', '2026-12-11', 'wechat'), amount: 50, remark: '团购' }
    ]
  });
  await first;

  page.toggleChannel('wechat');
  page.openFilterSheet();
  assert.equal(page.filterSheetOpen.value, true);
  page.draft.remark = ' 团购 ';
  page.draft.min = '15';
  page.applyAdvanced();

  assert.equal(page.filterSheetOpen.value, false);
  assert.equal(page.filterCount.value, 3);
  assert.deepEqual(page.filtered.value.records.map((item) => item.id), ['r1']);
  assert.equal(page.state.list.length, 1);

  page.resetFilterFields();
  assert.equal(page.filterCount.value, 1, '抽屉重置只清日期/备注/金额，保留渠道勾选');
  assert.deepEqual(page.selectedChannels.value, ['alipay', 'cash', 'other']);
  assert.equal(page.filtered.value.records.length, 2);

  page.clearAllFilters();
  assert.equal(page.filterCount.value, 0);
  assert.equal(page.allSelected.value, true);
});

test('按天分组默认展开最新一天，点击切换展开状态', async () => {
  const page = createPage();
  const first = page.load();
  (await started(page, 0)).resolve({
    data: [
      row('d2a', '2026-12-11', 'wechat'),
      row('d2b', '2026-12-11', 'cash'),
      row('d1a', '2026-12-10', 'alipay')
    ]
  });
  await first;

  assert.equal(page.dayGroups.value.length, 2);
  assert.equal(page.dayGroups.value[0].period, '2026-12-11');
  assert.equal(page.isDayExpanded('2026-12-11'), true);
  assert.equal(page.isDayExpanded('2026-12-10'), false);
  page.toggleDay('2026-12-11');
  assert.equal(page.isDayExpanded('2026-12-11'), false);
  page.toggleDay('2026-12-10');
  assert.equal(page.isDayExpanded('2026-12-10'), true);
});

test('展开状态变更立即触发响应式依赖更新（防止 hasOwnProperty 未追踪回归）', async () => {
  const page = createPage();
  const first = page.load();
  (await started(page, 0)).resolve({ data: [row('d1', '2026-12-10'), row('d2', '2026-12-11')] });
  await first;

  const targetFlag = computed(() => page.isDayExpanded('2026-12-10'));
  const latestFlag = computed(() => page.isDayExpanded('2026-12-11'));
  assert.equal(targetFlag.value, false);
  assert.equal(latestFlag.value, true);

  page.toggleDay('2026-12-10');
  assert.equal(targetFlag.value, true, '首次点击折叠项后 computed 必须立即变为 true');

  page.toggleDay('2026-12-11');
  assert.equal(latestFlag.value, false, '再次点击默认展开项后 computed 必须立即变为 false');
});

test('日历点日期后可通过恢复整月清除高亮并切回整月查询与汇总', async () => {
  const page = createPage();
  page.setViewMode('calendar');
  assert.equal(page.selectedDate.value, '');

  page.selectCalendarDay({ inMonth: true, future: false, period: '2026-12-11' });
  assert.equal(page.selectedDate.value, '2026-12-11');

  page.applyQuickRange('today');
  assert.deepEqual(page.query.value, { granularity: 'day', period: '2026-12-11' });
  page.selectCalendarDay({ inMonth: true, future: false, period: '2026-12-11' });
  page.restoreMonthView();

  assert.equal(page.selectedDate.value, '');
  assert.equal(page.quickRange.value, 'month');
  assert.deepEqual(page.query.value, { granularity: 'day', parentPeriod: '2026-12' });
  assert.deepEqual(page.monthChannelTotals.value, []);
});

test('首页今日跳入台账展示整月列表、全选渠道并展开定位今日卡片', async (t) => {
  const scrolled = [];
  const originalUni = globalThis.uni;
  globalThis.uni = {
    pageScrollTo: (options) => scrolled.push(options.selector),
    showToast() {},
    stopPullDownRefresh() {}
  };
  t.after(() => { globalThis.uni = originalUni; });

  const page = createPage();
  page.state.filter = { granularity: 'day', parentPeriod: '2026-12', expandDate: '2026-12-11' };
  page.state.show();

  assert.equal(page.granularity.value, 'day');
  assert.equal(page.viewMode.value, 'list');
  assert.equal(page.quickRange.value, 'month');
  assert.deepEqual(page.query.value, { granularity: 'day', parentPeriod: '2026-12' });
  assert.equal(page.detailReceiptId.value, null);
  assert.equal(page.allSelected.value, true);
  assert.equal(page.isDayExpanded('2026-12-11'), true);
  assert.equal(page.isDayExpanded('2026-12-10'), false);

  const request = await started(page, 0);
  request.resolve({ data: [row('today-w', '2026-12-11', 'wechat'), row('yday-a', '2026-12-10', 'alipay')] });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(scrolled.includes('#day-2026-12-11'), '数据渲染后滚动定位到今日卡片');
});

test('抽屉样式为顶层选择器且不依赖 root-portal 外的 .ledger-c 祖先', () => {
  const style = page.match(/<style scoped[^>]*>([\s\S]*?)<\/style>/)[1];
  for (const cls of ['filter-sheet', 'fs-head', 'fs-title', 'fs-modes', 'fs-mode', 'fs-actions', 'fs-reset', 'fs-apply']) {
    assert.ok(new RegExp(`(?:^|\\n)\\s*\\.${cls}(?:[\\s.{:,]|$)`).test(style), `缺少顶层抽屉样式 .${cls}`);
    assert.ok(!style.includes(`.ledger-c .${cls}`), `抽屉样式 .${cls} 不应嵌套在 .ledger-c 下`);
  }
  assert.doesNotMatch(style, /\.ledger-c\s+\.(?:fs-|filter-sheet)/);
  assert.doesNotMatch(page, /hidden-picker/);
  assert.doesNotMatch(script, /hasOwnProperty/);
  assert.match(page, /<wd-popup :model-value="!!detailRow" v-if="detailRow" position="bottom"/);
});
