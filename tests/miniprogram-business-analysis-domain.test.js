import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateRevenue, buildMonthAnalysis, buildYearAnalysis, buildYearPartial, buildDailyTrend
} from '../miniprogram/src/services/business-analysis/summary.js';
import { resolveMonthCost, resolveYearCost } from '../miniprogram/src/services/business-analysis/costs.js';
import { decomposeRevenue, compareProfit, buildInsights } from '../miniprogram/src/services/business-analysis/comparison.js';
import { simulateMargin, targetProfit, breakEven } from '../miniprogram/src/services/business-analysis/simulation.js';
import { formatMoneyCents } from '../miniprogram/src/services/business-analysis/money.js';

function channelSummary({ wechat = 0, alipay = 0, cash = 0, other = 0, people = 0 }) {
  return {
    wechat: { amount: wechat, people },
    alipay: { amount: alipay, people: 0 },
    cash: { amount: cash, people: 0 },
    other: { amount: other, people: 0 },
    total: { amount: wechat + alipay + cash + other, people }
  };
}

function dayRow(period, amount, people = 1) {
  return { period, summary: channelSummary({ wechat: amount, people }) };
}

function facts(overrides = {}) {
  return {
    monthly: {}, daily: {}, profitDays: [], budgets: [], actuals: [], settings: [],
    ...overrides
  };
}

const globalSettings = (overrides = {}) => ({
  scope: 'global', periodKey: '*', missingRevenueRatioBps: null, fallbackMarginBps: null,
  businessDays: null, includeOwnerCost: false, ...overrides
});

test('T01/T02 缺失收入修正与已录现金不重复补现金', () => {
  assert.deepEqual(estimateRevenue(900000, 1000), { S: 1000000, U: 100000 });
  assert.deepEqual(estimateRevenue(1000000, 0), { S: 1000000, U: 0 });
});

test('T03 加权毛利率计算商品毛利，不平均订单毛利率', () => {
  const data = facts({
    monthly: { '2026-03': channelSummary({ wechat: 10000, people: 10 }) },
    profitDays: [
      { period: '2026-03-01', profitCents: 10000, covered: 1, coveredAmountCents: 100000 },
      { period: '2026-03-02', profitCents: 90000, covered: 9, coveredAmountCents: 900000 }
    ]
  });
  const summary = buildMonthAnalysis({ facts: data, month: '2026-03', today: '2026-12-26' });
  assert.equal(summary.referenceMargin.type, 'recorded');
  assert.equal(summary.referenceMarginBps, 1000);
  assert.equal(summary.G, 100000);
  assert.equal(summary.P, 100000);
  assert.equal(summary.coverage.count, 1);
  assert.equal(summary.coverage.sales, 1);
});

test('T03 已覆盖 6000、未覆盖 4000、参考毛利 15% 时商品毛利 1500', () => {
  const data = facts({
    monthly: { '2026-03': channelSummary({ wechat: 10000, people: 10 }) },
    profitDays: [{ period: '2026-03-01', profitCents: 90000, covered: 6, coveredAmountCents: 600000 }]
  });
  const summary = buildMonthAnalysis({ facts: data, month: '2026-03', today: '2026-12-26' });
  assert.equal(summary.referenceMarginBps, 1500);
  assert.equal(summary.G, 150000);
  assert.equal(summary.coverage.sales, 0.6);
  assert.equal(summary.coverage.count, 0.6);
});

test('T04/T05 模拟毛利率与保本营业额', () => {
  const scenario = simulateMargin({ S: 1679100, C: 275000, marginBps: 1370 });
  assert.equal(scenario.goodsProfitCents, 230037);
  assert.equal(scenario.profitCents, -44963);
  assert.equal(formatMoneyCents(scenario.profitCents), '−¥449.63');
  const be = breakEven({ C: 275000, marginBps: 1370, businessDays: 30, averageTicketCents: 4000, currentS: 1679100 });
  assert.equal(be.available, true);
  assert.equal(be.monthlyRevenueCents, 2007299);
  assert.equal(be.dailyRevenueCents, 66910);
  assert.equal(be.dailyTransactions, 17);
});

test('T06 量价拆解两项之和等于收入差额', () => {
  const result = decomposeRevenue({
    baseline: { R: 400000, N: 100 },
    current: { R: 280000, N: 80 }
  });
  assert.equal(result.available, true);
  assert.equal(result.countEffect, -80000);
  assert.equal(result.ticketEffect, -40000);
  assert.equal(result.sum, result.delta);
});

test('T08 无订单、零毛利率和未配置成本不产生 NaN', () => {
  const data = facts({ settings: [globalSettings()] });
  const summary = buildMonthAnalysis({ facts: data, month: '2026-12', today: '2026-12-26', mode: 'forecast' });
  assert.equal(summary.S, 0);
  assert.equal(summary.G, 0);
  assert.equal(summary.P, 0);
  assert.equal(summary.costComplete, false);
  assert.equal(Number.isFinite(summary.profitRate), false);
  assert.equal(summary.profitRate, null);
  assert.equal(breakEven({ C: 0, marginBps: 0, businessDays: 31, averageTicketCents: 0, currentS: 0 }).available, true);
  assert.equal(targetProfit({ C: 0, targetProfitCents: 0, marginBps: 0, businessDays: 31, averageTicketCents: 0, currentS: 0 }).available, true);
  assert.equal(buildInsights({ summary }).some((item) => item.text.includes('成本未完整配置')), true);
});

test('T10 月份 > 年度 > 全局，实际支出替代预算且年度分摊无重复', () => {
  const budgets = [
    ...['rent', 'utilities', 'labor', 'loss', 'other'].map((category) => ({
      category, scope: 'global', periodKey: '*', amountCents: 10000
    })),
    { category: 'rent', scope: 'year', periodKey: '2026', amountCents: 120000 },
    { category: 'rent', scope: 'month', periodKey: '2026-03', amountCents: 0 }
  ];
  const actuals = [{ id: 'a1', category: 'rent', occurredOn: '2026-02-10', amountCents: 5000 }];
  const jan = resolveMonthCost({ month: '2026-01', budgets, actuals, configs: [], mode: 'full' });
  assert.equal(jan.rows.find((row) => row.category === 'rent').amountCents, 10000);
  const feb = resolveMonthCost({ month: '2026-02', budgets, actuals, configs: [], mode: 'full' });
  assert.equal(feb.rows.find((row) => row.category === 'rent').amountCents, 5000);
  assert.equal(feb.rows.find((row) => row.category === 'rent').source, 'actual');
  const mar = resolveMonthCost({ month: '2026-03', budgets, actuals, configs: [], mode: 'full' });
  assert.equal(mar.rows.find((row) => row.category === 'rent').amountCents, 0);
  assert.equal(mar.rows.find((row) => row.category === 'rent').complete, true);
  const year = resolveYearCost({ year: '2026', budgets, actuals, configs: [], mode: 'full' });
  assert.equal(year.rows.find((row) => row.category === 'rent').amountCents, 5000 + 10000 * 10);
  assert.equal(year.costComplete, true);
});

test('当前月累计与全月预测使用一致的成本口径，预测不等于累计', () => {
  const budgets = ['rent', 'utilities', 'labor', 'loss', 'other'].map((category) => ({
    category, scope: 'global', periodKey: '*', amountCents: 3100
  }));
  const data = facts({
    monthly: { '2026-12': channelSummary({ wechat: 1000, people: 10 }) },
    daily: {
      '2026-12': [
        dayRow('2026-12-01', 300, 3),
        dayRow('2026-12-02', 200, 2)
      ]
    },
    profitDays: [{ period: '2026-12-01', profitCents: 450, covered: 3, coveredAmountCents: 30000 }],
    budgets,
    settings: [globalSettings({ fallbackMarginBps: 1500 })]
  });
  const cumulative = buildMonthAnalysis({ facts: data, month: '2026-12', today: '2026-12-02', mode: 'cumulative' });
  const forecast = buildMonthAnalysis({ facts: data, month: '2026-12', today: '2026-12-02', mode: 'forecast' });
  assert.equal(cumulative.R, 50000);
  assert.equal(cumulative.C, 1000);
  assert.equal(forecast.R, 775000);
  assert.equal(forecast.C, 15500);
  assert.notEqual(forecast.C, cumulative.C);
});

test('日趋势缺失毛利保持 null，不绘制成 0', () => {
  const data = facts({
    monthly: { '2026-03': channelSummary({ wechat: 1000, people: 2 }) },
    daily: { '2026-03': [dayRow('2026-03-01', 600, 1), dayRow('2026-03-02', 400, 1)] },
    profitDays: [],
    settings: [globalSettings()]
  });
  const summary = buildMonthAnalysis({ facts: data, month: '2026-03', today: '2026-12-26' });
  const trend = buildDailyTrend({ facts: data, month: '2026-03', today: '2026-12-26', summary });
  assert.equal(summary.G, null);
  assert.equal(trend.profitPoints[0].value, null);
  assert.equal(trend.profitPoints[0].hasData, false);
  assert.equal(trend.revenuePoints[0].value, 600);
  assert.equal(trend.days[0].G, null);
});

test('年度预测使用已完成月份日均，并标注预测依据', () => {
  const budgets = ['rent', 'utilities', 'labor', 'loss', 'other'].map((category) => ({
    category, scope: 'global', periodKey: '*', amountCents: 3100
  }));
  const data = facts({
    monthly: {
      '2026-01': channelSummary({ wechat: 3100, people: 31 }),
      '2026-02': channelSummary({ wechat: 2800, people: 28 })
    },
    daily: {
      '2026-02': [dayRow('2026-02-01', 100, 1)]
    },
    profitDays: [
      { period: '2026-01-15', profitCents: 1550, covered: 31, coveredAmountCents: 310000 },
      { period: '2026-02-01', profitCents: 50, covered: 1, coveredAmountCents: 10000 }
    ],
    budgets,
    settings: [globalSettings({ missingRevenueRatioBps: 0 })]
  });
  const result = buildYearAnalysis({ facts: data, year: '2026', today: '2026-02-15', mode: 'forecast' });
  assert.equal(result.isForecast, true);
  assert.equal(result.forecastBasis.source, 'completed-months');
  assert.ok(result.forecastBasis.dailyRevenueCents > 0);
  assert.equal(result.costComplete, true);
  assert.equal(result.months.length, 12);
  assert.equal(result.months.at(-1).basis, 'forecast-remainder');
});

test('同期截取对比不使用预测值', () => {
  const data = facts({
    monthly: {
      '2025-02': channelSummary({ wechat: 3000, people: 30 }),
      '2026-02': channelSummary({ wechat: 4000, people: 40 })
    },
    daily: {
      '2025-02': [dayRow('2025-02-01', 100, 1)],
      '2026-02': [dayRow('2026-02-01', 200, 2)]
    }
  });
  const baseline = buildYearPartial({ facts: data, year: '2025', cutoffDate: '2025-02-01', today: '2026-02-01' });
  assert.equal(baseline.basis, 'partial');
  assert.equal(baseline.R, 10000);
  const comparison = compareProfit(-100, 100);
  assert.equal(comparison.direction, 'down');
  assert.equal(comparison.text, '由盈转亏');
});

test('老板人工默认不计入现金成本，开关开启后作为机会成本加入', () => {
  const budgets = ['rent', 'utilities', 'labor', 'loss', 'other', 'ownerSalary'].map((category) => ({
    category, scope: 'global', periodKey: '*', amountCents: 10000
  }));
  const off = resolveMonthCost({ month: '2026-03', budgets, actuals: [], configs: [], mode: 'full' });
  assert.equal(off.cashCostCents, 50000);
  assert.equal(off.totalCostCents, 50000);
  assert.equal(off.rows.find((row) => row.category === 'ownerSalary').included, false);
  const configs = [globalSettings({ includeOwnerCost: true })];
  const on = resolveMonthCost({ month: '2026-03', budgets, actuals: [], configs, mode: 'full' });
  assert.equal(on.totalCostCents, 60000);
  assert.equal(on.ownerCostCents, 10000);
});

test('年度预算按月分摊余数相加严格等于年度金额', () => {
  const budgets = [{ category: 'rent', scope: 'year', periodKey: '2026', amountCents: 100001 }];
  const shares = Array.from({ length: 12 }, (_, index) =>
    resolveMonthCost({ month: `2026-${String(index + 1).padStart(2, '0')}`, budgets, actuals: [], configs: [], mode: 'full' })
      .rows.find((row) => row.category === 'rent').amountCents);
  assert.equal(shares.reduce((sum, value) => sum + value, 0), 100001);
  assert.equal(shares[0], 8334);
  assert.equal(shares[11], 8333);
});

test('亏损明确显示负号，比较文案不把负基数当正常百分比', () => {
  assert.equal(formatMoneyCents(-44963), '−¥449.63');
  assert.equal(compareProfit(-100, -200).text, '亏损收窄');
  assert.equal(compareProfit(-100, 100).text, '由盈转亏');
  assert.equal(compareProfit(100, -100).text, '由亏转盈');
});
