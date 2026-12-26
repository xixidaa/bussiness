import test from 'node:test';
import assert from 'node:assert/strict';
import {
  comparisonWindow, estimateRevenue, buildMonthAnalysis, buildYearAnalysis, buildYearPartial, buildDailyTrend
} from '../miniprogram/src/services/business-analysis/summary.js';
import { resolveMonthCost, resolveYearCost } from '../miniprogram/src/services/business-analysis/costs.js';
import { decomposeRevenue, compareProfit, buildInsights } from '../miniprogram/src/services/business-analysis/comparison.js';
import { simulateMargin, targetProfit, breakEven } from '../miniprogram/src/services/business-analysis/simulation.js';
import { resolveSettings } from '../miniprogram/src/services/business-analysis/settings.js';
import { metricDetails, revenueLabel } from '../miniprogram/src/services/business-analysis/metric-details.js';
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


test('跨年分摊按分保留尾差，补交重算归属月，付款月不重复计入', () => {
  const actuals = [{ category: 'rent', occurredOn: '2026-03-01', amountCents: 10000,
    allocation: { start: '2025-12', end: '2026-02', status: 'settled' } }];
  const costs = ['2025-12','2026-01','2026-02','2026-03'].map(month =>
    resolveMonthCost({ month, actuals }).totalCostCents);
  assert.deepEqual(costs, [3334, 3333, 3333, 0]);
  assert.equal(resolveYearCost({ year: '2026', actuals }).totalCostCents, 6666);
});

test('分笔支付保留预算，结清按实际，免租支持 0，单次支出按日计入', () => {
  const month = '2026-06';
  const budgets = [{ category: 'rent', scope: 'global', periodKey: '*', amountCents: 200000 }];
  const payment = (amountCents, status) => ({ category: 'rent', amountCents, occurredOn: '2026-07-01',
    allocation: { start: month, end: month, status } });
  const cost = (...actuals) => resolveMonthCost({
    month, budgets, actuals, mode: 'cumulative', asOf: '2026-06-15'
  }).totalCostCents;
  assert.equal(cost(payment(50000, 'partial')), 100000);
  assert.equal(cost(payment(230000, 'partial')), 115000);
  assert.equal(cost(payment(50000, 'partial'), payment(140000, 'settled')), 95000);
  assert.equal(cost(payment(0, 'settled')), 0);
  assert.equal(cost({ category: 'rent', amountCents: 1000, occurredOn: '2026-06-16' }), 100000);
  assert.equal(cost({ category: 'rent', amountCents: 1000, occurredOn: '2026-06-15' }), 1000);
});

test('同期在缺失时退至完整月份，整月数据可用，补录恢复精确日期，一月不跨年', () => {
  const monthly = { '2025-01': channelSummary({ wechat: 60 }), '2025-02': channelSummary({ wechat: 90 }),
    '2025-03': channelSummary({ wechat: 70 }) };
  const data = facts({ monthly });
  const years = ['2025', '2026'];
  const window = comparisonWindow(data, years, '2026-03-15');
  assert.equal(window.cutoff('2025'), '2025-02-28');
  assert.equal(window.cutoff('2026'), '2026-02-28');
  assert.equal(buildYearPartial({ facts: data, year: '2025', cutoffDate: window.cutoff('2025'), today: '2026-03-15' }).R, 15000);
  assert.equal(comparisonWindow(data, years, '2026-01-15').unavailable, true);
  data.daily['2025-03'] = [dayRow('2025-03-01', 70)];
  assert.equal(comparisonWindow(data, years, '2026-03-15').cutoff('2025'), '2025-03-15');
});

test('经营概览每个指标只解释本项，收款笔数按渠道核对，成本只含启用项', () => {
  const first = dayRow('2026-12-01', 100, 3);
  first.summary.cash = { amount: 20, people: 1 };
  const data = facts({
    daily: { '2026-12': [first, dayRow('2026-12-02', 80, 2), dayRow('2026-12-03', 50, 1)] },
    settings: [globalSettings({ fallbackMarginBps: 1000 })]
  });
  const params = { facts: data, month: '2026-12', today: '2026-12-02' };
  const s = buildMonthAnalysis({ ...params, mode: 'cumulative' });
  const details = (key) => metricDetails(key, s, 2);
  const keys = ['revenue', 'profit', 'cost', 'people', 'ticket', 'margin', 'daily', 'net'];
  assert.equal(new Set(keys.map((key) => details(key).formula)).size, keys.length);
  assert.deepEqual(details('people').rows, [['微信', '5 笔'], ['支付宝', '0 笔'], ['现金', '1 笔'], ['其他', '0 笔']]);
  assert.deepEqual(details('ticket').rows, [['已记录收款', '¥200.00'], ['收款笔数', '6 笔']]);
  assert.deepEqual(details('daily').rows, [['营业额', '¥200.00'], ['统计期自然日数', '2 天']]);
  assert.deepEqual(details('margin').rows, [['商品毛利估算', '¥20.00'], ['营业额', '¥200.00']]);
  assert.deepEqual(details('cost').rows.map(([label]) => label), ['房租', '水电', '人工', '损耗', '其他费用']);
  assert.equal(Object.fromEntries(details('profit').rows)['参考毛利率'], '10.00%（兜底配置）');
  assert.equal(Object.fromEntries(details('revenue').rows)['未记录收入估算'], '¥0.00');
  const forecast = buildMonthAnalysis({ ...params, mode: 'forecast' });
  assert.deepEqual(metricDetails('people', forecast, 31).rows, [['已记录笔数', '6 笔'], ['已过天数', '2 天'], ['全月天数', '31 天']]);
  assert.equal(metricDetails('profit', forecast, 31).rows[1][1], '¥2,900.00');
});

test('按业务月份停用估算，保留旧月份和已配置的月度比例，显式不限期后恢复', () => {
  const global = globalSettings({ missingRevenueRatioBps: 500, fallbackMarginBps: 1500 });
  const configs = [global,
    { scope: 'month', periodKey: '2026-11', missingRevenueRatioBps: 0 },
    { scope: 'month', periodKey: '2027-01', missingRevenueRatioBps: 800, businessDays: 25 }
  ];
  assert.equal(resolveSettings(configs, '2026-11').missingRevenueRatioBps, 0);
  assert.equal(resolveSettings(configs, '2026-12').missingRevenueRatioBps, 500);
  const january = resolveSettings(configs, '2027-01');
  assert.equal(january.revenueEstimationStopped, true);
  assert.equal(january.missingRevenueRatioBps, 0);
  assert.equal(january.fallbackMarginBps, 1500);
  assert.equal(january.businessDays, 25);
  assert.equal(resolveSettings(configs, '2035-01').missingRevenueRatioBps, 0);
  assert.equal(resolveSettings(configs.slice(1), '2027-01').missingRevenueRatioBps, 0);
  global.missingRevenueStopMonth = '2027-02';
  assert.equal(resolveSettings(configs, '2027-01').missingRevenueRatioBps, 800);
  assert.equal(resolveSettings(configs, '2027-02').missingRevenueRatioBps, 0);
  global.missingRevenueStopMonth = null;
  assert.equal(resolveSettings(configs, '2027-01').missingRevenueRatioBps, 800);
  assert.equal(resolveSettings(configs, '2035-01').missingRevenueRatioBps, 500);
});

test('历史补录按原比例，停用后的日趋势、月累计、同期、全年及预测都不再放大收款', () => {
  const data = facts({
    settings: [globalSettings({ missingRevenueRatioBps: 500, fallbackMarginBps: 1000 })],
    monthly: {
      '2026-12': channelSummary({ wechat: 95, people: 2 }),
      '2027-01': channelSummary({ wechat: 95, people: 2 })
    },
    daily: { '2027-01': [dayRow('2027-01-01', 95, 2)] }
  });
  const params = { facts: data, today: '2027-01-10', month: '2027-01', year: '2027' };
  const old = buildMonthAnalysis({ ...params, month: '2026-12' });
  assert.deepEqual([old.R, old.U, old.S, old.G], [9500, 500, 10000, 1000]);
  assert.equal(revenueLabel(old), '营业额估算');
  const summary = buildMonthAnalysis({ ...params, mode: 'cumulative' });
  assert.deepEqual([summary.R, summary.U, summary.S, summary.G], [9500, 0, 9500, 950]);
  assert.equal(revenueLabel(summary), '营业额');
  assert.match(metricDetails('revenue', summary, 10).rows[1][1], /2027-01 起停用/);
  const day = buildDailyTrend({ ...params, summary }).days[0];
  assert.deepEqual([day.R, day.S, day.U], [9500, 9500, 0]);
  for (const result of [
    buildMonthAnalysis({ ...params, mode: 'forecast' }),
    buildYearPartial({ ...params, cutoffDate: '2027-01-10' }),
    ...['full', 'cumulative', 'forecast'].map(mode => buildYearAnalysis({ ...params, mode }))
  ]) {
    assert.ok(result.R > 0);
    assert.equal(result.U, 0);
    assert.equal(result.S, result.R);
  }
});

test('年中停用时只计入截止前各月的估算，年度收入与变化拆解逐分相符', () => {
  const data = facts({
    settings: [globalSettings({ missingRevenueRatioBps: 500, missingRevenueStopMonth: '2026-07' })],
    monthly: Object.fromEntries(['2025-06', '2025-07', '2026-06', '2026-07', '2027-06', '2027-07']
      .map(month => [month, channelSummary({ wechat: 95, people: 2 })]))
  });
  const years = ['2025', '2026', '2027'].map(year => buildYearAnalysis({ facts: data, today: '2028-01-01', year }));
  assert.deepEqual(years.map(({ R, U, S }) => [R, U, S]), [[19000, 1000, 20000], [19000, 500, 19500], [19000, 0, 19000]]);
  const d = decomposeRevenue({ baseline: years[1], current: years[2] });
  assert.equal(d.hasEstimates, true);
  assert.deepEqual([d.countEffect, d.ticketEffect, d.estimateEffect, d.revenueDelta], [0, 0, -500, -500]);
  assert.equal(d.revenueDelta, years[2].S - years[1].S);
  assert.equal(decomposeRevenue({ baseline: years[2], current: years[2] }).hasEstimates, false);
});

test('年度明细中的营业额变化等于笔数、客单价及未记录收入估算三项影响之和', () => {
  const baseline = { year: '2024', R: 31078417, N: 7898, U: 1635706, S: 32714123 };
  const current = { year: '2025', R: 29821676, N: 7566, U: 1569562, S: 31391238 };
  const result = decomposeRevenue({ baseline, current });
  assert.deepEqual([result.baselineTicket, result.currentTicket], [3935, 3942]);
  assert.deepEqual([result.countEffect, result.ticketEffect, result.estimateEffect], [-1306411, 49670, -66144]);
  assert.equal(result.delta, -1256741);
  assert.equal(result.revenueDelta, -1322885);
  assert.equal(result.revenueDelta, current.S - baseline.S);
});
