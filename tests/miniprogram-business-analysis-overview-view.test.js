import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInsights } from '../miniprogram/src/services/business-analysis/comparison.js';
import {
  buildChannelSummary, buildComposition, buildOperations, buildOverviewHero,
  orderOverviewInsights, summarizeTrendPoints
} from '../miniprogram/src/services/business-analysis/overview-view.js';

function makeSummary(overrides = {}) {
  return {
    month: '2026-12', mode: 'cumulative', isForecast: false, cutoffDate: '2026-12-27',
    R: 1491545, N: 460, S: 1570047, U: 78502, rBps: 500,
    G: 206870, C: 166935, P: 39935, profitRate: 0.0254, grossMarginRate: 0.1318, costRatio: 0.1063,
    costComplete: true, cost: { missingCategories: [] },
    coverage: { count: 234 / 460, sales: 0.614, coveredCount: 234, totalCount: 460 },
    referenceMargin: { type: 'recorded' }, referenceMarginBps: 1318,
    reasons: [],
    ...overrides
  };
}

const comparison = {
  label: '较上月同期',
  profit: { delta: 18563, direction: 'up', percent: 86.9, text: '增长 86.9%' },
  people: { delta: 75, direction: 'up', percent: 19.5 },
  ticket: { delta: -438, direction: 'down', percent: -11.9 },
  daily: { delta: 2916, direction: 'up', percent: 5.3 },
  grossMarginDelta: 0.2,
  baseline: { grossMarginRate: 0.1298 }
};

test('方案 A 收益主卡视图：估算标签、变化拆分与覆盖进度', () => {
  const view = buildOverviewHero({ summary: makeSummary(), comparison, isCurrent: true, fullCost: 191666 });
  assert.equal(view.title, '本月经营收益');
  assert.equal(view.badge, '估算');
  assert.equal(view.amount, '¥399.35');
  assert.equal(view.amountNegative, false);
  assert.equal(view.change.text, '↑ 86.9%');
  assert.equal(view.change.deltaText, '+¥185.63');
  assert.equal(view.change.label, '较上月同期');
  assert.equal(view.coverage.count.text, '50.9%');
  assert.equal(view.coverage.count.width, 234 / 460 * 100);
  assert.equal(view.coverage.sales.text, '61.4%');
  assert.equal(view.coverage.sales.width, 61.4);
  assert.equal(view.reference.text, '参考毛利率 13.18% · 样本加权');
  assert.match(view.unrecorded.text, /¥785\.02/);
  assert.equal(view.fullCostText, '¥1,916.66');
});

test('方案 A 主卡在预测、历史、待配置、空覆盖和负收益下保持可读', () => {
  const forecast = buildOverviewHero({
    summary: makeSummary({ isForecast: true, mode: 'forecast', month: '2026-12', cutoffDate: '2026-12-27' }),
    comparison, isCurrent: true, fullCost: 191666
  });
  assert.equal(forecast.title, '预计经营收益');
  assert.equal(forecast.badge, '预测');
  assert.equal(forecast.fullCostText, null);
  const historical = buildOverviewHero({
    summary: makeSummary({ month: '2026-11', mode: 'full', cutoffDate: null }),
    comparison, isCurrent: false, fullCost: 191666
  });
  assert.equal(historical.title, '经营收益');
  assert.equal(historical.cutoffText, '完整月份');
  const pending = buildOverviewHero({
    summary: makeSummary({ P: null, G: null, coverage: { count: null, sales: null, coveredCount: 0, totalCount: 0 }, referenceMargin: null, referenceMarginBps: null, reasons: ['参考毛利率待配置'] }),
    comparison: { ...comparison, profit: { delta: null, direction: 'none', text: '暂无可比' } },
    isCurrent: true, fullCost: 191666
  });
  assert.equal(pending.badge, '待配置');
  assert.equal(pending.amount, '待配置');
  assert.equal(pending.coverage.count.text, '—');
  assert.equal(pending.coverage.sales.width, 0);
  assert.equal(pending.reference.text, '参考毛利率待配置');
  assert.equal(pending.showSettingsLink, true);
  const negative = buildOverviewHero({
    summary: makeSummary({ P: -44963, profitRate: -0.0268 }),
    comparison: { ...comparison, profit: { delta: 30000, direction: 'up', percent: null, text: '由亏转盈' } },
    isCurrent: true, fullCost: 191666
  });
  assert.equal(negative.amountNegative, true);
  assert.equal(negative.profitTone, 'bad');
  assert.equal(negative.change.text, '由亏转盈');
});

test('方案 A 经营构成与运营效率视图保持原口径和变化方向', () => {
  const summary = makeSummary();
  const composition = buildComposition(summary, 191666, true);
  assert.equal(composition.revenue.label, '营业额估算');
  assert.equal(composition.revenue.value, '¥15,700.47');
  assert.match(composition.revenue.note, /¥785\.02/);
  assert.equal(composition.goods.value, '¥2,068.70');
  assert.equal(composition.cost.fullCostText, '¥1,916.66');
  assert.equal(composition.formula.right, '= 经营收益 ¥399.35');
  assert.equal(buildComposition(summary, 191666, false).cost.fullCostText, null);
  const operations = buildOperations(summary, comparison, 27);
  assert.deepEqual(operations.map((item) => item.value), ['460 笔', '¥32.42', '13.18%', '¥581.50']);
  assert.equal(operations[0].change.text, '+75 笔（+19.5%）');
  assert.equal(operations[0].change.arrow, '↑');
  assert.equal(operations[1].change.text, '−¥4.38（−11.9%）');
  assert.equal(operations[2].change.text, '+0.2 个百分点');
  assert.equal(operations[3].change.text, '+¥29.16（+5.3%）');
});

test('方案 A 趋势统计忽略缺失点、保留零值并计算峰值标签', () => {
  const stats = summarizeTrendPoints([
    { period: '2026-12-16', value: null },
    { period: '2026-12-17', value: 20.2 },
    { period: '2026-12-18', value: 10.1 },
    { period: '2026-12-19', value: null }
  ]);
  assert.equal(stats.hasData, true);
  assert.equal(stats.averageCents, 1515);
  assert.equal(stats.averageText, '¥15.15');
  assert.equal(stats.peakIndex, 1);
  assert.equal(stats.peakLabel, '12/17');
  assert.equal(stats.peakShortLabel, '17日');
  assert.equal(stats.peakText, '¥20.20');
  const empty = summarizeTrendPoints([{ period: '2026-12-01', value: null }]);
  assert.equal(empty.hasData, false);
  assert.equal(empty.peakIndex, -1);
  assert.equal(empty.averageText, '—');
  const zero = summarizeTrendPoints([{ period: '2026-12-01', value: 0 }]);
  assert.equal(zero.hasData, true);
  assert.equal(zero.averageCents, 0);
  assert.equal(zero.peakIndex, 0);
});

test('渠道汇总的已记录比例排除未记录收入，宽度钳制在 0–100', () => {
  const summary = buildChannelSummary([
    { key: 'wechat', share: 0.682, estimated: false },
    { key: 'alipay', share: 0.148, estimated: false },
    { key: 'unrecorded', share: 0.05, estimated: true },
    { key: 'broken', share: null, estimated: false }
  ]);
  assert.equal(summary.recordedShare, 0.83);
  assert.equal(summary.recordedShareText, '83.0%');
  assert.equal(summary.hasEstimated, true);
  assert.deepEqual(summary.stackRows.map((row) => row.width), [68.2, 14.8, 5, 0]);
});

test('经营建议优先展示可行动的量价变化，并保留成本与覆盖提醒', () => {
  const insights = buildInsights({
    summary: makeSummary({ costComplete: false, cost: { missingCategories: ['rent'] } }),
    comparison: {
      peopleDelta: 75, ticketDelta: -438, countEffect: 275990, ticketEffect: -201193
    }
  });
  assert.ok(insights.every((item) => item.key && item.tag && item.title && item.priority && item.action));
  assert.ok(insights.some((item) => item.text.includes('成本未完整配置')));
  const ordered = orderOverviewInsights(insights);
  assert.deepEqual(ordered.slice(0, 3).map((item) => item.key), ['priceVolume', 'net', 'costIncomplete']);
  assert.equal(ordered.length, 5);
  assert.match(ordered[0].action, /搭配.*460 笔.*¥460.00/);
  assert.match(ordered[1].action, /提高 1 个百分点.*¥157.00/);
  assert.match(ordered[2].action, /房租/);
  assert.ok(ordered.some(item => item.key === 'coverage'));
  assert.equal(orderOverviewInsights([]).length, 0);
});

test('笔数持平仍提示客单价下降，试算不超过恢复上期客单价所需的差额', () => {
  const comparison = { label: '较上月同期', peopleDelta: 0, ticketDelta: -35 };
  const items = buildInsights({ summary: makeSummary(), comparison });
  const sales = items.find(item => item.key === 'priceVolume');
  assert.match(sales.text, /较上月同期，客单价下降 ¥0\.35，笔数持平/);
  assert.match(sales.action, /提高 ¥0\.35，可多收 ¥161\.00/);
});

test('笔数下降和毛利率下滑给出不同做法，缺少可比数据时不推断变化', () => {
  const comparison = { peopleDelta: -10, ticketDelta: 0, grossMarginDelta: -1.2 };
  const items = buildInsights({ summary: makeSummary(), comparison });
  assert.match(items.find(item => item.key === 'priceVolume').action, /缺货/);
  assert.match(items.find(item => item.key === 'margin').action, /进价和折扣/);
  for (const overrides of [{ isForecast: true }, { dailyIncomplete: true }]) {
    const result = buildInsights({ summary: makeSummary(overrides), comparison });
    assert.ok(!result.some(item => ['priceVolume', 'margin'].includes(item.key)));
  }
  const empty = buildInsights({ summary: makeSummary({ N: 0, R: 0, S: 0, P: 0, U: 0 }) });
  assert.equal(empty[0].key, 'records');
});
