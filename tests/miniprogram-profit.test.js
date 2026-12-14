import test from 'node:test';
import assert from 'node:assert/strict';
import { profitAnnualComparison, profitPeriods, totalProfit } from '../miniprogram/src/services/receipt-profit.js';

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
