import {
  formatMoneyCents, formatPercentBps, formatPercentValue, formatSignedMoneyCents, roundDiv
} from './money.js';
import { rateChangeText } from './comparison.js';
import { revenueLabel } from './metric-details.js';
import { COST_LABELS } from './costs.js';
import { monthEnd } from './settings.js';

const pad = (value) => String(value).padStart(2, '0');

function monthDay(date) {
  const [, month, day] = String(date).split('-').map(Number);
  return `${month}月${day}日`;
}

function rangeText(month, end) {
  const [year, monthNumber] = String(month).split('-').map(Number);
  const [, endMonth, endDay] = String(end).split('-').map(Number);
  return `${year}.${pad(monthNumber)}.01 — ${pad(endMonth)}.${pad(endDay)}`;
}

function directionOf(delta) {
  if (delta == null) return 'none';
  return delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
}

function signedPercent(percent) {
  if (percent == null) return '';
  if (percent === 0) return '0.0%';
  return `${percent > 0 ? '+' : '−'}${Math.abs(percent).toFixed(1)}%`;
}

function changeParts(change, { kind = 'money' } = {}) {
  if (!change || change.delta == null) {
    return { direction: 'none', arrow: '', text: '—', detail: '', comparable: false };
  }
  const direction = change.direction || directionOf(change.delta);
  if (change.delta === 0) {
    return { direction: 'flat', arrow: '', text: '持平', detail: '', comparable: true };
  }
  const arrow = direction === 'up' ? '↑' : direction === 'down' ? '↓' : '';
  let main = '';
  if (kind === 'count') {
    main = `${change.delta > 0 ? '+' : '−'}${Math.abs(change.delta)} 笔`;
  } else {
    main = formatSignedMoneyCents(change.delta);
  }
  const percent = change.percent != null ? `（${signedPercent(change.percent)}）` : '';
  return { direction, arrow, text: `${main}${percent}`, detail: main, comparable: true };
}

function buildProfitChange(change, label) {
  if (!change || change.delta == null) {
    return { direction: 'none', arrow: '', label, percentText: '', deltaText: '', text: '暂无可比', comparable: false };
  }
  if (change.delta === 0) {
    return { direction: 'flat', arrow: '', label, percentText: '', deltaText: '', text: '持平', comparable: true };
  }
  const direction = change.direction || directionOf(change.delta);
  const arrow = direction === 'up' ? '↑' : direction === 'down' ? '↓' : '';
  const deltaText = formatSignedMoneyCents(change.delta);
  if (change.percent != null) {
    const percentText = `${Math.abs(change.percent).toFixed(1)}%`;
    return { direction, arrow, label, percentText, deltaText, text: `${arrow} ${percentText}`.trim(), comparable: true };
  }
  return {
    direction, arrow, label, percentText: '', deltaText,
    text: change.text || (arrow ? `${arrow} ${deltaText}` : deltaText), comparable: true
  };
}

export function buildOverviewHero({ summary, comparison, isCurrent, fullCost }) {
  if (!summary) return null;
  const c = comparison || {};
  const coverage = summary.coverage || {};
  const count = coverage.count;
  const sales = coverage.sales;
  const reference = summary.referenceMargin;
  const referenceType = reference?.type === 'recorded' ? 'recorded' : reference?.type === 'fallback' ? 'fallback' : 'missing';
  const referenceText = referenceType === 'missing'
    ? '参考毛利率待配置'
    : `参考毛利率 ${formatPercentBps(summary.referenceMarginBps)} · ${referenceType === 'recorded' ? '样本加权' : '兜底设置'}`;
  const missing = (summary.cost?.missingCategories || []).map((key) => ({
    key, label: COST_LABELS[key] || key
  }));
  const isEstimated = summary.U > 0
    || (sales != null && sales < 1)
    || referenceType === 'fallback';
  const badge = summary.isForecast ? '预测' : summary.P == null ? '待配置' : isEstimated ? '估算' : '';
  const title = summary.isForecast ? '预计经营收益' : isCurrent ? '本月经营收益' : '经营收益';
  const end = summary.mode === 'forecast' ? monthEnd(summary.month) : (summary.cutoffDate || monthEnd(summary.month));
  const cutoffText = summary.cutoffDate ? `截至 ${monthDay(summary.cutoffDate)}` : '完整月份';
  return {
    title,
    badge,
    amount: summary.P == null ? '待配置' : formatMoneyCents(summary.P),
    amountNegative: summary.P != null && summary.P < 0,
    profitRateText: formatPercentValue(summary.profitRate),
    profitTone: summary.P == null ? 'warn' : summary.P < 0 ? 'bad' : 'good',
    change: buildProfitChange(c.profit, c.label || '较上月同期'),
    rangeText: rangeText(summary.month, end),
    cutoffText,
    coverage: {
      count: {
        value: count,
        text: formatPercentValue(count, 1),
        width: count == null ? 0 : Math.max(0, Math.min(100, count * 100)),
        note: `已填毛利 ${coverage.coveredCount ?? 0} / ${coverage.totalCount ?? 0} 笔`
      },
      sales: {
        value: sales,
        text: formatPercentValue(sales, 1),
        width: sales == null ? 0 : Math.max(0, Math.min(100, sales * 100)),
        note: sales == null
          ? '暂无销售额覆盖数据'
          : sales < 1
            ? (summary.referenceMarginBps != null ? '未填部分按参考毛利率估算' : '未填部分待补录毛利')
            : '已覆盖全部已记录收款'
      }
    },
    reference: {
      type: referenceType,
      text: referenceText,
      configured: summary.referenceMarginBps != null
    },
    unrecorded: summary.U > 0 ? {
      amountText: formatMoneyCents(summary.U),
      ratioText: formatPercentBps(summary.rBps),
      text: `含未记录收入估算 ${formatMoneyCents(summary.U)}（${formatPercentBps(summary.rBps)}），未计入已记录收款。`
    } : null,
    cost: {
      complete: Boolean(summary.costComplete),
      statusText: summary.costComplete ? '已覆盖已配置成本' : '仅按已配置成本测算，可能高估',
      missing
    },
    reasons: summary.reasons || [],
    showSettingsLink: summary.G == null,
    fullCostText: isCurrent && !summary.isForecast && fullCost != null ? formatMoneyCents(fullCost) : null
  };
}

export function buildComposition(summary, fullCost, isCurrent) {
  if (!summary) return null;
  const costNote = `${summary.costComplete ? '已完整配置' : '部分成本待补全'}${summary.costRatio == null ? '' : ` · 占营业额 ${formatPercentValue(summary.costRatio, 1)}`}`;
  return {
    revenue: {
      key: 'revenue',
      label: revenueLabel(summary),
      value: formatMoneyCents(summary.S),
      note: summary.U > 0
        ? `含未记录收入估算 ${formatMoneyCents(summary.U)}`
        : summary.isForecast ? '按预计收款计算' : '按已记录收款计算'
    },
    goods: {
      loss: summary.G < 0,
      key: 'profit',
      label: '商品毛利估算',
      value: summary.G == null ? '待配置' : formatMoneyCents(summary.G),
      note: summary.G == null
        ? '参考毛利率待配置'
        : `毛利率 ${formatPercentValue(summary.grossMarginRate)}`
    },
    cost: {
      key: 'cost',
      label: '经营成本',
      value: formatMoneyCents(summary.C),
      note: costNote,
      fullCostText: isCurrent && !summary.isForecast && fullCost != null ? formatMoneyCents(fullCost) : null
    },
    formula: {
      loss: summary.P < 0,
      left: '商品毛利 − 经营成本',
      right: `= 经营收益 ${summary.P == null ? '待配置' : formatMoneyCents(summary.P)}`
    }
  };
}

export function buildOperations(summary, comparison, daysInPeriod) {
  if (!summary) return [];
  const c = comparison || {};
  const ticket = summary.N > 0 ? roundDiv(summary.R, summary.N) : null;
  const daily = summary.S == null ? null : roundDiv(summary.S, daysInPeriod);
  const marginDelta = c.grossMarginDelta;
  const marginDirection = directionOf(marginDelta);
  const marginText = marginDelta == null
    ? '—'
    : rateChangeText(summary.grossMarginRate, c.baseline?.grossMarginRate);
  return [
    {
      key: 'people',
      label: summary.isForecast ? '预计收款笔数' : '收款笔数',
      value: `${summary.N} 笔`,
      change: changeParts(c.people, { kind: 'count' })
    },
    {
      key: 'ticket',
      label: summary.isForecast ? '预计客单价' : '客单价',
      value: formatMoneyCents(ticket),
      change: changeParts(c.ticket, { kind: 'cents' })
    },
    {
      key: 'margin',
      label: '综合毛利率',
      value: formatPercentValue(summary.grossMarginRate),
      change: {
        direction: marginDirection,
        arrow: '',
        text: marginText,
        detail: '',
        comparable: marginDelta != null
      }
    },
    {
      key: 'daily',
      label: '日均营业额',
      value: formatMoneyCents(daily),
      change: changeParts(c.daily, { kind: 'cents' })
    }
  ];
}

export function summarizeTrendPoints(points = []) {
  const finite = [];
  points.forEach((point, index) => {
    const value = point?.value;
    if (typeof value === 'number' && Number.isFinite(value)) finite.push({ index, value });
  });
  if (!finite.length) {
    return {
      hasData: false, averageValue: null, averageCents: null, averageText: '—',
      peakIndex: -1, peakPeriod: '', peakLabel: '', peakShortLabel: '', peakValue: null, peakCents: null, peakText: '—'
    };
  }
  const sum = finite.reduce((total, item) => total + item.value, 0);
  const averageCents = Math.round(sum * 100 / finite.length);
  let peak = finite[0];
  for (const item of finite) {
    if (item.value > peak.value) peak = item;
  }
  const peakCents = Math.round(peak.value * 100);
  const peakPeriod = points[peak.index]?.period || '';
  const peakLabel = peakPeriod
    ? `${Number(peakPeriod.slice(5, 7))}/${Number(peakPeriod.slice(8, 10))}`
    : '';
  return {
    hasData: true,
    averageValue: averageCents / 100,
    averageCents,
    averageText: formatMoneyCents(averageCents),
    peakIndex: peak.index,
    peakPeriod,
    peakLabel,
    peakShortLabel: peakPeriod ? `${Number(peakPeriod.slice(8, 10))}日` : '',
    peakValue: peak.value,
    peakCents,
    peakText: formatMoneyCents(peakCents)
  };
}

export function buildChannelSummary(rows = []) {
  let recordedShare = 0;
  for (const row of rows) {
    if (!row.estimated && Number.isFinite(row.share)) recordedShare += row.share;
  }
  recordedShare = Math.round(recordedShare * 10000) / 10000;
  return {
    recordedShare,
    recordedShareText: formatPercentValue(recordedShare, 1),
    hasEstimated: rows.some((row) => row.estimated),
    stackRows: rows.map((row) => ({
      ...row,
      width: Number.isFinite(row.share)
        ? Math.round(Math.max(0, Math.min(100, row.share * 100)) * 100) / 100
        : 0
    }))
  };
}

export function orderOverviewInsights(insights = []) {
  return [...insights]
    .sort((left, right) => (left.priority ?? 100) - (right.priority ?? 100))
    .slice(0, 5);
}
