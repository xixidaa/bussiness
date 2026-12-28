import { COST_LABELS } from './costs.js';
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

function salesAdvice(summary, comparison) {
  if (!comparison || summary.isForecast || summary.dailyIncomplete || !(summary.N > 0)) return null;
  const { peopleDelta, ticketDelta, label = '较上期' } = comparison;
  if (!Number.isFinite(peopleDelta) || !Number.isFinite(ticketDelta)) return null;
  const count = peopleDelta === 0 ? '笔数持平' : `收款${peopleDelta > 0 ? '增加' : '减少'} ${Math.abs(peopleDelta)} 笔`;
  const ticket = ticketDelta === 0 ? '客单价持平'
    : `客单价${ticketDelta > 0 ? '提高' : '下降'} ${formatMoneyCents(Math.abs(ticketDelta))}`;
  const text = `${label}，${ticket}，${count}。`;
  if (ticketDelta < 0) {
    const step = Math.min(100, -ticketDelta);
    return {
      title: '用搭配销售提高客单价', text,
      action: `给热销品搭配一款高毛利小件，先试一周。按本期 ${summary.N} 笔不变，客单价提高 ${formatMoneyCents(step)}，可多收 ${formatMoneyCents(step * summary.N)}。同时看总毛利是否增加。`
    };
  }
  if (peopleDelta < 0) {
    return {
      title: '先找出少了哪些订单', text,
      action: '对比两个月相同星期的台账，找出笔数下降最多的日子。先检查畅销品有无缺货，再试一次老客回访，对比下周同日笔数。'
    };
  }
  if (ticketDelta > 0 || peopleDelta > 0) {
    return {
      title: '找出值得保留的畅销组合', text,
      action: '抽查本期大额订单，找出经常一起购买的商品。下周试着放在一起陈列，对比笔数和单笔毛利，再决定是否保留。'
    };
  }
  return null;
}

export function buildInsights({ summary, comparison = null }) {
  if (!summary) return [];
  const insights = [];
  function add(key, tag, title, tone, text, action, priority) {
    insights.push({ key, tag, title, tone, text, action, priority });
  }
  const sales = salesAdvice(summary, comparison);
  if (sales) add('priceVolume', '量价', sales.title, 'info', sales.text, sales.action, 5);

  const marginDrop = !summary.isForecast && !summary.dailyIncomplete
    && Number.isFinite(comparison?.grossMarginDelta) && comparison.grossMarginDelta <= -0.01;
  if (marginDrop) {
    add('margin', '毛利', '查一查哪些商品拉低了毛利率', 'warn',
      `综合毛利率${comparison.label || '较上期'}下降 ${Math.abs(comparison.grossMarginDelta).toFixed(2)} 个百分点。`,
      '先核对两期毛利是否录全，再查热销品进价和折扣。选一款薄利商品试着减少折扣，一周后对比销量和总毛利。', 6);
  }
  if (summary.N === 0 && summary.R === 0 && !summary.isForecast) {
    add('records', '收款', '先核对本期收款', 'warn', '本期没有已记录收款。',
      '先核对台账月份和各渠道流水，补齐漏记的收款后再比较客单价。', 1);
  } else if (summary.P == null) {
    add('net', '待配置', '先补齐毛利数据', 'warn', '缺少参考毛利率，暂时无法计算经营收益。',
      '先在台账补录大额订单的毛利。没有明细时，可在分析设置里填写参考毛利率。', 10);
  } else if (summary.P < 0) {
    add('net', '亏损', '先缩小保本缺口', 'bad',
      `按已配置成本测算，还差 ${formatMoneyCents(-summary.P)} 保本。`,
      '在模拟测算的盈亏平衡中查看保本所需日均笔数。若现有客流难以达到，先核对损耗和采购成本，再试调毛利率。', 3);
  } else if (summary.S > 0 && !marginDrop) {
    const canRaise = summary.grossMarginRate != null && summary.grossMarginRate <= 0.99;
    add('net', summary.P === 0 ? '保本' : '收益', canRaise ? '试算提高毛利率的收益' : '检查可控费用', 'good',
      `${summary.isForecast ? '全月预测' : '本期'}经营收益估算为 ${formatMoneyCents(summary.P)}。`,
      canRaise
        ? `选一款销量高的商品比较供应商报价。营业额和经营成本不变时，综合毛利率提高 1 个百分点，经营收益可增加约 ${formatMoneyCents(roundDiv(summary.S, 100))}。`
        : '对照费用明细检查损耗和其他费用，挑一项可控开支设定下月上限。', 12);
  }
  if (!summary.costComplete) {
    const missing = (summary.cost?.missingCategories || []).map(key => COST_LABELS[key]).filter(Boolean);
    add('costIncomplete', '成本', '先核实尚未计入的费用', 'warn',
      '成本未完整配置，经营收益可能偏高。',
      `到费用配置核对${missing.length ? missing.join('、') : '缺失的费用'}，确认本期未发生的项目填 0，再看是否保本。`, 15);
  }
  const { count, sales: coveredSales } = summary.coverage || {};
  if ((count != null && count < 0.8) || (coveredSales != null && coveredSales < 0.8)) {
    add('coverage', '覆盖', '优先补录大额订单毛利', 'warn', `${coverageText(summary)}。`,
      '在台账中先找金额大、毛利未填的订单，按实际进价补录，再核对综合毛利率。', 20);
  }
  if (summary.U > 0) {
    add('unrecorded', '估算', '核对未记录收入', 'info',
      `营业额含未记录收入估算 ${formatMoneyCents(summary.U)}，这部分未计入实际收款。`,
      '对照现金和各渠道流水。若已经全部入账，在分析设置中核对估算截止月份，避免重复估算。', 50);
  }
  if (summary.C > 0 && summary.S > 0 && summary.costComplete && summary.grossMarginRate <= 0.99 && !marginDrop) {
    add('costRatio', '成本', '找出可压缩的开支', 'info',
      `经营成本占营业额 ${formatPercentValue(summary.costRatio, 1)}。`,
      '在成本费用中对比上月的水电和损耗，选增加最多的一项查原因，下月按相同营业天数复核。', 60);
  }
  return insights;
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
