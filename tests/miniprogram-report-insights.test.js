import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportInsights } from '../miniprogram/src/services/report-insights.js';

function report(overrides = {}) {
  return {
    current: {
      type: 'month', start: '2026-03-01', end: '2026-03-31', label: '2026 年 3 月',
      hasData: true, amount: 200, people: 8, average: 25
    },
    previous: {
      type: 'month', start: '2026-02-01', end: '2026-02-28',
      hasData: true, amount: 100, people: 4, average: 25
    },
    change: { amount: 100, people: 100, average: 0 },
    slices: [{ key: 'wechat', label: '微信', value: 200, before: 100, share: 100, change: 100 }],
    trend: null,
    unsplit: '',
    previousUnsplit: '',
    ...overrides
  };
}

function monthPoints() {
  return Array.from({ length: 28 }, (_, index) => {
    const day = index + 1;
    const period = `2026-02-${String(day).padStart(2, '0')}`;
    if (day === 5) return { period, hasData: false, value: null, people: null };
    const value = day <= 10 ? 10 : day <= 20 ? 20 : 30;
    return { period, hasData: true, value, people: 1 };
  });
}

test('收款增长用笔数增加解释原因，不再展示贡献拆解', () => {
  const summary = buildReportInsights({ type: 'month', report: report() })
    .insights.find((item) => item.key === 'summary');
  assert.equal(summary.tone, 'good');
  assert.equal(summary.direction, 'up');
  assert.equal(summary.headline, '收款较上期增长 100.0%，多收 ¥100.00');
  assert.equal(summary.meaning, '笔数多 4 笔（+100.0%），是收款增长的主要原因。');
  assert.equal(summary.action, '');
  assert.doesNotMatch(summary.text, /贡献/);
});

test('收款下降用笔数和客单价变化解释原因，并给出核对建议', () => {
  const summary = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, amount: 160, people: 6, average: 26.67 },
      previous: { ...report().previous, amount: 200, people: 10, average: 20 },
      change: { amount: -20, people: -40, average: 33.3 },
      slices: [
        { key: 'wechat', label: '微信', value: 150, before: 180, share: 93.8, change: -16.7 },
        { key: 'cash', label: '现金', value: 10, before: 20, share: 6.2, change: -50 }
      ]
    })
  }).insights.find((item) => item.key === 'summary');
  assert.equal(summary.tone, 'bad');
  assert.equal(summary.direction, 'down');
  assert.equal(summary.headline, '收款较上期下降 20.0%，少收 ¥40.00');
  assert.equal(summary.meaning, '笔数少 4 笔（−40.0%），客单价虽提高 33.3%，但没能抵消单量下滑。');
  assert.equal(summary.action, '建议重点看笔数减少的原因（日期或渠道）。');
});

test('收款下降且存在缺录时，先提示核对数据完整性', () => {
  const summary = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, amount: 160, people: 6, average: 26.67 },
      previous: { ...report().previous, amount: 200, people: 10, average: 20 },
      change: { amount: -20, people: -40, average: 33.3 },
      trend: {
        peak: 0,
        recorded: 20,
        series: [{
          points: Array.from({ length: 28 }, (_, index) => ({
            period: `2026-02-${String(index + 1).padStart(2, '0')}`,
            hasData: true,
            value: 10,
            people: 1
          }))
        }]
      }
    })
  }).insights.find((item) => item.key === 'summary');
  assert.equal(summary.action, '本期有缺录，建议先核对数据完整性，再重点看笔数减少的原因。');
});

test('靠客单价拉动的增长会提示关注笔数下滑', () => {
  const summary = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, amount: 200, people: 8, average: 25 },
      previous: { ...report().previous, amount: 100, people: 10, average: 10 },
      change: { amount: 100, people: -20, average: 150 }
    })
  }).insights.find((item) => item.key === 'summary');
  assert.equal(summary.tone, 'good');
  assert.equal(summary.meaning, '笔数少 2 笔（−20.0%），但客单价提高 150.0%，带动收款增长。');
  assert.equal(summary.action, '建议关注笔数下滑趋势，别只靠客单价增长。');
});

test('笔数增长但客单价下降时指出增长质量并提示折扣风险', () => {
  const summary = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, amount: 220, people: 12, average: 18.33 },
      previous: { ...report().previous, amount: 200, people: 10, average: 20 },
      change: { amount: 10, people: 20, average: -8.3 },
      slices: [
        { key: 'wechat', label: '微信', value: 220, before: 200, share: 100, change: 10 }
      ]
    })
  }).insights.find((item) => item.key === 'summary');
  assert.equal(summary.tone, 'good');
  assert.equal(summary.meaning, '笔数多 2 笔（+20.0%），但客单价下降 8.3%，增长主要靠笔数增加。');
  assert.equal(summary.action, '客单价在下降，留意是否低价单或折扣变多。');
});

test('小幅变化表述为基本持平，上期无记录不编造环比', () => {
  const flat = buildReportInsights({
    type: 'month',
    report: report({ change: { amount: 0.5, people: 0.5, average: 0 } })
  }).insights.find((item) => item.key === 'summary');
  assert.equal(flat.tone, 'info');
  assert.equal(flat.direction, '');
  assert.equal(flat.headline, '收款较上期基本持平');
  assert.match(flat.meaning, /^本期收款 ¥200\.00，笔数 8 笔（\+0\.5%），客单价 ¥25\.00（持平）。$/);
  assert.equal(flat.action, '');

  const first = buildReportInsights({
    type: 'month',
    report: report({
      previous: { hasData: false, amount: 0, people: 0, average: null },
      change: { amount: null, people: null, average: null }
    })
  }).insights.find((item) => item.key === 'summary');
  assert.equal(first.headline, '本期收款 ¥200.00');
  assert.equal(first.meaning, '笔数 8 笔，客单价 ¥25.00。');
  assert.equal(first.action, '');
  assert.doesNotMatch(first.text, /较上期/);
});

test('渠道结论用占比和下滑渠道说明问题，并指出集中度风险', () => {
  const mixed = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, amount: 100 },
      previous: { ...report().previous, amount: 100 },
      change: { amount: 0, people: 0, average: 0 },
      slices: [
        { key: 'wechat', label: '微信', value: 60, before: 40, share: 60, change: 50 },
        { key: 'cash', label: '现金', value: 40, before: 60, share: 40, change: -33.3 }
      ]
    })
  }).insights.find((item) => item.key === 'channel');
  assert.equal(mixed.tone, 'info');
  assert.equal(mixed.headline, '微信仍是第一大渠道，占 60.0%');
  assert.match(mixed.meaning, /微信占比较上期提升 20\.0 个百分点/);
  assert.match(mixed.meaning, /微信多收 ¥20\.00，变化最大/);
  assert.equal(mixed.action, '建议核对现金收款是否漏录或客户付款方式变化。');

  const concentrated = buildReportInsights({ type: 'month', report: report() })
    .insights.find((item) => item.key === 'channel');
  assert.equal(concentrated.tone, 'warn');
  assert.equal(concentrated.headline, '微信占 100.0%，收入高度依赖单一渠道');
  assert.equal(concentrated.meaning, '微信多收 ¥100.00，变化最大；本期仅该渠道有收款。');
  assert.equal(concentrated.action, '建议关注单一渠道收款稳定性，核对其他渠道是否有漏录。');
});

test('高度依赖单一渠道且其他渠道下滑时，同时提示集中度和下滑渠道', () => {
  const channel = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, amount: 100 },
      previous: { ...report().previous, amount: 120 },
      change: { amount: -16.7, people: -20, average: 4.2 },
      slices: [
        { key: 'wechat', label: '微信', value: 96.6, before: 86.3, share: 96.6, change: 11.9 },
        { key: 'alipay', label: '支付宝', value: 3.4, before: 33.7, share: 3.4, change: -89.9 }
      ]
    })
  }).insights.find((item) => item.key === 'channel');
  assert.equal(channel.tone, 'warn');
  assert.equal(channel.headline, '微信占 96.6%，收入高度依赖单一渠道');
  assert.match(channel.meaning, /其他渠道合计只占 3\.4%/);
  assert.match(channel.meaning, /支付宝少收 ¥30\.30，变化最大/);
  assert.equal(channel.action, '建议核对支付宝收款是否漏录，并关注单一渠道集中度。');
});

test('周报含月汇总渠道时不比较变化，也不生成变化最大渠道', () => {
  const { insights } = buildReportInsights({
    type: 'week',
    report: report({
      current: { ...report().current, type: 'week', start: '2026-03-02', end: '2026-03-08' },
      previous: { ...report().previous, type: 'week', start: '2026-02-23', end: '2026-03-01' },
      change: { amount: null, people: null, average: null },
      unsplit: '现金',
      previousUnsplit: '现金'
    })
  });
  const summary = insights.find((item) => item.key === 'summary');
  assert.equal(summary.headline, '本期收款 ¥200.00');
  assert.equal(summary.meaning, '笔数 8 笔，客单价 ¥25.00。');
  const channel = insights.find((item) => item.key === 'channel');
  assert.doesNotMatch(channel.meaning, /较上期|变化最大/);
});

test('月节奏指出收款集中在哪个时段，并提示未录入天数', () => {
  const points = monthPoints();
  const { insights, notes } = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, start: '2026-02-01', end: '2026-02-28', amount: 530, people: 27 },
      trend: { peak: 20, recorded: 27, series: [{ points }] }
    })
  });
  const rhythm = insights.find((item) => item.key === 'rhythm');
  assert.equal(rhythm.tone, 'info');
  assert.equal(rhythm.headline, '最高日为 02-21（¥30.00）');
  assert.equal(rhythm.meaning, '上旬/中旬/下旬分别占 17.0%/37.7%/45.3%，收款主要集中在下旬。');
  assert.equal(rhythm.action, '');
  assert.ok(notes.some((note) => /本期有 1 天未录入/.test(note)));
});

test('周节奏解释周末与工作日的差异，偏弱时给出核对建议', () => {
  const dates = ['2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'];
  const makePoints = (values) => values.map((value, index) => ({
    period: dates[index], hasData: true, value, people: 1
  }));
  const better = buildReportInsights({
    type: 'week',
    report: report({
      current: { ...report().current, type: 'week', start: '2025-12-29', end: '2026-01-04', amount: 280, people: 7 },
      trend: { peak: 6, recorded: 7, series: [{ points: makePoints([10, 20, 30, 40, 50, 60, 70]) }] }
    })
  }).insights.find((item) => item.key === 'rhythm');
  assert.equal(better.headline, '最高日为 01-04（¥70.00）');
  assert.equal(better.meaning, '周末日均 ¥65.00，比工作日（¥30.00）高 116.7%，周末收款更好。');
  assert.equal(better.action, '');

  const weaker = buildReportInsights({
    type: 'week',
    report: report({
      current: { ...report().current, type: 'week', start: '2025-12-29', end: '2026-01-04', amount: 280, people: 7 },
      trend: { peak: 0, recorded: 7, series: [{ points: makePoints([70, 60, 50, 40, 30, 20, 10]) }] }
    })
  }).insights.find((item) => item.key === 'rhythm');
  assert.equal(weaker.meaning, '周末日均 ¥15.00，比工作日（¥50.00）低 70.0%，周末收款偏弱。');
  assert.equal(weaker.action, '周末收款明显偏低，建议核对周末是否有漏录或客流减少。');
});

test('年节奏解释上下半年和相邻月份趋势', () => {
  const values = [100, 120, 140, 160, 180, 300, 120, 140, 160, 180, 200, 220];
  const points = values.map((value, index) => ({
    period: `2026-${String(index + 1).padStart(2, '0')}`,
    hasData: true,
    value,
    people: 1
  }));
  const { insights } = buildReportInsights({
    type: 'year',
    report: report({
      current: { ...report().current, type: 'year', start: '2026-01-01', end: '2026-12-31', amount: 2020, people: 12 },
      trend: { peak: 5, recorded: 12, series: [{ points }] }
    })
  });
  const rhythm = insights.find((item) => item.key === 'rhythm');
  assert.equal(rhythm.headline, '最高月为 6 月（¥300.00，占全年 14.9%）');
  assert.match(rhythm.meaning, /上半年 ¥1,000\.00、下半年 ¥1,020\.00，基本持平/);
  assert.match(rhythm.meaning, /增长月份多于下降月份（10 增 1 降），整体偏上升/);
  assert.equal(rhythm.action, '');
});

test('毛利结论解释盈利变化原因，并给出核对建议', () => {
  const profit = {
    current: { hasData: true, profitCents: 1000, covered: 5, coveredAmountCents: 10000, fullDays: 1 },
    previous: { hasData: true, profitCents: 800, covered: 4, coveredAmountCents: 8000, fullDays: 0 },
    rows: [
      { period: '2026-03-05', profitCents: -200, covered: 1, coveredAmountCents: 1000 },
      { period: '2026-03-10', profitCents: 1200, covered: 4, coveredAmountCents: 9000 },
      { period: '2026-02-20', profitCents: 800, covered: 4, coveredAmountCents: 8000 }
    ]
  };
  const { insights, notes } = buildReportInsights({ type: 'month', report: report(), profit });
  const item = insights.find((entry) => entry.key === 'profit');
  assert.equal(item.tone, 'warn');
  assert.equal(item.headline, '毛利较上期多赚 ¥2.00');
  assert.equal(item.meaning, '本期毛利 ¥10.00，毛利率 10.00%；其中 1 天毛利为负，合计亏损 ¥2.00。');
  assert.equal(item.action, '建议核对负毛利日期的记录。');
  assert.ok(notes.some((note) => /毛利含 1 天全店毛利/.test(note)));
  assert.ok(notes.some((note) => /毛利已覆盖 5 \/ 8 笔/.test(note)));
  assert.ok(notes.some((note) => /结论仅代表已填毛利的记录/.test(note)));
});

test('收款增长但毛利下降时说明新增收款盈利质量偏弱', () => {
  const item = buildReportInsights({
    type: 'month',
    report: report(),
    profit: {
      current: { hasData: true, profitCents: 500, covered: 5, coveredAmountCents: 10000, fullDays: 0 },
      previous: { hasData: true, profitCents: 800, covered: 4, coveredAmountCents: 8000, fullDays: 0 },
      rows: []
    }
  }).insights.find((entry) => entry.key === 'profit');
  assert.equal(item.tone, 'warn');
  assert.equal(item.headline, '收款增长但毛利额下降，需关注');
  assert.equal(item.meaning, '本期毛利 ¥5.00，毛利率 5.00%；较上期少赚 ¥3.00，毛利率下降 5.0 个百分点；新增收款的盈利质量偏弱。');
  assert.equal(item.action, '建议核对低毛利商品、折扣让利或渠道结构变化。');
});

test('毛利降幅大于收款降幅时指出盈利效率变差，上期为负时说明多赚差额', () => {
  const losing = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, amount: 160, people: 6, average: 26.67 },
      previous: { ...report().previous, amount: 200, people: 10, average: 20 },
      change: { amount: -20, people: -40, average: 33.3 }
    }),
    profit: {
      current: { hasData: true, profitCents: 500, covered: 5, coveredAmountCents: 10000, fullDays: 0 },
      previous: { hasData: true, profitCents: 800, covered: 4, coveredAmountCents: 8000, fullDays: 0 },
      rows: []
    }
  }).insights.find((entry) => entry.key === 'profit');
  assert.equal(losing.tone, 'bad');
  assert.equal(losing.direction, 'down');
  assert.equal(losing.headline, '毛利较上期少赚 ¥3.00');
  assert.match(losing.meaning, /毛利降幅大于收款降幅，盈利效率变差/);
  assert.equal(losing.action, '建议关注成本或让利变化，核对高毛利商品销售。');

  const recovered = buildReportInsights({
    type: 'month',
    report: report(),
    profit: {
      current: { hasData: true, profitCents: 500, covered: 5, coveredAmountCents: 10000, fullDays: 0 },
      previous: { hasData: true, profitCents: -100, covered: 4, coveredAmountCents: 8000, fullDays: 0 },
      rows: []
    }
  }).insights.find((entry) => entry.key === 'profit');
  assert.equal(recovered.tone, 'good');
  assert.equal(recovered.direction, 'up');
  assert.equal(recovered.headline, '毛利较上期多赚 ¥6.00');
  assert.match(recovered.meaning, /毛利率提升 6\.3 个百分点/);
  assert.match(recovered.meaning, /毛利率提升，盈利效率改善/);
});

test('本期毛利为负时标记为亏损并给出排查方向', () => {
  const item = buildReportInsights({
    type: 'month',
    report: report({ change: { amount: null, people: null, average: null } }),
    profit: {
      current: { hasData: true, profitCents: -500, covered: 5, coveredAmountCents: 10000, fullDays: 0 },
      previous: { hasData: false, profitCents: 0, covered: 0, coveredAmountCents: 0, fullDays: 0 },
      rows: []
    }
  }).insights.find((entry) => entry.key === 'profit');
  assert.equal(item.tone, 'bad');
  assert.equal(item.headline, '本期毛利 ¥-5.00，仍在亏损');
  assert.equal(item.meaning, '毛利率 -5.00%。');
  assert.equal(item.action, '建议核对亏损来源，优先排查高成本或低毛利商品。');
});

test('无毛利记录时不生成毛利结论，只给出说明', () => {
  const { insights, notes } = buildReportInsights({
    type: 'month',
    report: report(),
    profit: {
      current: { hasData: false, profitCents: 0, covered: 0, coveredAmountCents: 0, fullDays: 0 },
      previous: { hasData: false, profitCents: 0, covered: 0, coveredAmountCents: 0, fullDays: 0 },
      rows: []
    }
  });
  assert.equal(insights.some((item) => item.key === 'profit'), false);
  assert.ok(notes.some((note) => /本期暂无毛利记录，未生成毛利结论/.test(note)));
});

test('结论最多保留四条，按总评、渠道、毛利、节奏排序', () => {
  const points = monthPoints();
  const { insights } = buildReportInsights({
    type: 'month',
    report: report({
      current: { ...report().current, start: '2026-02-01', end: '2026-02-28', amount: 530, people: 27 },
      trend: { peak: 20, recorded: 27, series: [{ points }] }
    }),
    profit: {
      current: { hasData: true, profitCents: 1000, covered: 5, coveredAmountCents: 10000, fullDays: 0 },
      previous: { hasData: true, profitCents: 800, covered: 4, coveredAmountCents: 8000, fullDays: 0 },
      rows: []
    }
  });
  assert.deepEqual(insights.map((item) => item.key), ['summary', 'channel', 'profit', 'rhythm']);
});
