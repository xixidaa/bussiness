import {
  formatMoneyCents, formatPercentValue, formatSignedMoneyCents, roundDiv, safeRatio
} from './money.js';

export function compareValue(current, baseline) {
  if (current == null || baseline == null) return { delta: null, percent: null, direction: 'none' };
  const delta = current - baseline;
  const percent = baseline > 0 ? delta / baseline * 100 : null;
  return { delta, percent, direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat' };
}

export function compareProfit(current, baseline) {
  if (current == null || baseline == null) return { delta: null, percent: null, direction: 'none', text: '暂无可比' };
  const delta = current - baseline;
  if (baseline > 0 && current < 0) return { delta, percent: null, direction: 'down', text: '由盈转亏' };
  if (baseline < 0 && current >= 0) return { delta, percent: null, direction: 'up', text: '由亏转盈' };
  if (baseline > 0) {
    const percent = delta / baseline * 100;
    return {
      delta, percent, direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
      text: delta === 0 ? '持平' : `${delta > 0 ? '增长' : '下降'} ${Math.abs(percent).toFixed(1)}%`
    };
  }
  if (baseline < 0 && current < 0) return { delta, percent: null, direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat', text: delta === 0 ? '持平' : delta > 0 ? '亏损收窄' : '亏损扩大' };
  return { delta, percent: null, direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat', text: delta === 0 ? '持平' : delta > 0 ? '扭亏为盈' : '由盈转亏' };
}

export function decomposeRevenue({ current, baseline }) {
  if (!current || !baseline) return { available: false, reason: '暂无可比数据' };
  if (!(current.N > 0) || !(baseline.N > 0)) return { available: false, reason: '无有效笔数，无法拆解' };
  if (current.R == null || baseline.R == null) return { available: false, reason: '收入数据不完整' };
  if (current.dailyIncomplete || baseline.dailyIncomplete) {
    return { available: false, reason: '仅有月汇总，无法按相同日期间截取' };
  }
  // 笔数与客单价只解释已记录收款，未记录收入估算的变化单列。
  const delta = current.R - baseline.R;
  const estimateEffect = (current.U ?? 0) - (baseline.U ?? 0);
  const countEffect = roundDiv((current.N - baseline.N) * baseline.R, baseline.N);
  const ticketEffect = delta - countEffect;
  const baselineTicket = roundDiv(baseline.R, baseline.N);
  const currentTicket = roundDiv(current.R, current.N);
  return {
    available: true,
    baselineR: baseline.R,
    currentR: current.R,
    delta,
    hasEstimates: current.U > 0 || baseline.U > 0,
    estimateEffect,
    revenueDelta: delta + estimateEffect,
    baselineN: baseline.N,
    currentN: current.N,
    baselineTicket,
    currentTicket,
    countEffect,
    ticketEffect,
    sum: countEffect + ticketEffect,
    baselineLabel: baseline.year || baseline.month,
    currentLabel: current.year || current.month
  };
}

function coverageText(summary) {
  const count = summary.coverage?.count;
  const sales = summary.coverage?.sales;
  if (count == null && sales == null) return '';
  return `笔数覆盖 ${count == null ? '—' : formatPercentValue(count, 0)}、销售额覆盖 ${sales == null ? '—' : formatPercentValue(sales, 0)}`;
}

export function buildInsights({ summary, comparison = null }) {
  if (!summary) return [];
  const insights = [];
  const add = (key, tag, title, tone, text, priority) => {
    insights.push({ key, tag, title, tone, text, priority });
  };
  if (summary.P == null) {
    add('net', '待配置', '经营收益待配置', 'warn', '经营收益待配置：参考毛利率缺失，暂不能计算经营收益。', 10);
  } else if (summary.P < 0) {
    add('net', '亏损', '尚未覆盖经营成本', 'bad',
      `经营收益为 ${formatMoneyCents(summary.P)}，当前估算尚未覆盖经营成本。`, 10);
  } else {
    add('net', '盈利', '已覆盖经营成本', 'good',
      `经营收益为 ${formatMoneyCents(summary.P)}，当前估算已覆盖已配置成本。`, 10);
  }
  if (!summary.costComplete) {
    add('costIncomplete', '成本', '成本未完整配置', 'warn',
      '成本未完整配置，收益仅按已配置成本测算，可能高估。', 20);
  }
  if (summary.coverage && (summary.coverage.count != null || summary.coverage.sales != null)) {
    const lowCount = summary.coverage.count != null && summary.coverage.count < 0.8;
    const lowSales = summary.coverage.sales != null && summary.coverage.sales < 0.8;
    if (lowCount || lowSales) {
      add('coverage', '覆盖', '毛利覆盖偏低', 'warn',
        `毛利覆盖不足：${coverageText(summary)}，估算不确定性较高。`, 30);
    }
  }
  if (summary.U > 0) {
    add('unrecorded', '估算', '含未记录收入估算', 'info',
      `营业额含未记录收入估算 ${formatMoneyCents(summary.U)}（缺失比例 ${formatPercentValue(summary.rBps / 10000, 2)}），该部分不是已收款。`, 50);
  }
  if (comparison?.peopleDelta != null && comparison?.ticketDelta != null) {
    const { peopleDelta, ticketDelta } = comparison;
    let pattern = '';
    let title = '量价变化';
    if (peopleDelta < 0 && ticketDelta > 0) { pattern = '笔数下降、客单价上升'; title = '量减价升'; }
    else if (peopleDelta > 0 && ticketDelta < 0) { pattern = '笔数上升、客单价下降'; title = '量增价减'; }
    else if (peopleDelta > 0 && ticketDelta > 0) { pattern = '笔数与客单价均上升'; title = '量价齐升'; }
    else if (peopleDelta < 0 && ticketDelta < 0) { pattern = '笔数与客单价均下降'; title = '量价齐跌'; }
    if (pattern) {
      add('priceVolume', '量价', title, 'info',
        `量价拆解显示：${pattern}；笔数影响 ${formatSignedMoneyCents(comparison.countEffect)}，客单价影响 ${formatSignedMoneyCents(comparison.ticketEffect)}。以上为同期变化拆解，不代表确定原因。`, 40);
    }
  }
  if (summary.C > 0 && summary.S > 0) {
    add('costRatio', '成本', '经营成本占比', 'info',
      `经营成本占营业额 ${formatPercentValue(summary.costRatio, 1)}。`, 60);
  }
  return insights.slice(0, 5);
}

export function comparisonLabel(mode, monthIsCurrent) {
  if (monthIsCurrent && mode === 'cumulative') return '较上月同期';
  if (monthIsCurrent && mode === 'forecast') return '较上月全月';
  return '较上月';
}

export function annualComparisonLabel(currentYearMode) {
  return currentYearMode === 'forecast' ? '预测对比去年全年' : '累计对比去年同期';
}

export function rateChangeText(currentRate, baselineRate) {
  if (currentRate == null || baselineRate == null) return '—';
  const delta = (currentRate - baselineRate) * 100;
  if (Math.abs(delta) < 0.05) return '持平';
  return `${delta > 0 ? '+' : '−'}${Math.abs(delta).toFixed(1)} 个百分点`;
}

export function valueChangeText(change, { percent = true } = {}) {
  if (!change || change.delta == null) return '—';
  if (change.delta === 0) return '持平';
  const sign = change.delta > 0 ? '+' : '−';
  const amount = formatSignedMoneyCents(change.delta);
  if (percent && change.percent != null) return `${amount}（${sign}${Math.abs(change.percent).toFixed(1)}%）`;
  return amount;
}

export { safeRatio };
