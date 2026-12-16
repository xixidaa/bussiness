import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDashboardSummary, sumDashboardRows } from '../client/src/utils/dashboard.js';
import { changeText, dueReports, loadReport, loadReportProfit, reportWindow, shareText } from '../miniprogram/src/services/reports.js';

function row(period, amount, people = 0, cash = 0) {
  const summary = emptyDashboardSummary();
  summary.wechat = { amount, people };
  summary.cash.amount = cash;
  return { period, summary: sumDashboardRows([{ summary }]) };
}

function fixture(months, days = []) {
  const queries = [];
  const request = async ({ dimension, parentPeriod }) => {
    queries.push(parentPeriod ?? dimension);
    if (dimension === 'month') return { data: months };
    if (days.error) return days;
    return { data: days.filter((day) => day.period.startsWith(parentPeriod)) };
  };
  return { request, queries };
}

test('入口只在周一、月初、元旦展示，重叠时每个入口都指向上一完整周期', () => {
  assert.deepEqual(dueReports('2026-12-13'), []);
  assert.deepEqual(dueReports('2026-12-14').map((item) => item.type), ['week']);
  assert.deepEqual(dueReports('2026-12-01').map((item) => item.type), ['month']);
  assert.deepEqual(dueReports('2024-01-01').map(({ type, start, end }) => [type, start, end]), [
    ['week', '2023-12-25', '2023-12-31'],
    ['month', '2023-12-01', '2023-12-31'],
    ['year', '2023-01-01', '2023-12-31']
  ]);
  assert.equal(reportWindow('month', '2024-03', -1).end, '2024-02-29');
  assert.equal(reportWindow('year', '2024', 1).start, '2025-01-01');
});

test('跨年周从周一算到周日，忽略范围外的记录，比较前七天并按合计计算客单价', async () => {
  const period = reportWindow('week', '2026-01-04');
  assert.equal(period.start, '2025-12-29');
  assert.equal(period.end, '2026-01-04');
  const { request, queries } = fixture([row('2025-12', 1100, 10), row('2026-01', 600, 13, 30)], [
    row('2025-12-21', 900), row('2025-12-22', 100, 4), row('2025-12-29', 100, 6),
    row('2026-01-04', 70, 2, 30), row('2026-01-05', 530, 11)
  ]);
  const { data } = await loadReport(period, request);
  assert.deepEqual(queries, ['month', '2025-12', '2026-01']);
  assert.equal(data.current.amount, 200);
  assert.equal(data.current.people, 8);
  assert.equal(data.current.average, 25);
  assert.equal(data.previous.start, '2025-12-22');
  assert.deepEqual(data.change, { amount: 100, people: 100, average: 0 });
  assert.equal(data.trend.recorded, 2);
  assert.equal(data.trend.peak, 0);
  assert.equal(data.trend.series[0].points[1].value, null);
  assert.deepEqual(data.slices.map((slice) => slice.share), [85, 15]);
  assert.match(data.highlights[0], /微信.*70.00/);
});

test('月汇总不摊入周报，不用不完整的周报计算涨跌幅', async () => {
  const period = reportWindow('week', '2026-12-13');
  const { request } = fixture([row('2026-12', 150, 2, 500)], [
    row('2026-12-01', 50, 1), row('2026-12-09', 100, 1)
  ]);
  const { data } = await loadReport(period, request);
  assert.equal(data.current.amount, 100);
  assert.equal(data.unsplit, '现金');
  assert.equal(data.previousUnsplit, '现金');
  assert.equal(data.change.amount, null);
  assert.equal(data.slices[0].change, null);
  const empty = await loadReport(period, fixture([row('2026-12', 150)]).request);
  assert.equal(empty.data.current.hasData, false);
  assert.equal(empty.data.unsplit, '微信');
});

test('月报以有效月汇总为准，只用日明细绘制趋势；月报入口无需额外加载日明细', async () => {
  const window = reportWindow('month', '2024-02');
  const { request, queries } = fixture([row('2024-01', 160, 8), row('2024-02', 80, 10, 40)], [row('2024-02-29', 80, 10)]);
  const preview = await loadReport(window, request, { preview: true });
  assert.deepEqual(queries, ['month']);
  const { data } = await loadReport(window, request);
  assert.equal(data.current.amount, 120);
  assert.deepEqual(data.change, { amount: -25, people: 25, average: -40 });
  assert.equal(data.unsplit, '现金');
  assert.equal(data.trend.labels.length, 29);
  assert.equal(data.trend.peak, 28);
  assert.deepEqual(preview.data.change, data.change);
});

test('年报按自然年汇总，缺录、零笔数不显示虚假客单价或增幅', async () => {
  const { request, queries } = fixture([row('2024-12', 3), row('2025-06', 50), row('2025-07', 90), row('2026-01', 12)]);
  const { data } = await loadReport(reportWindow('year', '2025'), request);
  assert.deepEqual(queries, ['month']);
  assert.equal(data.previous.amount, 3);
  assert.equal(data.current.amount, 140);
  assert.equal(data.current.average, null);
  assert.equal(data.change.average, null);
  assert.equal(data.change.people, null);
  assert.equal(data.trend.labels.length, 12);
  assert.equal(data.trend.peak, 6);
  const missing = await loadReport(reportWindow('year', '2023'), request);
  assert.equal(missing.data.current.hasData, false);
  assert.equal(missing.data.change.amount, null);
  assert.equal(changeText(null), '—');
  assert.equal(shareText(0.0001), '<0.1%');
});

test('日明细失败时周报可重试，月报仍保留月汇总', async () => {
  const { request } = fixture([row('2026-03', 30)], { error: '请求失败' });
  assert.equal((await loadReport(reportWindow('week', '2026-03-10'), request)).error, '请求失败');
  const { data } = await loadReport(reportWindow('month', '2026-03'), request);
  assert.equal(data.current.amount, 30);
  assert.equal(data.dayError, '请求失败');
});

test('历史概览可以回看 2020 年以前导入的收款记录', async () => {
  const { request } = fixture([row('2026-03', 30), row('2017-09', 80), row('2018-02', 40)]);
  const { data } = await loadReport(reportWindow('year', '2017'), request);
  assert.equal(data.earliest, '2017-09-01');
  assert.equal(data.current.amount, 80);
});

test('毛利概览一次请求覆盖本期和上期，并按日期拆分汇总', async () => {
  const queries = [];
  const readItems = async (query) => {
    queries.push(query);
    return {
      data: {
        days: [
          { period: '2025-12-22', source: 'items', profitCents: 100, covered: 1, coveredAmountCents: 1000 },
          { period: '2026-01-04', source: 'daily', profitCents: 300, covered: 2, coveredAmountCents: 2000 },
          { period: '2026-01-05', source: 'items', profitCents: 500, covered: 1, coveredAmountCents: 1000 }
        ]
      }
    };
  };
  const window = reportWindow('week', '2026-01-04');
  const { data } = await loadReportProfit(window, readItems);
  assert.deepEqual(queries, [{ from: '2025-12-22', to: '2026-01-04', today: '2026-01-04' }]);
  assert.equal(data.current.hasData, true);
  assert.equal(data.current.profitCents, 300);
  assert.equal(data.current.covered, 2);
  assert.equal(data.current.coveredAmountCents, 2000);
  assert.equal(data.current.fullDays, 1);
  assert.equal(data.previous.profitCents, 100);
  assert.equal(data.rows.length, 3);
});

test('毛利概览接口失败时返回原错误，不生成空汇总', async () => {
  const result = await loadReportProfit(reportWindow('month', '2026-03'), async () => ({ error: '请求失败' }));
  assert.deepEqual(result, { error: '请求失败' });
});
