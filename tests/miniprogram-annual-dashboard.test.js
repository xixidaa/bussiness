import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDashboardSummary, sumDashboardRows } from '../client/src/utils/dashboard.js';
import { annualChannelAnalysis, annualTrend, yearColor } from '../miniprogram/src/services/annual-dashboard.js';
import { loadDashboard } from '../miniprogram/src/services/dashboard.js';
import { channels } from '../miniprogram/src/services/period.js';

function row(period, wechat, people = 0, cash = 0) {
  const summary = emptyDashboardSummary();
  summary.wechat = { amount: wechat, people };
  summary.cash.amount = cash;
  return { period, summary: sumDashboardRows([{ summary }]) };
}

async function load(years, today, months, days = {}) {
  const queries = [];
  const { data } = await loadDashboard({ range: 'yearCompare', years, today }, async (query) => {
    queries.push(query);
    const periods = query.parentPeriods || [query.parentPeriod];
    return { data: query.dimension === 'month' ? months : periods.flatMap((period) => days[period] ?? []) };
  });
  const dailyQueries = queries.filter((query) => query.dimension === 'day')
    .flatMap((query) => query.parentPeriods || [query.parentPeriod]).sort();
  return { data, queries, dailyQueries };
}

const trend = (data, yearView = 'monthly', metric = 'amount', channel = 'all') =>
  annualTrend(data, { yearView, metric, channel });

test('年度多选以各自的上一自然年为基期，单选颜色一致，历史年份统计全年', async () => {
  const months = [
    row('2021-01', 100, 10), row('2022-01', 125, 0),
    row('2023-03', 120, 0), row('2024-03', 90, 9),
    row('2025-12', 400, 10), row('2026-12', 700, 15)
  ];
  const { data, queries } = await load(['2026', '2022', '2024'], '2027-04-15', months);
  assert.deepEqual(queries, [{ dimension: 'month' }]);
  assert.equal(data.cutoff, '12-31');
  const annual = trend(data, 'annual');
  assert.deepEqual(annual.labels, ['2022', '2024', '2026']);
  assert.deepEqual(annual.series[0].points.map(({ value, yoy }) => [value, yoy]), [[125, 25], [90, -25], [700, 75]]);
  const people = trend(data, 'annual', 'people').series[0].points;
  assert.deepEqual(people.map(({ value, yoy }) => [value, yoy]), [[0, -100], [9, null], [15, 50]]);
  assert.equal(people[1].previousStatus, 'present');
  assert.equal(trend(data).preferredIndex, 11);

  const single = (await load(['2024'], '2027-04-15', months)).data;
  assert.deepEqual(trend(single).series.map(({ color }) => color), [yearColor('2024')]);
  assert.equal(trend(single).series[0].color, annual.series[0].points[1].color);
  assert.equal(trend(single).preferredIndex, 2);
  assert.equal(trend(single).series[0].points[1].value, null);
});

test('本年柱截至昨日，历史柱及其基期统计全年，上年同期与上年全年分别计算', async () => {
  const months = [
    row('2021-11', 100, 10), row('2021-12', 100, 10),
    row('2022-11', 120, 12), row('2022-12', 130, 13),
    row('2024-11', 200, 20), row('2024-12', 200, 20),
    row('2025-11', 300, 30), row('2025-12', 200, 20),
    row('2026-01', 25, 2), row('2026-11', 600, 60), row('2026-12', 999, 90)
  ];
  const days = {
    '2021-11': [row('2021-11-15', 40, 4), row('2021-11-16', 60, 6)],
    '2022-11': [row('2022-11-15', 60, 6), row('2022-11-16', 60, 6)],
    '2024-11': [row('2024-11-15', 80, 8), row('2024-11-16', 120, 12)],
    '2025-11': [row('2025-11-14', 100, 10), row('2025-11-15', 50, 5), row('2025-11-16', 150, 15)],
    '2026-11': [row('2026-11-14', 200, 20), row('2026-11-15', 150, 15), row('2026-11-16', 250, 25)]
  };
  const { data, dailyQueries, queries } = await load(['2022', '2025', '2026'], '2026-11-15', months, days);
  assert.deepEqual(dailyQueries, ['2021-11', '2022-11', '2024-11', '2025-11', '2026-11']);
  assert.equal(queries.filter((query) => query.dimension === 'day').length, 1);
  assert.equal(data.annualCutoff, '11-14');
  assert.deepEqual(trend(data, 'annual').series[0].points.map(({ period, value, yoy }) => [period, value, yoy]),
    [['2022', 250, 25], ['2025', 500, 25], ['2026', 225, 125]]);
  assert.deepEqual(trend(data, 'annual', 'people').series[0].points.map(({ value, yoy }) => [value, yoy]),
    [[25, 25], [50, 25], [22, 120]]);

  const monthly = trend(data);
  assert.equal(monthly.labels.at(-1), '11月');
  assert.equal(monthly.series[2].points[10].value, 350);
  assert.equal(monthly.preferredIndex, 10);
  const mix = annualChannelAnalysis(data, '2026', 'all', channels);
  assert.equal(mix.total, 225);
  assert.equal(mix.rows[0].previousValue, 100);
  assert.equal(mix.rows[0].yoy, 125);
  assert.equal(mix.rows[0].useFullYear, false);
  assert.equal(mix.rows[0].previousLabel, '2025 年 1/1 至 11/14');
  assert.equal(annualChannelAnalysis(data, '2025', 'all', channels).total, 500);
});

test('月初汇总至上月末，元旦本年无已结束日期', async () => {
  const months = [
    row('2025-11', 50, 5), row('2025-12', 100, 10),
    row('2026-01', 20, 2), row('2026-11', 80, 8), row('2026-12', 999, 90)
  ];
  const december = await load(['2025', '2026'], '2026-12-01', months, {
    '2025-12': [row('2025-12-01', 100, 10)],
    '2026-12': [row('2026-12-01', 999, 90)]
  });
  assert.equal(december.data.annualCutoff, '11-30');
  // 截止月在汇总返回前预取，包含可能没有记录的上一自然年。
  assert.deepEqual(december.dailyQueries, ['2024-12', '2025-12', '2026-12']);
  assert.deepEqual(trend(december.data, 'annual').series[0].points.map(({ value, yoy }) => [value, yoy]),
    [[150, null], [100, 100]]);

  const january = await load(['2025', '2026'], '2026-01-01', months, {
    '2026-01': [row('2026-01-01', 20, 2)]
  });
  assert.equal(january.data.annualCutoff, null);
  assert.deepEqual(trend(january.data, 'annual').series[0].points.map(({ value, yoy }) => [value, yoy]),
    [[150, null], [null, null]]);
  assert.equal(trend(january.data).series[1].points[0].value, 20);
});

test('闰日同比在平年取月末，平年二月末对照闰年时排除 29 日', async () => {
  const months = [row('2023-02', 100), row('2024-02', 150), row('2025-02', 100)];
  const leap = await load(['2024'], '2024-03-01', months);
  assert.equal(leap.data.annualCutoff, '02-29');
  assert.deepEqual(leap.dailyQueries, ['2023-03', '2024-03']);
  assert.equal(trend(leap.data, 'annual').series[0].points[0].yoy, 50);

  const regular = await load(['2025'], '2025-03-01', months, {
    '2024-02': [row('2024-02-28', 50), row('2024-02-29', 100)]
  });
  assert.equal(regular.data.annualCutoff, '02-28');
  assert.deepEqual(regular.dailyQueries, ['2024-02', '2024-03', '2025-03']);
  assert.equal(trend(regular.data, 'annual').series[0].points[0].yoy, 100);
  assert.ok(Math.abs(trend(regular.data).series[0].points[1].yoy + 100 / 3) < 1e-10);
});

test('截止月月汇总不可拆分，历史完整月份沿用汇总，同渠道有日明细时日明细优先', async () => {
  const months = [
    row('2025-01', 20, 0, 10), row('2026-01', 30, 0, 20),
    row('2025-04', 40, 0, 30), row('2026-04', 400, 0, 400)
  ];
  const { data } = await load(['2026'], '2026-04-08', months, {
    '2025-04': [row('2025-04-07', 40)],
    '2026-04': [row('2026-04-07', 100), row('2026-04-28', 300)]
  });
  const all = trend(data);
  assert.equal(all.preferredIndex, 0);
  assert.deepEqual(all.series[0].points[3], {
    period: '2026-04', status: 'incomplete', previousStatus: 'incomplete', hasData: false, value: null, yoy: null
  });
  assert.equal(trend(data, 'annual').series[0].points[0].value, null);
  assert.equal(trend(data, 'annual', 'amount', 'wechat').series[0].points[0].value, 130);
  assert.ok(Math.abs(trend(data, 'annual', 'amount', 'wechat').series[0].points[0].yoy - (70 / 60 * 100)) < 1e-10);

  const mix = annualChannelAnalysis(data, '2026', 'all', channels);
  assert.equal(mix.status, 'incomplete');
  assert.equal(mix.rows.find(({ key }) => key === 'wechat').percent, null);
  assert.equal(mix.rows.find(({ key }) => key === 'cash').status, 'incomplete');
  assert.equal(mix.rows.find(({ key }) => key === 'alipay').yoy, null);
  const filtered = annualChannelAnalysis(data, '2026', 'wechat', channels);
  assert.deepEqual(filtered.rows.map(({ key, value, percent }) => [key, value, percent]), [['wechat', 130, 100]]);

  const earlier = (await load(['2025'], '2026-04-08', months)).data;
  assert.deepEqual(annualChannelAnalysis(earlier, '2025', 'all', channels).rows.map(({ value, percent }) => [value, percent]),
    [[60, 60], [0, 0], [40, 40], [0, 0]]);
});

test('月末前一天缺日明细，月线取整月，年度渠道和年柱都不把整月作为截至昨日的数据', async () => {
  const { data, dailyQueries } = await load(['2026'], '2026-04-30', [row('2025-04', 30), row('2026-04', 90)]);
  assert.deepEqual(dailyQueries, ['2025-04', '2026-04']);
  assert.equal(trend(data, 'annual').series[0].points[0].status, 'incomplete');
  assert.equal(trend(data).series[0].points[3].value, 90);
  assert.equal(annualChannelAnalysis(data, '2026', 'all', channels).status, 'incomplete');
});

test('上年截止月仅有月汇总时对比上年全年，金额和笔数均排除今天', async () => {
  const { data } = await load(['2026'], '2026-04-08', [row('2025-04', 30, 3), row('2025-12', 90, 5), row('2026-04', 99, 11)], {
    '2026-04': [row('2026-04-07', 90, 10), row('2026-04-08', 9, 1)]
  });
  const point = trend(data, 'annual').series[0].points[0];
  assert.equal(point.value, 90);
  assert.equal(point.yoy, -25);
  assert.equal(point.previousValue, 120);
  assert.equal(point.previousLabel, '2025 年全年');
  assert.equal(point.useFullYear, true);
  assert.equal(trend(data, 'annual', 'people').series[0].points[0].yoy, 25);
  assert.equal(trend(data).preferredIndex, 3);
});

test('同渠道单独选基期，微信取同期、现金取全年、上年无记录的渠道不生成涨跌幅', async () => {
  const { data } = await load(['2026'], '2026-12-13', [
    row('2025-12', 100, 10, 60), row('2026-12', 90, 9, 30)
  ], {
    '2025-12': [row('2025-12-12', 60, 6), row('2025-12-13', 40, 4)],
    '2026-12': [row('2026-12-12', 90, 9, 30)]
  });
  const mix = annualChannelAnalysis(data, '2026', 'all', channels);
  assert.equal(mix.hasFallback, true);
  assert.deepEqual(mix.rows.map(({ key, previousValue, useFullYear, yoy }) => [key, previousValue, useFullYear, yoy]), [
    ['wechat', 60, false, 50], ['alipay', null, false, null],
    ['cash', 60, true, -50], ['other', null, false, null]
  ]);
  assert.equal(trend(data, 'annual').series[0].points[0].previousValue, 160);
  assert.equal(trend(data, 'annual', 'amount', 'wechat').series[0].points[0].previousValue, 60);
});
