import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrendBatcher, loadDashboard } from '../miniprogram/src/services/dashboard.js';

// 回归：批量 /trends 的 data 是 [[result0], [result1]]（裸数组），
// 批量器必须包装成 { data: [result] } 再交给 loadDashboard，
// 否则 results[0].data 为 undefined 会在 monthlyRows.map 抛错，页面显示"加载失败"。
function batchTrendRequest(responses, sent) {
  return createTrendBatcher(async (queries) => {
    sent.push(queries);
    const data = queries.map((query, index) => {
      const key = `${query.dimension}:${query.parentPeriod ?? ''}:${query.parentPeriods ?? ''}`;
      return responses[key] ?? responses[`_${index}`] ?? [];
    });
    return { data, status: 200 };
  });
}

const monthRow = (period, amount) => ({
  period,
  parentPeriod: period.slice(0, 4),
  summary: { wechat: { amount, people: 1 }, alipay: { amount: 0, people: 0 }, cash: { amount: 0, people: 0 }, other: { amount: 0, people: 0 }, total: { amount, people: 1 } }
});

test('批量趋势结果按 {data} 包装分发，loadDashboard 不崩溃且生成同期对比', async () => {
  const sent = [];
  const responses = {
    'month::': [monthRow('2026-12', 500), monthRow('2026-11', 600), monthRow('2025-12', 700)],
    'day:2026-12:': [monthRow('2026-12-11', 100), monthRow('2026-12-10', 80)],
    'day:2026-11:': [monthRow('2026-11-11', 90)],
    'day:2025-12:': [monthRow('2025-12-11', 70)]
  };
  const trendRequest = batchTrendRequest(responses, sent);
  const selection = { range: 'current', period: '2026-12', dimension: 'month', years: ['2026', '2025'], today: '2026-12-11' };
  const result = await loadDashboard(selection, trendRequest);

  assert.equal(result.error, undefined);
  assert.ok(result.data.scope.summary.total.amount > 0);
  assert.ok(result.data.monthToDate, '应生成本月至今对比');
  assert.equal(sent.length, 1, '月汇总和三个日趋势应一次发出');
  assert.deepEqual(sent[0], [
    { dimension: 'month' }, { dimension: 'day', parentPeriod: '2026-12' },
    { dimension: 'day', parentPeriod: '2026-11' }, { dimension: 'day', parentPeriod: '2025-12' }
  ]);
});

test('已完成的相同趋势在本轮加载复用，失败后允许重新请求', async () => {
  let requests = 0;
  const trendRequest = createTrendBatcher(async () => {
    requests += 1;
    return requests === 1 ? { error: '网络错误', status: 0 } : { data: [[monthRow('2026-12', 500)]], status: 200 };
  });
  const query = { dimension: 'month' };
  assert.equal((await trendRequest(query)).error, '网络错误');
  const result = await trendRequest(query);
  assert.equal(result.data[0].summary.total.amount, 500);
  assert.strictEqual(await trendRequest(query), result);
  assert.equal(requests, 2);
});
