import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProfitCents, profitAnnualComparison, profitPeriods, profitRate, totalProfit } from '../miniprogram/src/services/receipt-profit.js';

const day = (period, profitCents) => ({ period, profitCents, covered: 1, coveredAmountCents: 1000 });

test('毛利同比使用本年昨天和上一年同日，历史按全年，闰日取同期月末', () => {
  const days = [day('2023-02-28', -300), day('2023-12-31', 500),
    day('2024-02-29', -200), day('2024-03-01', 500)];
  const current = profitAnnualComparison(days, '2024', '2024-03-01');
  assert.equal(current.end, '2024-02-29');
  assert.equal(current.profitCents, -200);
  assert.ok(Math.abs(current.percent - 100 / 3) < 0.0001);
  const historical = profitAnnualComparison(days, '2023', '2024-03-01');
  assert.equal(historical.end, '2023-12-31');
  assert.equal(historical.profitCents, 200);
  assert.equal(historical.percent, null);
});

test('毛利未填、已填零及元旦无可比数据独立处理', () => {
  const days = [day('2023-12-30', 0), day('2024-01-01', 100)];
  assert.equal(profitAnnualComparison(days, '2024', '2024-01-01').end, null);
  assert.equal(profitAnnualComparison(days, '2024', '2024-12-31').percent, null);
  assert.equal(totalProfit(days, '2023-12-29', '2023-12-31').covered, 1);
  assert.equal(totalProfit(days, '2023-12-29', '2023-12-29').covered, 0);
  assert.deepEqual(profitPeriods({ range: 'current', period: '2024-02', today: '2024-02-02' }), ['2024-02-01', '2024-02-02']);
});

test('全店毛利支持零、亏损和分，未填写与无营业额不计算毛利率', () => {
  assert.equal(parseProfitCents('0', true), 0);
  assert.equal(parseProfitCents('30.01', true), -3001);
  assert.equal(parseProfitCents('10.12', false), 1012);
  for (const value of ['', '1.234', '1e2', '1000000000', '-']) assert.equal(parseProfitCents(value, false), null);
  assert.equal(profitRate(10000, 126000), '7.94%');
  assert.equal(profitRate(-3001, 10000), '-30.01%');
  assert.equal(profitRate(0, 2000), '0.00%');
  assert.equal(profitRate(100, 0), '—');
  assert.equal(profitRate(null, 100), '—');
});

test('混合日毛利与逐笔分母跨月独立累计，零笔数的日毛利进入年度同比', () => {
  const days = [
    day('2023-01-01', 500),
    { ...day('2024-01-01', 1000), source: 'daily', coveredAmountCents: 9000, covered: 5 },
    day('2024-01-31', 300),
    { period: '2024-02-01', source: 'daily', covered: 0, coveredAmountCents: 0, profitCents: -200 }
  ];
  const jan = totalProfit(days, '2024-01-01', '2024-01-31');
  assert.equal(jan.fullDays, 1);
  assert.equal(jan.covered, 6);
  assert.equal(profitRate(jan.profitCents, jan.coveredAmountCents), '13.00%');
  const feb = totalProfit(days, '2024-02-01', '2024-02-29');
  assert.equal(feb.hasData, true);
  assert.equal(feb.covered, 0);
  assert.equal(feb.profitCents, -200);
  assert.equal(profitAnnualComparison(days, '2024', '2024-02-02').percent, 120);
  assert.equal(profitAnnualComparison([days[0], days[3]], '2024', '2024-02-02').percent, -140);
});
