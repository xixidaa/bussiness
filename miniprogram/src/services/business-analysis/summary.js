import { applyBps, roundDiv, toCentsFromYuan } from './money.js';
import { COST_CATEGORIES, resolveMonthCost, resolveYearCost } from './costs.js';
import {
  dateInMonth, monthEnd, monthStart, naturalDays, resolveSettings
} from './settings.js';

export const CHANNEL_KEYS = ['wechat', 'alipay', 'cash', 'other'];
export const CHANNEL_LABELS = { wechat: '微信', alipay: '支付宝', cash: '现金', other: '其他' };
export const CHANNEL_COLORS = { wechat: '#21864c', alipay: '#2563eb', cash: '#b85a10', other: '#7c3aed' };

function emptyChannels() {
  return Object.fromEntries(CHANNEL_KEYS.map((key) => [key, 0]));
}

export function recordedFromSummary(summary) {
  const channels = emptyChannels();
  const channelCounts = emptyChannels();
  let R = 0;
  let N = 0;
  for (const key of CHANNEL_KEYS) {
    const row = summary?.[key];
    const cents = toCentsFromYuan(row?.amount);
    const people = Number(row?.people) || 0;
    channels[key] = cents;
    channelCounts[key] = people;
    R += cents;
    N += people;
  }
  return { R, N, channels, channelCounts };
}

export function sumTrendRows(rows = [], { through = null } = {}) {
  const channels = emptyChannels();
  const channelCounts = emptyChannels();
  let R = 0;
  let N = 0;
  for (const row of rows) {
    if (through && row.period > through) continue;
    const recorded = recordedFromSummary(row.summary);
    for (const key of CHANNEL_KEYS) {
      channels[key] += recorded.channels[key];
      channelCounts[key] += recorded.channelCounts[key];
    }
    R += recorded.R;
    N += recorded.N;
  }
  return { R, N, channels, channelCounts };
}

export function profitRange(profitDays = [], from, to) {
  const result = { hasData: false, profitCents: 0, covered: 0, coveredAmountCents: 0 };
  for (const row of profitDays) {
    if (row.period < from || row.period > to) continue;
    result.hasData = true;
    result.profitCents += Number(row.profitCents) || 0;
    result.covered += Number(row.covered) || 0;
    result.coveredAmountCents += Number(row.coveredAmountCents) || 0;
  }
  return result;
}

export function referenceMarginFor(profit, fallbackMarginBps = null) {
  if (profit && profit.coveredAmountCents > 0) {
    return { type: 'recorded', profitCents: profit.profitCents, coveredAmountCents: profit.coveredAmountCents };
  }
  if (fallbackMarginBps !== null && fallbackMarginBps !== undefined) {
    return { type: 'fallback', bps: fallbackMarginBps };
  }
  return null;
}

export function referenceMarginBps(reference) {
  if (!reference) return null;
  if (reference.type === 'fallback') return reference.bps;
  return roundDiv(reference.profitCents * 10000, reference.coveredAmountCents);
}

export function applyReferenceMargin(amountCents, reference) {
  if (amountCents == null || !reference) return null;
  if (reference.type === 'fallback') return applyBps(amountCents, reference.bps);
  return roundDiv(amountCents * reference.profitCents, reference.coveredAmountCents);
}

export function estimateRevenue(R, missingRevenueRatioBps = 0) {
  if (!Number.isFinite(R) || R < 0) return { S: null, U: null };
  if (!Number.isFinite(missingRevenueRatioBps) || missingRevenueRatioBps < 0 || missingRevenueRatioBps >= 10000) {
    return { S: null, U: null };
  }
  const S = roundDiv(R * 10000, 10000 - missingRevenueRatioBps);
  return { S, U: S == null ? null : S - R };
}

export function monthlyOnlyChannels(facts, month) {
  const monthly = recordedFromSummary(facts?.monthly?.[month]);
  if (!monthly.R) return [];
  const dayRows = facts?.daily?.[month] || [];
  const days = sumTrendRows(dayRows);
  return CHANNEL_KEYS
    .filter((key) => monthly.channels[key] > 0 && days.channels[key] === 0)
    .map((key) => CHANNEL_LABELS[key]);
}

function buildAnalysisRecord({
  month,
  mode,
  R,
  N,
  channels,
  channelCounts,
  profit,
  config,
  cost,
  S = null,
  U = null,
  G = undefined,
  coverageBase = null,
  isForecast = false,
  basis = mode,
  cutoffDate = null,
  dailyIncomplete = false,
  monthlyOnly = [],
  mtd = null
}) {
  const revenue = S ?? estimateRevenue(R, config.missingRevenueRatioBps).S;
  const missingRevenue = U ?? (revenue == null ? null : revenue - R);
  const reference = referenceMarginFor(profit, config.fallbackMarginBps);
  const uncoveredRecordedCents = Math.max(0, R - profit.coveredAmountCents);
  let goodsProfit = G;
  if (goodsProfit === undefined) {
    if (uncoveredRecordedCents + (missingRevenue || 0) > 0) {
      goodsProfit = reference
        ? profit.profitCents + applyReferenceMargin(uncoveredRecordedCents + missingRevenue, reference)
        : null;
    } else {
      goodsProfit = profit.profitCents;
    }
  }
  const profitCents = goodsProfit == null ? null : goodsProfit - cost.totalCostCents;
  const base = coverageBase || { R, N };
  const coveredCount = base.N > 0 ? Math.min(profit.covered, base.N) / base.N : null;
  const coveredSales = base.R > 0 ? Math.min(profit.coveredAmountCents, base.R) / base.R : null;
  const byChannel = CHANNEL_KEYS.map((key) => ({
    key,
    label: CHANNEL_LABELS[key],
    color: CHANNEL_COLORS[key],
    cents: channels?.[key] || 0,
    people: channelCounts?.[key] ?? null,
    share: revenue > 0 ? (channels?.[key] || 0) / revenue : null
  }));
  const reasons = [];
  if (goodsProfit == null) reasons.push('参考毛利率待配置');
  if (!cost.costComplete) reasons.push('成本未完整配置');
  if (dailyIncomplete) reasons.push('部分渠道仅有月汇总');
  return {
    month,
    mode,
    basis,
    isForecast,
    cutoffDate,
    R,
    N,
    people: N,
    S: revenue,
    U: missingRevenue,
    G: goodsProfit,
    C: cost.totalCostCents,
    P: profitCents,
    profitRate: profitCents == null || revenue == null || revenue <= 0 ? null : profitCents / revenue,
    grossMarginRate: goodsProfit == null || revenue == null || revenue <= 0 ? null : goodsProfit / revenue,
    costRatio: revenue == null || revenue <= 0 ? null : cost.totalCostCents / revenue,
    costComplete: cost.costComplete,
    cost,
    profit,
    enteredProfitCents: profit.profitCents,
    coveredAmountCents: profit.coveredAmountCents,
    coveredCount: profit.covered,
    uncoveredRecordedCents,
    coverage: {
      count: coveredCount,
      sales: coveredSales,
      coveredCount: profit.covered,
      totalCount: base.N,
      coveredAmountCents: profit.coveredAmountCents,
      totalAmountCents: base.R
    },
    referenceMargin: reference,
    referenceMarginBps: referenceMarginBps(reference),
    rBps: config.missingRevenueRatioBps,
    revenueEstimationStopped: config.revenueEstimationStopped,
    missingRevenueStopMonth: config.missingRevenueStopMonth,
    ratioConfigured: config.ratioConfigured,
    fallbackMarginBps: config.fallbackMarginBps,
    businessDays: config.plannedDays,
    includeOwnerCost: config.includeOwnerCost,
    channels: channels || emptyChannels(),
    byChannel,
    monthlyOnlyChannels: monthlyOnly,
    dailyIncomplete,
    reasons,
    mtd
  };
}

function buildFullMonth(facts, month) {
  const summary = facts.monthly?.[month];
  const recorded = recordedFromSummary(summary);
  const profit = profitRange(facts.profitDays, monthStart(month), monthEnd(month));
  const config = resolveSettings(facts.settings, month);
  const cost = resolveMonthCost({
    month, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, mode: 'full'
  });
  return buildAnalysisRecord({
    month, mode: 'full', basis: 'full', ...recorded,
    profit, config, cost, dailyIncomplete: false
  });
}

function buildCurrentCumulative(facts, month, today) {
  const rows = facts.daily?.[month] || [];
  const recorded = sumTrendRows(rows, { through: today });
  const profit = profitRange(facts.profitDays, monthStart(month), today);
  const config = resolveSettings(facts.settings, month);
  const cost = resolveMonthCost({
    month, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, asOf: today, mode: 'cumulative'
  });
  const monthlyOnly = monthlyOnlyChannels(facts, month);
  return buildAnalysisRecord({
    month, mode: 'cumulative', basis: 'cumulative', ...recorded,
    profit, config, cost, cutoffDate: today,
    coverageBase: { R: recorded.R, N: recorded.N }, dailyIncomplete: monthlyOnly.length > 0,
    monthlyOnly
  });
}

function buildCurrentForecast(facts, month, today) {
  const mtd = buildCurrentCumulative(facts, month, today);
  const days = naturalDays(month);
  const elapsed = Number(today.slice(8));
  const R = roundDiv(mtd.R * days, elapsed) ?? 0;
  const N = roundDiv(mtd.N * days, elapsed) ?? 0;
  const revenue = estimateRevenue(R, mtd.rBps).S;
  const remainingRevenue = revenue == null ? null : Math.max(0, revenue - (mtd.S ?? 0));
  let goodsProfit = mtd.G;
  if (goodsProfit != null) {
    if (remainingRevenue > 0) {
      goodsProfit = mtd.referenceMargin ? goodsProfit + applyReferenceMargin(remainingRevenue, mtd.referenceMargin) : null;
    }
  } else if (revenue === 0) {
    goodsProfit = 0;
  }
  const channels = emptyChannels();
  if (mtd.R > 0) {
    for (const key of CHANNEL_KEYS) channels[key] = roundDiv(mtd.channels[key] * R, mtd.R) || 0;
  }
  const config = resolveSettings(facts.settings, month);
  const cost = resolveMonthCost({
    month, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, mode: 'full'
  });
  const result = buildAnalysisRecord({
    month, mode: 'forecast', basis: 'forecast', R, N, channels, profit: mtd.profit, config, cost,
    S: revenue, U: revenue == null ? null : revenue - R, G: goodsProfit,
    coverageBase: { R: mtd.R, N: mtd.N }, isForecast: true, cutoffDate: today,
    dailyIncomplete: mtd.dailyIncomplete, monthlyOnly: mtd.monthlyOnlyChannels, mtd
  });
  return result;
}

export function buildMonthPartial({ facts, month, cutoffDate, today }) {
  const end = cutoffDate > monthEnd(month) ? monthEnd(month) : cutoffDate;
  const rows = facts.daily?.[month] || [];
  const recorded = sumTrendRows(rows, { through: end });
  const profit = profitRange(facts.profitDays, monthStart(month), end);
  const config = resolveSettings(facts.settings, month);
  const cost = resolveMonthCost({
    month, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, asOf: end, mode: 'cumulative'
  });
  const monthlyOnly = monthlyOnlyChannels(facts, month);
  return buildAnalysisRecord({
    month, mode: 'partial', basis: 'partial', ...recorded,
    profit, config, cost, cutoffDate: end,
    coverageBase: { R: recorded.R, N: recorded.N }, dailyIncomplete: monthlyOnly.length > 0,
    monthlyOnly
  });
}

export function buildMonthAnalysis({ facts, month, today, mode = 'full' }) {
  if (!facts) return null;
  const currentMonth = today.slice(0, 7);
  if (month === currentMonth && mode === 'cumulative') return buildCurrentCumulative(facts, month, today);
  if (month === currentMonth && mode === 'forecast') return buildCurrentForecast(facts, month, today);
  return buildFullMonth(facts, month);
}

function combineYearParts({ facts, year, parts, cost, mode, basis, isForecast, cutoffDate, monthsElapsed }) {
  const R = parts.reduce((sum, part) => sum + part.R, 0);
  const N = parts.reduce((sum, part) => sum + part.N, 0);
  const S = parts.reduce((sum, part) => sum + (part.S ?? 0), 0);
  const U = parts.reduce((sum, part) => sum + (part.U ?? 0), 0);
  const hasMissingProfit = parts.some((part) => part.G == null && ((part.S ?? 0) > 0 || (part.U ?? 0) > 0));
  const G = hasMissingProfit ? null : parts.reduce((sum, part) => sum + (part.G ?? 0), 0);
  const P = G == null ? null : G - cost.totalCostCents;
  const channels = emptyChannels();
  for (const part of parts) {
    for (const key of CHANNEL_KEYS) channels[key] += part.channels?.[key] || 0;
  }
  const profit = parts.reduce((sum, part) => ({
    hasData: sum.hasData || part.profit.hasData,
    profitCents: sum.profitCents + part.profit.profitCents,
    covered: sum.covered + part.profit.covered,
    coveredAmountCents: sum.coveredAmountCents + part.profit.coveredAmountCents
  }), { hasData: false, profitCents: 0, covered: 0, coveredAmountCents: 0 });
  const baseR = parts.reduce((sum, part) => sum + (part.coverage?.totalAmountCents || 0), 0);
  const baseN = parts.reduce((sum, part) => sum + (part.coverage?.totalCount || 0), 0);
  const lastMonth = parts[parts.length - 1]?.month || `${year}-12`;
  const fallbackBps = resolveSettings(facts.settings, lastMonth).fallbackMarginBps;
  const reference = referenceMarginFor(profit, fallbackBps);
  const monthlyOnly = [...new Set(parts.flatMap((part) => part.monthlyOnlyChannels || []))];
  const reasons = [];
  if (G == null) reasons.push('参考毛利率待配置');
  if (!cost.costComplete) reasons.push('成本未完整配置');
  if (parts.some((part) => part.dailyIncomplete)) reasons.push('部分渠道仅有月汇总');
  return {
    year,
    mode,
    basis,
    isForecast,
    cutoffDate,
    R,
    N,
    people: N,
    S,
    U,
    G,
    C: cost.totalCostCents,
    P,
    profitRate: P == null || S <= 0 ? null : P / S,
    grossMarginRate: G == null || S <= 0 ? null : G / S,
    costRatio: S <= 0 ? null : cost.totalCostCents / S,
    costComplete: cost.costComplete,
    cost,
    profit,
    referenceMargin: reference,
    referenceMarginBps: referenceMarginBps(reference),
    coverage: {
      count: baseN > 0 ? Math.min(profit.covered, baseN) / baseN : null,
      sales: baseR > 0 ? Math.min(profit.coveredAmountCents, baseR) / baseR : null,
      coveredCount: profit.covered,
      totalCount: baseN,
      coveredAmountCents: profit.coveredAmountCents,
      totalAmountCents: baseR
    },
    channels,
    byChannel: CHANNEL_KEYS.map((key) => ({
      key, label: CHANNEL_LABELS[key], color: CHANNEL_COLORS[key], cents: channels[key],
      share: S > 0 ? channels[key] / S : null
    })),
    monthlyOnlyChannels: monthlyOnly,
    dailyIncomplete: parts.some((part) => part.dailyIncomplete),
    reasons,
    monthlyAvgProfit: P == null || !monthsElapsed ? null : roundDiv(P, monthsElapsed),
    monthsElapsed,
    months: parts
  };
}

function buildFullYear(facts, year) {
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
  const parts = months.map((month) => buildFullMonth(facts, month));
  const cost = resolveYearCost({ year, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, mode: 'full' });
  return combineYearParts({
    facts, year, parts, cost, mode: 'full', basis: 'full', isForecast: false, cutoffDate: `${year}-12-31`, monthsElapsed: 12
  });
}

function buildCumulativeYear(facts, year, today) {
  const currentMonth = today.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
  const completedMonths = months.filter((month) => month < currentMonth);
  const parts = completedMonths.map((month) => buildFullMonth(facts, month));
  if (months.includes(currentMonth)) parts.push(buildCurrentCumulative(facts, currentMonth, today));
  const cost = resolveYearCost({
    year, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, asOf: today, mode: 'cumulative'
  });
  const elapsed = Number(today.slice(8)) / naturalDays(currentMonth);
  return combineYearParts({
    facts, year, parts, cost, mode: 'cumulative', basis: 'cumulative', isForecast: false,
    cutoffDate: today, monthsElapsed: completedMonths.length + elapsed
  });
}

function buildForecastYear(facts, year, today) {
  const currentMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4));
  if (Number(year) !== currentYear) return buildFullYear(facts, year);
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
  const currentIndex = months.indexOf(currentMonth);
  const completedMonths = months.slice(0, currentIndex);
  const remainingMonths = months.slice(currentIndex + 1);
  const completedParts = completedMonths.map((month) => buildFullMonth(facts, month));
  const currentMtd = buildCurrentCumulative(facts, currentMonth, today);
  const currentForecast = buildCurrentForecast(facts, currentMonth, today);
  const completedDays = completedMonths.reduce((sum, month) => sum + naturalDays(month), 0);
  const completedR = completedParts.reduce((sum, part) => sum + part.R, 0);
  const completedN = completedParts.reduce((sum, part) => sum + part.N, 0);
  const elapsed = Number(today.slice(8));
  const dailyR = completedDays > 0
    ? roundDiv(completedR, completedDays)
    : roundDiv(currentMtd.R, elapsed) || 0;
  const dailyN = completedDays > 0
    ? roundDiv(completedN, completedDays)
    : roundDiv(currentMtd.N, elapsed) || 0;
  const ytdProfit = {
    hasData: currentMtd.profit.hasData || completedParts.some((part) => part.profit.hasData),
    profitCents: currentMtd.profit.profitCents + completedParts.reduce((sum, part) => sum + part.profit.profitCents, 0),
    covered: currentMtd.profit.covered + completedParts.reduce((sum, part) => sum + part.profit.covered, 0),
    coveredAmountCents: currentMtd.profit.coveredAmountCents
      + completedParts.reduce((sum, part) => sum + part.profit.coveredAmountCents, 0)
  };
  const ytdReference = referenceMarginFor(ytdProfit, null);
  const remainingParts = remainingMonths.map((month) => {
    const days = naturalDays(month);
    const R = (dailyR || 0) * days;
    const N = (dailyN || 0) * days;
    const config = resolveSettings(facts.settings, month);
    const revenue = estimateRevenue(R, config.missingRevenueRatioBps).S ?? 0;
    const fallbackReference = ytdReference || referenceMarginFor({ coveredAmountCents: 0 }, config.fallbackMarginBps);
    const goods = revenue > 0
      ? (fallbackReference ? applyReferenceMargin(revenue, fallbackReference) : null)
      : 0;
    const cost = resolveMonthCost({
      month, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, mode: 'full'
    });
    const profitCents = goods == null ? null : goods - cost.totalCostCents;
    return {
      month, mode: 'forecast-remainder', basis: 'forecast-remainder', isForecast: true,
      cutoffDate: today, R, N, S: revenue, U: revenue - R, G: goods, C: cost.totalCostCents, P: profitCents,
      costComplete: cost.costComplete, cost, profit: { hasData: false, profitCents: 0, covered: 0, coveredAmountCents: 0 },
      channels: emptyChannels(),
      coverage: { count: null, sales: null, coveredCount: 0, totalCount: 0, coveredAmountCents: 0, totalAmountCents: 0 },
      monthlyOnlyChannels: [], dailyIncomplete: false
    };
  });
  const parts = [...completedParts, currentForecast, ...remainingParts];
  const cost = resolveYearCost({ year, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, mode: 'full' });
  const result = combineYearParts({
    facts, year, parts, cost, mode: 'forecast', basis: 'forecast', isForecast: true,
    cutoffDate: today, monthsElapsed: 12
  });
  result.forecastBasis = {
    dailyRevenueCents: dailyR || 0,
    dailyPeople: dailyN || 0,
    source: completedDays > 0 ? 'completed-months' : 'current-month'
  };
  result.ytdReferenceMargin = ytdReference;
  return result;
}

export function buildYearAnalysis({ facts, year, today, mode = 'full' }) {
  if (!facts) return null;
  const currentYear = Number(today.slice(0, 4));
  if (Number(year) !== currentYear) return buildFullYear(facts, year);
  if (mode === 'cumulative') return buildCumulativeYear(facts, year, today);
  if (mode === 'forecast') return buildForecastYear(facts, year, today);
  return buildFullYear(facts, year);
}

export function buildYearPartial({ facts, year, cutoffDate, today }) {
  const cutoffMonth = cutoffDate.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
  const parts = months.filter((month) => month < cutoffMonth).map((month) => buildFullMonth(facts, month));
  if (months.includes(cutoffMonth)) {
    parts.push(cutoffDate === monthEnd(cutoffMonth)
      ? buildFullMonth(facts, cutoffMonth)
      : buildMonthPartial({ facts, month: cutoffMonth, cutoffDate, today }));
  }
  const cost = resolveYearCost({
    year, budgets: facts.budgets, actuals: facts.actuals, configs: facts.settings, asOf: cutoffDate, mode: 'cumulative'
  });
  const elapsedMonths = parts.length - 1 + Number(cutoffDate.slice(8)) / naturalDays(cutoffMonth);
  return combineYearParts({
    facts, year, parts, cost, mode: 'partial', basis: 'partial', isForecast: false,
    cutoffDate, monthsElapsed: elapsedMonths
  });
}

export function getAvailableYears(facts) {
  const years = new Set();
  for (const [month, summary] of Object.entries(facts?.monthly || {})) {
    const recorded = recordedFromSummary(summary);
    if (recorded.R > 0 || recorded.N > 0) years.add(month.slice(0, 4));
  }
  return [...years].sort();
}

export function buildDailyTrend({ facts, month, today, summary }) {
  const rows = facts?.daily?.[month] || [];
  const current = month === today.slice(0, 7);
  const endDay = current ? Number(today.slice(8)) : naturalDays(month);
  const through = current ? today : monthEnd(month);
  const byDay = new Map(rows.map((row) => [row.period, row]));
  const config = resolveSettings(facts.settings, month);
  const reference = summary?.referenceMargin || null;
  const rBps = config.missingRevenueRatioBps;
  const monthlyOnly = monthlyOnlyChannels(facts, month);
  const days = [];
  for (let day = 1; day <= endDay; day += 1) {
    const period = `${month}-${String(day).padStart(2, '0')}`;
    const row = byDay.get(period);
    const profit = profitRange(facts.profitDays, period, period);
    if (!row && !profit.hasData) {
      days.push({ period, label: `${day}日`, hasData: false, R: null, S: null, U: null, G: null, profit });
      continue;
    }
    const recorded = recordedFromSummary(row?.summary);
    const revenue = estimateRevenue(recorded.R, rBps).S;
    const missing = revenue == null ? null : revenue - recorded.R;
    const uncovered = Math.max(0, recorded.R - profit.coveredAmountCents);
    let goods = profit.profitCents;
    if (uncovered + (missing || 0) > 0) {
      goods = reference ? profit.profitCents + applyReferenceMargin(uncovered + missing, reference) : null;
    }
    days.push({
      period, label: `${day}日`, hasData: true, R: recorded.R, S: revenue,
      U: missing, G: goods, profit, hasRevenue: Boolean(row), hasProfit: goods != null
    });
  }
  return {
    month,
    labels: days.map((day) => day.label),
    days,
    incomplete: monthlyOnly.length > 0,
    monthlyOnlyChannels: monthlyOnly,
    revenuePoints: days.map((day) => ({
      period: day.period, value: day.hasData && day.R != null ? day.R / 100 : null,
      hasData: day.hasData && day.hasRevenue
    })),
    profitPoints: days.map((day) => ({
      period: day.period, value: day.hasData && day.G != null ? day.G / 100 : null,
      hasData: day.hasData && day.G != null
    }))
  };
}

export function costLabelRows(cost) {
  return COST_CATEGORIES.map((category) => {
    const row = cost.rows.find((item) => item.category === category.key);
    return { ...category, ...row };
  });
}


// 各年度共用一个截止范围，整月无需日明细，1 月没有可退回的完整月份。
export function comparisonWindow(facts, years, today) {
  const gaps = [];
  const suffix = today.slice(5, 7);
  for (const year of years) {
    const month = year + '-' + suffix;
    if (Number(today.slice(8)) >= naturalDays(month)) continue;
    for (const channel of monthlyOnlyChannels(facts, month)) gaps.push({ month, channel });
  }
  return { gaps, unavailable: gaps.length > 0 && suffix === '01', cutoff(year) {
    const month = year + '-' + suffix;
    if (!gaps.length) return dateInMonth(month, today.slice(8));
    return suffix === '01' ? null : monthEnd(year + '-' + String(Number(suffix) - 1).padStart(2, '0'));
  } };
}
