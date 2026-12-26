import { formatMoneyCents as money, formatPercentBps, formatPercentValue } from './money.js';

export function revenueLabel(summary) {
  if (summary.isForecast) return '预计营业额';
  return summary.U > 0 ? '营业额估算' : '营业额';
}

// 结果直接使用卡片的显示值，明细只列出参与该指标计算的数据。
export function metricDetails(key, s, daysInPeriod) {
  const recorded = [s.isForecast ? '预计收款' : '已记录收款', money(s.R)];
  const count = [s.isForecast ? '预计收款笔数' : '收款笔数', `${s.N} 笔`];
  const revenue = [revenueLabel(s), money(s.S)];
  const goods = ['商品毛利估算', s.G == null ? '待配置' : money(s.G)];
  const cost = ['经营成本', money(s.C)];
  const ratio = ['未记录收入比例', s.revenueEstimationStopped ? `${s.missingRevenueStopMonth} 起停用`
    : s.ratioConfigured ? formatPercentBps(s.rBps) : '未设置（按 0%）'];
  const missing = ['未记录收入估算', money(s.U)];
  const margin = ['参考毛利率', s.referenceMarginBps == null ? '待配置'
    : formatPercentBps(s.referenceMarginBps) + (s.referenceMargin.type === 'recorded' ? '（已录入加权）' : '（兜底配置）')];
  const coverage = ['已填毛利笔数', `${s.coverage.coveredCount} / ${s.coverage.totalCount} 笔`];
  const elapsed = Number(s.cutoffDate?.slice(8));
  switch (key) {
    case 'revenue':
      return {
        formula: s.rBps > 0
          ? `${revenue[0]} = ${recorded[0]} ÷（1 − 未记录收入比例）。未记录收入只用于估算。`
          : `${revenue[0]} = ${recorded[0]}。本月未计入额外的未记录收入。`,
        rows: [recorded, ratio, missing]
      };
    case 'profit':
      return {
        formula: s.isForecast
          ? '预计商品毛利 = 累计商品毛利 + 剩余天数预计营业额 × 参考毛利率。'
          : '商品毛利 = 已录入毛利 +（未填毛利的收款额 + 未记录收入估算）× 参考毛利率。',
        rows: s.isForecast
          ? [['累计商品毛利', money(s.mtd.G)], ['剩余天数预计营业额', money(Math.max(0, s.S - s.mtd.S))], margin, coverage]
          : [['已录入毛利', money(s.enteredProfitCents)], ['已覆盖销售额', money(s.coveredAmountCents)],
            ['未填毛利的收款额', money(s.uncoveredRecordedCents)], missing, margin, coverage]
      };
    case 'cost':
      return {
        formula: s.mode === 'cumulative'
          ? '经营成本按类别合计。固定费用和预算按已过天数分摊，单次支出按发生日计入。'
          : '经营成本按类别合计，优先采用当月实际支出，缺少支出记录时采用预算。',
        rows: s.cost.rows.filter((row) => row.included).map((row) => [
          row.label, row.source === 'missing' ? '未配置' : money(row.amountCents) + (row.complete ? '' : '（部分）')
        ])
      };
    case 'people':
      return s.isForecast ? {
        formula: '预计收款笔数 = 已记录笔数 ÷ 已过天数 × 全月天数，四舍五入到整笔。',
        rows: [['已记录笔数', `${s.mtd.N} 笔`], ['已过天数', `${elapsed} 天`], ['全月天数', `${daysInPeriod} 天`]]
      } : {
        formula: '收款笔数是各渠道录入的笔数之和。同一位顾客多次付款会分别计数，未记录收入不折算笔数。',
        rows: s.byChannel.map((row) => [row.label, `${row.people} 笔`])
      };
    case 'ticket':
      return {
        formula: `${s.isForecast ? '预计客单价' : '客单价'} = ${recorded[0]} ÷ ${count[0]}。未记录收入估算不参与计算。`,
        rows: [recorded, count]
      };
    case 'margin':
      return {
        formula: `综合毛利率 = 商品毛利估算 ÷ ${revenue[0]} × 100%。经营成本不从商品毛利中扣除。`,
        rows: [goods, revenue]
      };
    case 'daily':
      return {
        formula: `日均营业额 = ${revenue[0]} ÷ 统计期自然日数。没有收款的日期也计入天数。`,
        rows: [revenue, ['统计期自然日数', `${daysInPeriod} 天`]]
      };
    case 'net':
      return {
        formula: '经营收益 = 商品毛利估算 − 经营成本。费用配置不全时，收益可能偏高。',
        rows: [goods, cost, ['收益率', formatPercentValue(s.profitRate)]]
      };
    default:
      return {
        formula: '经营收益 = 商品毛利估算 − 经营成本。估算值仅用于分析。',
        rows: [recorded, ratio, missing, revenue, coverage, ['销售额覆盖率', formatPercentValue(s.coverage.sales, 1)],
          ['已录入毛利', money(s.enteredProfitCents)], ['已覆盖销售额', money(s.coveredAmountCents)], margin, goods, cost,
          ['成本完整性', s.costComplete ? '已完整配置' : '部分成本待补全'], ['经营收益', money(s.P)]]
      };
  }
}
