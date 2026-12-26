import {
  dashboardChange, shiftDashboardPeriod, sumDashboardRows
} from '../../../client/src/utils/dashboard.js';
import { profitAnnualComparison, totalProfit } from './receipt-profit.js';
import { dateWindow, monthPeriod, periodStatus } from './dashboard-month.js';

const yearColors = [
  '#0f766e', '#2563eb', '#b45309', '#7c3aed', '#be3455', '#036678', '#4d7c0f', '#92400e'
];
const DAY_REQUEST_LIMIT = 32;
const pad = (value) => String(value).padStart(2, '0');
const previousYear = (year) => String(Number(year) - 1);

export function yearColor(year) {
  const offset = Number(year) - 2020;
  return yearColors[offset] ?? `hsl(${(offset * 137.5) % 360}, 60%, 36%)`;
}

function yearSummary(year, months) {
  return {
    period: year,
    summary: sumDashboardRows(months),
    incompleteChannels: months[months.length - 1]?.incompleteChannels ?? []
  };
}

export async function loadAnnualDashboard(selection, trendRequest) {
  const years = [...new Set(selection.years)].sort();
  const comparedYears = [...new Set(years.flatMap((year) => [year, previousYear(year)]))];
  const currentYear = selection.today.slice(0, 4);
  const includesCurrentYear = years.includes(currentYear);
  const cutoff = includesCurrentYear ? selection.today.slice(5) : '12-31';
  const [month, day] = cutoff.split('-').map(Number);
  const yesterday = shiftDashboardPeriod(selection.today, -1, 'day');
  const annualCutoff = includesCurrentYear && yesterday.slice(0, 4) === currentYear ? yesterday.slice(5) : null;
  const annualPair = [currentYear, previousYear(currentYear)];
  const [annualMonth, annualDay] = annualCutoff ? annualCutoff.split('-').map(Number) : [];
  const annualWindows = annualCutoff ? annualPair.map((year) => dateWindow(year, annualMonth, annualDay)) : [];
  const windows = comparedYears.map((year) => dateWindow(year, month, day));
  const parts = [...new Set([...windows, ...annualWindows]
    .filter(({ needsDays }) => needsDays)
    .map(({ period }) => period))];
  const dayBatches = [];
  for (let offset = 0; offset < parts.length; offset += DAY_REQUEST_LIMIT) {
    const batch = parts.slice(offset, offset + DAY_REQUEST_LIMIT);
    const query = batch.length === 1
      ? { dimension: 'day', parentPeriod: batch[0] }
      : { dimension: 'day', parentPeriods: batch };
    dayBatches.push({ batch, query });
  }
  // 截止月可以根据选择日期确定，与月汇总一起获取，减少年度看板的网络往返。
  const [monthly, ...daily] = await Promise.all([
    trendRequest({ dimension: 'month' }), ...dayBatches.map(({ query }) => trendRequest(query))
  ]);
  if (monthly.error) return monthly;

  const monthlyByPeriod = new Map(monthly.data.map(({ period, summary }) => [period, summary]));
  const dailyByPeriod = new Map();
  for (const [index, { batch }] of dayBatches.entries()) {
    const result = daily[index];
    if (result.error && batch.some((period) => monthlyByPeriod.has(period))) return result;
    if (result.error) continue;
    for (const period of batch) {
      if (monthlyByPeriod.has(period)) {
        dailyByPeriod.set(period, result.data.filter((item) => item.period.slice(0, 7) === period));
      }
    }
  }

  function monthsFor({ year, month, period, end, needsDays }) {
    const cutoffDays = needsDays ? dailyByPeriod.get(period) : undefined;
    return Array.from({ length: month }, (_, index) => {
      const key = `${year}-${pad(index + 1)}`;
      return monthPeriod(key, monthlyByPeriod.get(key), key === period ? cutoffDays : undefined, end);
    });
  }

  const byYear = new Map(windows.map((window) => {
    const { year } = window;
    const months = monthsFor(window);
    const fullAnnual = yearSummary(year, cutoff === '12-31' ? months : monthsFor(dateWindow(year, 12, 31)));
    return [year, { months, fullAnnual }];
  }));
  // 上年可能同时出现在历史全年柱和本年同期基期，分别保存两套结果。
  const currentAnnualPair = annualPair.map((year, index) =>
    yearSummary(year, annualWindows.length ? monthsFor(annualWindows[index]) : []));

  return { data: { years, byYear, cutoff, today: selection.today, currentYear, annualCutoff, currentAnnualPair, previousEnd: annualWindows[1]?.end } };
}

function comparePeriod(current, previous, key, metric) {
  const status = periodStatus(current, key);
  const previousStatus = periodStatus(previous, key);
  const value = status === 'present' ? current.summary[key][metric] : null;
  const yoy = status === 'present' && previousStatus === 'present'
    ? dashboardChange(value, previous.summary[key][metric]).percent
    : null;
  return { period: current.period, status, previousStatus, hasData: status === 'present', value, yoy };
}

// 年柱和渠道以相同的日期为准。总额和单个渠道分别判断能否精确截取上年同期。
function annualComparison(data, year, key, metric) {
  const { currentYear, byYear, currentAnnualPair, annualCutoff, previousEnd } = data;
  const lastYear = previousYear(year);
  const fullPrevious = byYear.get(lastYear).fullAnnual;
  const isCurrent = year === currentYear;
  const current = isCurrent ? currentAnnualPair[0] : byYear.get(year).fullAnnual;
  const samePeriod = isCurrent ? currentAnnualPair[1] : fullPrevious;
  const useFullYear = Boolean(isCurrent && annualCutoff && periodStatus(samePeriod, key) !== 'present'
    && periodStatus(fullPrevious, key) === 'present');
  const baseline = useFullYear ? fullPrevious : samePeriod;
  const point = comparePeriod(current, baseline, key, metric);
  return {
    ...point,
    useFullYear,
    previousValue: point.previousStatus === 'present' ? baseline.summary[key][metric] : null,
    previousLabel: isCurrent && !useFullYear && previousEnd
      ? `${lastYear} 年 1/1 至 ${previousEnd.slice(5).replace('-', '/')}`
      : `${lastYear} 年全年`
  };
}

function profitPoint(period, total) {
  const hasData = total.hasData && Number.isFinite(total.profitCents);
  return { period, hasData, value: hasData ? total.profitCents / 100 : null, yoy: total.percent ?? null };
}

export function annualTrend(data, { metric, channel, yearView, profitDays = [] }) {
  const { years, byYear } = data;
  const key = channel === 'all' ? 'total' : channel;
  if (yearView === 'annual') {
    const points = years.map((year) => {
      const point = metric === 'profit'
        ? profitPoint(year, profitAnnualComparison(profitDays, year, data.today))
        : annualComparison(data, year, key, metric);
      return { ...point, color: yearColor(year) };
    });
    return {
      title: '各年汇总对比',
      labels: years,
      series: [{ key: 'annual', label: { profit: '毛利', amount: '收款金额', people: '收款笔数' }[metric], color: '#0f766e', points }],
      bars: true
    };
  }

  const series = years.map((year) => {
    const { months } = byYear.get(year);
    const previous = byYear.get(previousYear(year)).months;
    return {
      key: year,
      label: `${year} 年`,
      color: yearColor(year),
      points: months.map((row, index) => {
        if (metric !== 'profit') return comparePeriod(row, previous[index], key, metric);
        // 各年月按同一月日截取，历史年份单独对比时取完整月份。
        const end = index === months.length - 1 ? year + '-' + data.cutoff : row.period + '-31';
        return profitPoint(row.period, totalProfit(profitDays, row.period + '-01', end));
      })
    };
  });

  const count = series[0].points.length;
  const hasComparison = (index) => series.some(({ points }) => points[index].yoy !== null);
  const hasRecords = (index) => series.some(({ points }) => points[index].hasData);
  const indexes = Array.from({ length: count }, (_, index) => count - 1 - index);
  const preferredIndex = indexes.find(hasComparison) ?? indexes.find(hasRecords) ?? (count - 1);
  return {
    title: '各年月对比',
    labels: Array.from({ length: count }, (_, index) => `${index + 1}月`),
    series,
    preferredIndex,
    bars: false
  };
}

export function annualChannelAnalysis(data, year, channel, channels) {
  const key = channel === 'all' ? 'total' : channel;
  const { status, value: totalValue } = annualComparison(data, year, key, 'amount');
  const total = totalValue ?? 0;
  const rows = channels.filter((item) => channel === 'all' || item.value === channel).map((item) => {
    const point = annualComparison(data, year, item.value, 'amount');
    const value = point.value ?? 0;
    return {
      ...point,
      key: item.value,
      label: item.label,
      color: item.color,
      value,
      percent: total ? Number((value / total * 100).toFixed(1)) : null
    };
  });
  const range = year === data.currentYear
    ? (data.annualCutoff ? `${year} 年 1/1 至 ${data.annualCutoff.replace('-', '/')}` : '本年暂无已结束日期')
    : `${year} 年全年`;
  return { total, status, rows, range, hasFallback: rows.some((row) => row.hasData && row.useFullYear) };
}
