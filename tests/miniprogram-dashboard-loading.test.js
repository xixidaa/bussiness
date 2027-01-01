import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, nextTick, reactive, ref, shallowRef, watch } from '../miniprogram/node_modules/vue/index.mjs';
import { createTrendBatcher, dailyAmountChange, estimateMonthTotal, loadDailyOverview, loadDailyProfit as loadTwoDayProfit, loadDashboard } from '../miniprogram/src/services/dashboard.js';
import { annualTrend } from '../miniprogram/src/services/annual-dashboard.js';
import { formatLocalPeriod, formatMoney, periodTimestamp } from '../miniprogram/src/services/period.js';
import { dueReports, loadReport } from '../miniprogram/src/services/reports.js';
import { profitAnnualComparison, profitPeriods, profitRate, totalProfit } from '../miniprogram/src/services/receipt-profit.js';
import { dashboardChange, dashboardChannelRows } from '../client/src/utils/dashboard.js';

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
    computed, nextTick, reactive, ref, shallowRef,
    // 毛利趋势/概览的独立 watch 在本测试中不触发额外接口，避免干扰速览毛利计数。
    watch: () => {},
    profitAnnualComparison, profitPeriods, profitRate, totalProfit, dashboardChange, dashboardChannelRows,
    onShow(fn) { state.show = fn; }, onHide(fn) { state.hide = fn; }, onPullDownRefresh() {},
    dueReports, loadReport, estimateMonthTotal, annualTrend, formatMoney,
    createTripleTap: () => () => {}, openDebugLog: () => {},
    useNetworkRecovery: () => ref(''),
    channels: [], todayPeriod: () => '2026-12-11', openDayListInLedger: () => {}, periodTimestamp, formatLocalPeriod,
    getSessionToken: () => state.token, getMutationCount: () => state.mutation,
    sessionUser, requireUser: () => pendingSession.promise,
    receiptApi: { trends() {} }, createTrendBatcher: () => () => {},
    loadDashboard: (selection) => {
      const request = deferred();
      pendingDashboards.push({ selection, ...request });
      return request.promise;
    },
    loadDailyOverview: () => pendingDaily.promise,
    loadDailyProfit: (today, read) => loadTwoDayProfit(today, read),
    receiptItemsApi: { read: async () => ({ data: { days: [] } }) },
    signOut: async () => ({}),
    uni: { showToast() {} },
    ...overrides
  };
  const execute = new Function(...Object.keys(dependencies), `${script}
 return { load, changeRange, changeYearView, profitResult, annualSummaryRows, chart, dashboard, dailyOverview, dailyProfits, dailyRows, loading, toggleYoy, showYoy, toggleMom, showMom, momPoints, momBaseLabel, filters, changeMetric, metric, yoyPoints, logout, leaving, showProfitTrend };`);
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

test('周一元旦不预加载报表预览，看板与速览合批且缓存与写入刷新正常', async () => {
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
  assert.ok(batches[0].length > 0);
  assert.equal(new Set(batches[0].map((query) => JSON.stringify(query))).size, batches[0].length);
  assert.ok(batches[0].every((query) => query.dimension));
  const previous = [page.dashboard.value, page.dailyOverview.value];
  page.state.hide();
  page.state.show();
  assert.strictEqual(page.dashboard.value, previous[0]);
  assert.equal(batches.length, 1, '速览和毛利就绪后返回首页命中缓存，不重复请求');
  page.state.hide();
  page.state.mutation++;
  page.state.show();
  await new Promise(setImmediate);
  assert.equal(batches.length, 2, '发生写入后重新加载');
});

test('隐藏后速览未完成，返回时即使图表已缓存也会重新加载，旧请求不能覆盖', async () => {
  const first = deferred();
  let count = 0;
  const page = createPage({ overrides: {
    todayPeriod: () => '2026-12-14',
    loadDailyOverview: async () => ++count === 1 ? first.promise : [{ date: '2026-12-14', summary: { total: { amount: 99, people: 1 } } }]
  } });
  const old = page.load({ refreshDaily: true });
  page.pendingDashboards[0].resolve({ data: { cached: true } });
  await new Promise(setImmediate);
  assert.ok(page.dashboard.value.cached);
  page.state.hide();
  page.state.show();
  page.pendingDashboards[1].resolve({ data: { refreshed: true } });
  await new Promise(setImmediate);
  first.resolve([{ date: '2026-12-14', summary: { total: { amount: 1, people: 1 } } }]);
  await old;
  assert.equal(page.dailyOverview.value.rows[0].summary.total.amount, 99);
  assert.ok(page.dashboard.value.refreshed);
});

test('今日/昨日总毛利一次读取两天，独立于速览展示零值与缺失', async () => {
  const queries = [];
  const page = createPage({ overrides: {
    receiptItemsApi: { read: async (query) => {
      queries.push(query);
      return { data: { days: [
        { period: '2026-12-11', source: 'daily', profitCents: 0 },
        { period: '2026-12-10', source: 'items', profitCents: -250 }
      ] } };
    } }
  } });
  const loading = page.load({ refreshDaily: true });
  page.pendingDashboards[0].resolve({ data: {} });
  page.pendingDaily.resolve([{ date: '2026-12-11', summary: null }, { date: '2026-12-10', error: '速览失败' }]);
  page.pendingSession.resolve({ data: page.sessionUser.value });
  await loading;
  assert.deepEqual(queries, [{ from: '2026-12-10', to: '2026-12-11', today: '2026-12-11' }]);
  assert.deepEqual(page.dailyRows.value.map((row) => [row.profitStatus, row.profitCents]), [
    ['ready', 0], ['ready', -250]
  ]);
});

test('毛利未填或加载失败时保持速览并回退占位', async () => {
  const empty = createPage({ overrides: { receiptItemsApi: { read: async () => ({ data: { days: [] } }) } } });
  const loading = empty.load({ refreshDaily: true });
  empty.pendingDashboards[0].resolve({ data: {} });
  empty.pendingDaily.resolve([{ date: '2026-12-11', summary: null }, { date: '2026-12-10', summary: null }]);
  empty.pendingSession.resolve({ data: empty.sessionUser.value });
  await loading;
  assert.deepEqual(empty.dailyRows.value.map((row) => [row.profitStatus, row.profitCents]), [
    ['ready', null], ['ready', null]
  ]);
  assert.equal(empty.dailyOverview.value.rows.length, 2);

  const failed = createPage({ overrides: { receiptItemsApi: { read: async () => ({ error: '断线', status: 0 }) } } });
  const failing = failed.load({ refreshDaily: true });
  failed.pendingDashboards[0].resolve({ data: {} });
  failed.pendingDaily.resolve([{ date: '2026-12-11', summary: null }]);
  failed.pendingSession.resolve({ data: failed.sessionUser.value });
  await failing;
  assert.equal(failed.dailyRows.value[0].profitStatus, 'error');
  assert.equal(failed.dailyProfits.value.error, '毛利加载失败');
});

test('毛利未就绪时 onShow 不跳过加载，旧响应失效且写入后一起刷新', async () => {
  const dashboards = [];
  const daily = [];
  const reads = [];
  const page = createPage({ overrides: {
    loadDashboard: () => {
      const request = deferred();
      dashboards.push(request);
      return request.promise;
    },
    loadDailyOverview: () => {
      const request = deferred();
      daily.push(request);
      return request.promise;
    },
    receiptItemsApi: { read: () => {
      const request = deferred();
      reads.push(request);
      return request.promise;
    } }
  } });
  const first = page.load({ refreshDaily: true });
  dashboards[0].resolve({ data: { generation: 1 } });
  daily[0].resolve([{ date: '2026-12-11', summary: null }]);
  await new Promise(setImmediate);
  assert.equal(page.dailyRows.value[0].profitStatus, 'loading');

  page.state.hide();
  page.state.show();
  assert.equal(dashboards.length, 2);
  assert.equal(daily.length, 2);
  assert.equal(reads.length, 2);
  reads[0].resolve({ data: { days: [{ period: '2026-12-11', profitCents: 100 }] } });
  dashboards[1].resolve({ data: { generation: 2 } });
  daily[1].resolve([{ date: '2026-12-11', summary: null }]);
  reads[1].resolve({ data: { days: [{ period: '2026-12-11', profitCents: 900 }] } });
  await first;
  await new Promise(setImmediate);
  assert.equal(page.dashboard.value.generation, 2);
  assert.equal(page.dailyProfits.value.days['2026-12-11'].profitCents, 900);
  assert.equal(page.dailyRows.value[0].profitCents, 900);

  page.state.mutation += 1;
  page.state.hide();
  page.state.show();
  assert.equal(dashboards.length, 3);
  assert.equal(daily.length, 3);
  assert.equal(reads.length, 3);
  dashboards[2].resolve({ data: { generation: 3 } });
  daily[2].resolve([{ date: '2026-12-11', summary: null }]);
  reads[2].resolve({ data: { days: [] } });
  await new Promise(setImmediate);
  assert.equal(page.dashboard.value.generation, 3);
  assert.equal(page.dailyRows.value[0].profitStatus, 'ready');
  assert.equal(page.dailyRows.value[0].profitCents, null);
});

test('今日卡片仅按收款总额对比昨日全天，涨跌保留一位小数，无基数时隐藏', () => {
  const day = (amount) => ({ summary: { total: { amount, people: 3 } } });
  const change = (current, previous) => dailyAmountChange([day(current), day(previous)]);
  assert.deepEqual(change(421.5, 694.5), { direction: 'down', text: '↓ 39.3%', description: '下降39.3%' });
  assert.deepEqual(change(120.01, 100), { direction: 'up', text: '↑ 20.0%', description: '增长20.0%' });
  assert.equal(change(0, 100).text, '↓ 100.0%');
  assert.equal(change(0.1 + 0.2, 0.3).text, '持平');
  assert.equal(change(10, 0), null);
  assert.equal(change(0, 0), null);
  assert.equal(dailyAmountChange([day(1), { error: '断线' }]), null);
  assert.equal(dailyAmountChange([{ summary: null }, day(1)]), null);
  assert.equal(dailyAmountChange(null), null);
});

test('同比去年曲线默认关闭，开启按需拉取并缓存，切到毛利指标自动关闭', async () => {
  const queries = [];
  const rows = Array.from({ length: 31 }, (_, index) => ({
    period: `2025-12-${String(index + 1).padStart(2, '0')}`,
    summary: { total: { amount: 100 + index, people: 2 } }
  }));
  const page = createPage({ overrides: {
    createTrendBatcher,
    receiptApi: { trends: async (list) => {
      queries.push(list);
      return { data: list.map((query) => query.parentPeriod === '2025-12' ? rows : []) };
    } }
  } });
  assert.equal(page.showYoy.value, false);

  await page.toggleYoy();
  assert.equal(page.showYoy.value, true);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0], [{ dimension: 'day', parentPeriod: '2025-12' }]);
  assert.ok(page.yoyPoints.value.some((point) => point.value === 100));

  await page.toggleYoy();
  assert.equal(page.showYoy.value, false);
  await page.toggleYoy();
  assert.equal(page.showYoy.value, true);
  assert.equal(queries.length, 1, '缓存命中后重复开关不再请求');

  page.changeMetric('profit');
  assert.equal(page.metric.value, 'profit');
  assert.equal(page.showYoy.value, false);
  await page.toggleYoy();
  assert.equal(page.showYoy.value, false, '毛利指标下不开启同比曲线');
});

test('经营趋势支持环比上期：拉取前一日对比、缓存复用、与同比互斥、切毛利关闭', async () => {
  const queries = [];
  const makeRows = (month) => Array.from({ length: 31 }, (_, index) => ({
    period: `${month}-${String(index + 1).padStart(2, '0')}`,
    summary: { total: { amount: month === '2026-11' ? 50 + index : 100 + index, people: 2 } }
  }));
  const page = createPage({ overrides: {
    createTrendBatcher,
    receiptApi: { trends: async (list) => {
      queries.push(list);
      return { data: list.map((query) => {
        if (query.dimension === 'day' && query.parentPeriod === '2026-11') return makeRows('2026-11');
        if (query.dimension === 'day' && (query.parentPeriod === '2026-12' || query.parentPeriod === '2025-12')) return makeRows(query.parentPeriod);
        if (query.dimension === 'month') return [{ period: '2026-11', summary: { total: { amount: 800, people: 20 } } }, { period: '2026-12', summary: { total: { amount: 900, people: 20 } } }];
        return [];
      }) };
    } }
  } });
  assert.equal(page.showMom.value, false);
  assert.equal(page.momBaseLabel.value, '前一日');

  await page.toggleMom();
  assert.equal(page.showMom.value, true);
  assert.ok(queries.length >= 1);
  const flatPeriods = queries.flat().filter((q) => q.dimension === 'day').map((q) => q.parentPeriod).sort();
  assert.deepEqual(flatPeriods, ['2026-11', '2026-12'], '环比包含月初前一天，需跨月查询上月与本月');
  assert.ok(page.momPoints.value.some((point) => point.period === '2026-11-30'));

  await page.toggleMom();
  await page.toggleMom();
  assert.equal(queries.length, 1, '环比缓存命中后重复开关不再请求');

  // 环比开启时开同比，环比自动关闭；再开环比，同比自动关闭（互斥）
  await page.toggleYoy();
  assert.equal(page.showYoy.value, true);
  assert.equal(page.showMom.value, false);
  await page.toggleMom();
  assert.equal(page.showMom.value, true);
  assert.equal(page.showYoy.value, false);

  page.filters.range = 'last12';
  assert.equal(page.momBaseLabel.value, '上月');
  page.filters.range = 'current';
  page.changeMetric('profit');
  assert.equal(page.showMom.value, false);
  await page.toggleMom();
  assert.equal(page.showMom.value, false, '毛利指标下不开启环比曲线');
});

test('设置胶囊改为直接注销，点击执行 signOut 并回到登录页', async () => {
  assert.match(page, /@tap="logout">注销<\/view>/);
  assert.doesNotMatch(page, /openSettingsMenu|>设置<\/view>/);

  let signOutCount = 0;
  const relaunches = [];
  const pageInstance = createPage({ overrides: {
    signOut: async () => { signOutCount += 1; return {}; },
    uni: { showToast() {}, reLaunch: (options) => relaunches.push(options.url) }
  } });
  await pageInstance.logout();
  assert.equal(signOutCount, 1);
  assert.deepEqual(relaunches, ['/pages/login/index']);
  assert.equal(pageInstance.leaving.value, false);
});

test('首页顺序为今昨实时、维度筛选、周期概览；本月预估仅当月显示，年度对比文案精简', () => {
  const todayIdx = page.indexOf('class="overlay-card"');
  const tabsIdx = page.indexOf('class="hero-tabs"');
  const periodIdx = page.indexOf('class="hero-period"');
  const amountIdx = page.indexOf('class="hero-amount"');
  const yearTitleIdx = page.indexOf('class="hero-amount hero-amount--year"');
  const yearChipsIdx = page.indexOf('class="hero-years"');
  assert.ok(todayIdx > 0 && todayIdx < tabsIdx, '今日卡位于筛选上方');
  assert.ok(tabsIdx < periodIdx, '时间胶囊后紧跟周期筛选');
  assert.ok(periodIdx < amountIdx, '周期筛选完成后才是大金额展示区');
  assert.ok(tabsIdx < yearTitleIdx && yearTitleIdx < yearChipsIdx, '年度对比标题位于年份选择上方');
  assert.doesNotMatch(page, /period-bar|year-bar/, '趋势卡内不再重复月份/年份筛选');
  assert.equal(page.match(/class="kpi-grid"/g)?.length, 1, '每个周期只渲染一组指标卡');
  assert.doesNotMatch(page, /hero--with-kpis/, 'KPI 不再上浮叠压头部，不再预留叠层留白');
  assert.match(page, /v-if="summary" class="kpi-grid" :class="\{ 'kpi-grid--3': !monthProjection \}"/);
  assert.match(page, /v-if="monthProjection" id="projection-anchor"/);
  assert.match(page, /<view v-if="isYearComparison" class="hero-amount hero-amount--year">年度收款对比<\/view>/);
  assert.equal(page.match(/>年度收款对比<\/view>/g)?.length, 1, '年度对比只渲染一个大号标题');
  assert.doesNotMatch(page, /下方查看趋势与渠道对比/);
});

test('首页 Hero 概览上下留白一致，下方内容区不再叠加顶部内边距', () => {
  const style = page.match(/<style[^>]*>([\s\S]*?)<\/style>/)[1];
  const rule = (selector) => {
    const escaped = selector.replace(/[.*]/g, '\\$&');
    const match = style.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
    assert.ok(match, `未找到样式规则 ${selector}`);
    return match[1];
  };
  const heroBottom = Number(rule('.hero').match(/padding:\s*20rpx 24rpx (\d+)rpx/)[1]);
  const filterToTitle = Number(rule('.hero-label').match(/margin-top:\s*(\d+)rpx/)[1]);
  assert.equal(filterToTitle, heroBottom, '筛选条到标题与概览到底部的留白一致');
  assert.match(rule('.dash-body'), /padding:\s*0\s+var\(--ui-gutter\)/, '内容区不额外叠加顶部内边距');
});

test('查看毛利趋势切换为毛利指标并把趋势卡滚动到视口居中位置', async () => {
  const scrolls = [];
  const selectors = [];
  const createUni = (rect, viewport, windowHeight) => ({
    showToast() {},
    getWindowInfo: () => ({ windowHeight }),
    pageScrollTo: (options) => scrolls.push(options),
    createSelectorQuery() {
      const query = {
        select(selector) { selectors.push(selector); return query; },
        boundingClientRect() { return query; },
        selectViewport() { return query; },
        scrollOffset() { return query; },
        exec(callback) { callback([rect, viewport]); }
      };
      return query;
    }
  });

  const pageInstance = createPage({ overrides: { uni: createUni({ top: 140, height: 400 }, { scrollTop: 300 }, 800) } });
  await pageInstance.showProfitTrend();
  assert.equal(pageInstance.metric.value, 'profit');
  assert.deepEqual(selectors, ['#trend-section']);
  assert.equal(scrolls.length, 1);
  assert.equal(scrolls[0].scrollTop, 240, '趋势卡中心对齐视口中心（300 + 140 - (800 - 400) / 2）');
  assert.equal(scrolls[0].duration, 300);
  assert.equal(scrolls[0].selector, undefined, '不再把趋势卡贴顶定位');

  const tallPage = createPage({ overrides: { uni: createUni({ top: 10, height: 600 }, { scrollTop: 0 }, 1200) } });
  await tallPage.showProfitTrend();
  assert.equal(scrolls[1].scrollTop, 0, '目标居中偏移为负时滚动位置不小于 0');
});

test('首页采用全局渐变背景、全宽周期选择器与带边框居中 KPI 容器（无负边距叠压）', async () => {
  const app = await readFile(new URL('../miniprogram/src/App.vue', import.meta.url), 'utf8');
  const gradientTokens = app.match(/--app-dash-page-bg:\s*([^;]+);/g) || [];
  assert.equal(gradientTokens.length, 2, '明暗两套主题均定义看板全局渐变变量');
  assert.ok(gradientTokens[0].includes('#10243a') && gradientTokens[0].includes('#15574f') && gradientTokens[0].includes('#ffffff'));
  assert.ok(gradientTokens[1].includes('#0c1720') && gradientTokens[1].includes('#0f3d38') && gradientTokens[1].includes('#0d1418'));

  const style = page.match(/<style[^>]*>([\s\S]*?)<\/style>/)[1];
  const rule = (selector) => {
    const escaped = selector.replace(/[.*]/g, '\\$&');
    const match = style.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
    assert.ok(match, `未找到样式规则 ${selector}`);
    return match[1];
  };

  assert.match(rule('.dashboard-page'), /background:\s*var\(--app-dash-page-bg/);
  assert.match(rule('.hero'), /background:\s*transparent/);
  assert.doesNotMatch(rule('.hero'), /linear-gradient/);

  const period = rule('.hero-period');
  assert.match(period, /box-sizing:\s*border-box/);
  assert.match(period, /width:\s*100%/);
  assert.match(period, /rgba\(255,255,255,\.11\)/);
  assert.match(rule('.hp-label'), /text-align:\s*center/);
  assert.match(rule('.hp-range'), /text-align:\s*center/);

  const grid = rule('.kpi-grid');
  assert.doesNotMatch(grid, /margin-top:\s*-/);
  assert.match(grid, /background:\s*var\(--app-card\)/);
  assert.match(grid, /border:\s*1rpx solid var\(--app-border\)/);
  assert.match(grid, /border-radius:\s*24rpx/);
  assert.match(grid, /padding:\s*24rpx/);

  const kpi = rule('.kpi');
  assert.match(kpi, /align-items:\s*center/);
  assert.match(kpi, /justify-content:\s*center/);
  assert.match(kpi, /background:\s*var\(--app-profit-bg\)/);
  assert.match(rule('.kpi-label'), /text-align:\s*center/);
  assert.match(rule('.kpi-label'), /font-size:\s*24rpx/);
  assert.match(rule('.kpi-value'), /text-align:\s*center/);
});

test('毛利切到年度对比后各年月与各年汇总分别取同期、全年及本年至昨天，笔数保持单位', async () => {
  const instance = createPage();
  instance.changeMetric('profit');
  instance.changeRange('yearCompare');
  const selection = instance.pendingDashboards[0].selection;
  const summary = Object.fromEntries(['wechat', 'alipay', 'cash', 'other', 'total'].map((key) =>
    [key, { amount: key === 'wechat' || key === 'total' ? 100 : 0, people: key === 'wechat' || key === 'total' ? 2 : 0 }]));
  instance.dashboard.value = (await loadDashboard(selection, async ({ dimension }) => ({
    data: dimension === 'month' ? [{ period: '2025-01', summary }, { period: '2026-01', summary }] : []
  }))).data;
  assert.equal(instance.chart.value, null);
  instance.profitResult.value = { days: [
    { period: '2025-12-11', profitCents: -123 },
    { period: '2025-12-31', profitCents: 2000 },
    { period: '2026-12-10', profitCents: 0 },
    { period: '2026-12-11', profitCents: 500 }
  ] };
  assert.deepEqual(instance.chart.value.series.map((series) => series.points.at(-1).value), [-1.23, 5]);
  instance.changeYearView('annual');
  assert.deepEqual(instance.annualSummaryRows.value.map((row) => row.text), ['¥18.77', '¥0.00']);
  assert.equal(instance.chart.value.series[0].label, '毛利');
  instance.profitResult.value = { days: [] };
  assert.deepEqual(instance.annualSummaryRows.value.map((row) => row.text), ['未录入', '未录入']);
  instance.changeMetric('people');
  assert.deepEqual(instance.annualSummaryRows.value.map((row) => row.text), ['2 笔', '2 笔']);
  instance.changeMetric('amount');
  assert.deepEqual(instance.annualSummaryRows.value.map((row) => row.text), ['¥100.00', '¥100.00']);
});
