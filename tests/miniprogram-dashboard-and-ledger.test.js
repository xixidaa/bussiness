import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDashboardSummary, sumDashboardRows } from '../client/src/utils/dashboard.js';
import { dashboardTrend, loadDailyOverview, loadDailyProfit, loadDashboard, monthToDateComparison, todayEntryTarget } from '../miniprogram/src/services/dashboard.js';
import { filterLedgerRows, ledgerQuery, parseLedgerFilters } from '../miniprogram/src/services/ledger.js';

function row(period, amount, people = 0, cash = 0) {
  const summary = emptyDashboardSummary();
  summary.wechat = { amount, people };
  summary.cash.amount = cash;
  return { period, summary: sumDashboardRows([{ summary }]) };
}

test('今日无记录时新建，单渠道时携带原记录 ID 进入编辑', async () => {
  const day = '2026-12-13';
  const records = [];
  const list = async (query) => {
    assert.deepEqual(query, { granularity: 'day', period: day });
    return { data: records };
  };
  const create = await todayEntryTarget(day, undefined, list, assert.fail);
  assert.equal(create.url, '/pages/entry/edit?from=dashboard&granularity=day&period=2026-12-13');
  records.push({ id: 'original', channel: 'cash', amount: 100, remark: '保留原备注' });
  const edit = await todayEntryTarget(day, undefined, list, assert.fail);
  assert.equal(edit.url, create.url + '&channel=cash&id=original');
});

test('今日多渠道按固定顺序选择，点击渠道直接定位，取消选择不跳转', async () => {
  const day = '2026-12-13';
  const list = async () => ({ data: [{ id: 'a', channel: 'other' }, { id: 'b', channel: 'alipay' }] });
  const selected = await todayEntryTarget(day, undefined, list, async (options) => {
    assert.deepEqual(options.map((option) => option.label), ['支付宝', '其他']);
    return options[1].value;
  });
  assert.match(selected.url, /&channel=other&id=a$/);
  const direct = await todayEntryTarget(day, 'alipay', list, assert.fail);
  assert.match(direct.url, /&channel=alipay&id=b$/);
  assert.equal(await todayEntryTarget(day, undefined, list, async () => null), null);
});

test('今日渠道已被删除或明细请求失败时，不误入新建或其他渠道', async () => {
  const day = '2026-12-13';
  const stale = await todayEntryTarget(day, 'wechat', async () => ({ data: [] }), assert.fail);
  assert.match(stale.error, /记录已变更/);
  const failed = await todayEntryTarget(day, undefined, async () => ({ error: '加载失败' }), assert.fail);
  assert.deepEqual(failed, { error: '加载失败' });
});

async function loadMonth(today, monthly, daily, period = today.slice(0, 7)) {
  const queries = [];
  const result = await loadDashboard({ range: 'current', period, dimension: 'month', today }, async (query) => {
    queries.push(query);
    if (query.dimension === 'month') return { data: monthly };
    const data = daily[query.parentPeriod];
    return Array.isArray(data) || !data ? { data: data ?? [] } : data;
  });
  return { ...result, queries };
}

test('按月看板只为本月提供同日环比与同比，保留历史月的整月汇总', async () => {
  const monthly = [row('2026-03', 360, 36), row('2026-02', 400, 40), row('2025-03', 120, 12)];
  const daily = {
    '2026-03': [row('2026-03-08', 30, 3), row('2026-03-09', 90, 9), row('2026-03-10', 240, 24)],
    '2026-02': [row('2026-02-09', 60, 6), row('2026-02-10', 340, 34)],
    '2025-03': [row('2025-03-01', 100, 10), row('2025-03-20', 20, 2)]
  };
  const { data, queries } = await loadMonth('2026-03-09', monthly, daily);
  assert.deepEqual(queries.map(({ dimension, parentPeriod }) => [dimension, parentPeriod]), [
    ['month', undefined], ['day', '2026-03'], ['day', '2026-02'], ['day', '2025-03']
  ]);
  assert.equal(data.monthToDate.current.end, '2026-03-09');
  assert.deepEqual(data.monthToDate.current.summary.total, { amount: 120, people: 12 });
  const { status, rows } = monthToDateComparison(data.monthToDate, 'all');
  assert.equal(status, 'present');
  assert.deepEqual(rows.map(({ end, value, percent }) => [end, value, percent]), [
    ['2026-02-09', 60, 100], ['2025-03-09', 100, 20]
  ]);

  const historical = await loadMonth('2026-03-09', monthly, daily, '2026-02');
  assert.equal(historical.data.monthToDate, null);
  assert.equal(historical.data.scope.summary.total.amount, 400);
  assert.equal(historical.queries.length, 2);
});

test('本月同期取对照月的实际月末，基期按月末汇总，无须请求日明细', async () => {
  const monthly = [row('2024-02', 70), row('2024-01', 100), row('2023-02', 50)];
  const { data, queries } = await loadMonth('2024-02-29', monthly, {
    '2024-01': [row('2024-01-29', 100)]
  });
  const { current } = data.monthToDate;
  assert.equal(current.end, '2024-02-29');
  assert.equal(current.summary.total.amount, 70);
  assert.deepEqual(queries.map(({ parentPeriod }) => parentPeriod), [undefined, '2024-02', '2024-01']);
  assert.deepEqual(monthToDateComparison(data.monthToDate, 'all').rows.map(({ end, percent }) => [end, percent]), [
    ['2024-01-29', -30], ['2023-02-28', 40]
  ]);
});

test('本月同期区分渠道仅有月汇总、对照加载失败、零基数及无同期记录', async () => {
  const monthly = [row('2026-05', 90, 9, 30), row('2026-04', 0, 3, 20), row('2025-05', 100)];
  const { data } = await loadMonth('2026-05-09', monthly, {
    '2026-05': [row('2026-05-09', 90, 9)],
    '2026-04': [row('2026-04-09', 0, 3)],
    '2025-05': { error: '模拟错误', status: 503 }
  });
  assert.equal(data.scope.summary.total.amount, 120);
  assert.equal(monthToDateComparison(data.monthToDate, 'all').status, 'incomplete');
  assert.equal(monthToDateComparison(data.monthToDate, 'cash').status, 'incomplete');
  const wechat = monthToDateComparison(data.monthToDate, 'wechat');
  assert.equal(wechat.status, 'present');
  assert.deepEqual(wechat.rows.map(({ previousStatus, value, percent }) => [previousStatus, value, percent]), [
    ['present', 0, null], ['error', null, null]
  ]);
  assert.deepEqual(monthToDateComparison(data.monthToDate, 'alipay').rows.map(({ previousStatus }) => previousStatus), ['missing', 'error']);
});

test('趋势数据仅标记今日点，避免未完结数据被当作完整交易日', async () => {
  const today = '2026-05-06';
  const monthly = [row('2026-05', 300, 30)];
  const daily = { '2026-05': [row('2026-05-05', 200, 20), row('2026-05-06', 100, 10)] };
  const { data } = await loadMonth(today, monthly, daily);
  const chart = dashboardTrend(data, { metric: 'amount', channel: 'all', showChannels: false, channels: [] });
  const todayPoints = chart.series[0].points.filter(({ isToday }) => isToday);
  assert.deepEqual(todayPoints.map(({ period }) => period), [today]);
  assert.equal(chart.series[0].points.at(-1).period, today);

  const monthlyTrend = dashboardTrend({ ...data, selection: { ...data.selection, range: 'last12', dimension: 'month' } },
    { metric: 'amount', channel: 'all', showChannels: false, channels: [] });
  assert.equal(monthlyTrend.series[0].points.every(({ isToday }) => isToday === false), true);
});

test('今日和昨日在同月只取一次日趋势，未录入的日期保持空值', async () => {
  const queries = [];
  const record = row('2026-05-06', 100, 4, 25);
  const rows = await loadDailyOverview('2026-05-06', async (query) => {
    queries.push(query);
    return { data: [record, row('2026-05-04', 20)] };
  });
  assert.deepEqual(queries, [{ dimension: 'day', parentPeriod: '2026-05' }]);
  assert.deepEqual(rows, [{ date: '2026-05-06', summary: record.summary }, { date: '2026-05-05', summary: null }]);
});

test('今日和昨日跨年按实际日期获取，单侧网络失败后另一侧仍可查看', async () => {
  const record = row('2026-12-31', 19, 1);
  const rows = await loadDailyOverview('2027-01-01', async ({ parentPeriod }) => parentPeriod === '2027-01'
    ? { error: '模拟断线', status: 0 }
    : { data: [record] });
  assert.deepEqual(rows, [{ date: '2027-01-01', error: '模拟断线' }, { date: '2026-12-31', summary: record.summary }]);
});

test('今日和昨日毛利一次读取两天，跨月跨年与闰日按实际前一天', async () => {
  const queries = [];
  const read = async (query) => {
    queries.push(query);
    return { data: { days: [
      { period: query.today, source: 'daily', profitCents: 0 },
      { period: query.from, source: 'items', profitCents: -250 }
    ] } };
  };
  const result = await loadDailyProfit('2027-01-01', read);
  assert.deepEqual(queries, [{ from: '2026-12-31', to: '2027-01-01', today: '2027-01-01' }]);
  assert.equal(result.days['2027-01-01'].source, 'daily');
  assert.equal(result.days['2027-01-01'].profitCents, 0);
  assert.equal(result.days['2026-12-31'].profitCents, -250);
  assert.equal(result.days['2026-12-30'], undefined);

  assert.deepEqual((await loadDailyProfit('2026-03-01', read)).days, {
    '2026-03-01': { period: '2026-03-01', source: 'daily', profitCents: 0 },
    '2026-02-28': { period: '2026-02-28', source: 'items', profitCents: -250 }
  });
  assert.deepEqual(queries[1], { from: '2026-02-28', to: '2026-03-01', today: '2026-03-01' });
  const leap = await loadDailyProfit('2024-03-01', read);
  assert.deepEqual(queries[2], { from: '2024-02-29', to: '2024-03-01', today: '2024-03-01' });
  assert.equal(leap.days['2024-02-29'].profitCents, -250);

  const failure = await loadDailyProfit('2026-12-11', async () => ({ error: '模拟断线', status: 0 }));
  assert.deepEqual(failure, { error: '模拟断线' });
});

const inputs = { dateMode: 'single', start: '', end: '', remark: '', min: '', max: '' };

test('台账按单日、单月及同父级时间段查询，跨月和单侧时间段使用最少查询条件', () => {
  assert.deepEqual(ledgerQuery({ granularity: 'day', parentPeriod: '2026-12' }),
    { granularity: 'day', parentPeriod: '2026-12' });
  const scope = { granularity: 'day', parentPeriod: '2026-12', channel: 'wechat' };
  const query = (filters) => ledgerQuery({ ...scope, ...parseLedgerFilters({ ...inputs, ...filters }) });
  assert.deepEqual(query({}), { granularity: 'day', parentPeriod: '2026-12', channel: 'wechat' });
  assert.deepEqual(query({ start: '2026-12-01' }), { granularity: 'day', period: '2026-12-01', channel: 'wechat' });
  assert.deepEqual(query({ dateMode: 'range', start: '2026-11-03', end: '2026-11-07' }),
    { granularity: 'day', parentPeriod: '2026-11', channel: 'wechat' });
  assert.deepEqual(query({ dateMode: 'range', start: '2026-11-30', end: '2026-12-01' }),
    { granularity: 'day', channel: 'wechat' });
  assert.deepEqual(query({ dateMode: 'range', end: '2026-11-30' }), { granularity: 'day', channel: 'wechat' });
  assert.deepEqual(ledgerQuery({ ...scope, granularity: 'month', channel: 'all', start: '2026-11', end: '2026-11' }),
    { granularity: 'month', period: '2026-11' });
});

test('台账校验区间上下界，只汇总命中备注、金额和日期的全部原始记录', () => {
  assert.match(parseLedgerFilters({ ...inputs, dateMode: 'range', start: '2026-12-01', end: '2026-11-30' }).error, /开始日期/);
  assert.match(parseLedgerFilters({ ...inputs, min: '101', max: '100' }).error, /最低金额/);
  assert.match(parseLedgerFilters({ ...inputs, min: '-1' }).error, /有效的金额/);
  assert.equal(parseLedgerFilters({ ...inputs, min: '0' }).min, 0);
  const filters = parseLedgerFilters({ ...inputs, dateMode: 'range', start: '2026-11-30', end: '2026-12-01',
    remark: ' VIP ', min: '0.10', max: '1.10' });
  const eligible = [
    ...Array.from({ length: 21 }, (_, index) => ({ id: index, period: '2026-12-01', amount: 0.1, people: 1, remark: '活动 ViP' })),
    { id: 22, period: '2026-11-30', amount: 1.1, people: 2, remark: 'VIP' }
  ];
  const extra = [
    { ...eligible[0], period: '2026-11-29' }, { ...eligible[0], period: '2026-12-02' },
    { ...eligible[0], amount: 1.11 }, { ...eligible[0], remark: '普通活动' }
  ];
  assert.deepEqual(filterLedgerRows([...eligible, ...extra], filters), { records: eligible, amount: 3.2, people: 23 });
  assert.deepEqual(filterLedgerRows(extra, filters), { records: [], amount: 0, people: 0 });
});

test('台账月记录按有效金额和笔数统计，金额范围也按有效金额筛选', () => {
  const rows = [
    { id: 'month', period: '2026-06', amount: 100, people: 10, remark: '', effectiveAmount: 30, effectivePeople: 3 },
    { id: 'derived', period: '2026-07', amount: 20, people: 2, remark: '' }
  ];
  const filters = parseLedgerFilters({ ...inputs, min: '25', max: '40' });
  assert.deepEqual(filterLedgerRows(rows, filters), { records: [rows[0]], amount: 30, people: 3 });
});
