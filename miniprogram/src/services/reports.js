import {
  dashboardChange, dashboardPeriodSequence, shiftDashboardPeriod, sumDashboardRows
} from '../../../client/src/utils/dashboard.js';
import { channels, formatMoney } from './period.js';
import { totalProfit } from './receipt-profit.js';

export const reportTypes = [
  { value: 'week', payload: '周概览', precision: 'day' },
  { value: 'month', payload: '月概览', precision: 'month' },
  { value: 'year', payload: '年概览', precision: 'year' }
];

const moveDay = (date, offset) => shiftDashboardPeriod(date, offset, 'day');
const mondayOffset = (date) => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7;

// 周一至周日为一周，锚点可取周内任意一天。月和年的锚点来自对应精度的选择器。
export function reportWindow(type, anchor, offset = 0) {
  if (type === 'week') {
    const start = moveDay(anchor, 7 * offset - mondayOffset(anchor));
    const end = moveDay(start, 6);
    return { type, start, end, label: `${start} 至 ${end.slice(0, 4) === start.slice(0, 4) ? end.slice(5) : end}` };
  }
  const period = shiftDashboardPeriod(anchor.slice(0, type === 'year' ? 4 : 7), offset, type);
  if (type === 'year') return { type, start: period + '-01-01', end: period + '-12-31', label: period + ' 年' };
  const end = moveDay(shiftDashboardPeriod(period, 1, 'month') + '-01', -1);
  return { type, start: period + '-01', end, label: `${period.slice(0, 4)} 年 ${Number(period.slice(5))} 月` };
}

export function dueReports(today) {
  const types = [];
  if (mondayOffset(today) === 0) types.push('week');
  if (today.endsWith('-01')) types.push('month');
  if (today.endsWith('-01-01')) types.push('year');
  return types.map((type) => reportWindow(type, today, -1));
}

export function changeText(percent) {
  if (percent === null) return '—';
  if (percent === 0) return '持平';
  return `${percent > 0 ? '+' : '−'}${Math.abs(percent).toFixed(1)}%`;
}

export function shareText(percent) {
  if (percent == null) return '—';
  return percent > 0 && percent < 0.1 ? '<0.1%' : `${Number(percent.toFixed(1))}%`;
}

function summarize(window, rows) {
  const size = window.type === 'week' ? 10 : 7;
  const summary = sumDashboardRows(rows.filter(({ period }) =>
    period >= window.start.slice(0, size) && period <= window.end.slice(0, size)));
  const { amount, people } = summary.total;
  return { ...window, summary, amount, people, average: people ? amount / people : null, hasData: amount > 0 || people > 0 };
}

// 同渠道有日记录时，月趋势已优先使用日明细。只有月记录的渠道不能分摊到某一周。
function monthlyOnly(window, months, days) {
  const only = new Set();
  for (const { period, summary } of months) {
    if (period < window.start.slice(0, 7) || period > window.end.slice(0, 7)) continue;
    for (const { value } of channels) {
      if (summary[value].amount > 0 && !days.some((row) =>
        row.period.startsWith(period) && row.summary[value].amount > 0)) only.add(value);
    }
  }
  return channels.filter(({ value }) => only.has(value)).map(({ label }) => label).join('、');
}

function reportTrend(window, rows) {
  const yearly = window.type === 'year';
  const count = yearly ? 12 : window.type === 'week' ? 7 : Number(window.end.slice(8));
  const periods = dashboardPeriodSequence(yearly ? window.end.slice(0, 7) : window.end, count, yearly ? 'month' : 'day');
  const byPeriod = new Map(rows.map((row) => [row.period, row.summary.total]));
  const points = periods.map((period) => {
    const item = byPeriod.get(period);
    return { period, hasData: !!item, value: item?.amount ?? null, people: item?.people ?? null };
  });
  const peak = points.reduce((best, point, index) =>
    point.hasData && (best < 0 || point.value > points[best].value) ? index : best, -1);
  if (peak < 0) return null;
  points[peak].color = '#0f625a';
  return {
    peak,
    labels: periods.map((period) => yearly ? Number(period.slice(5)) + '月' : period.slice(5)),
    series: [{ key: 'amount', color: '#69af9e', points }],
    recorded: points.filter((point) => point.hasData).length
  };
}

export async function loadReport(window, trendRequest, { preview = false } = {}) {
  const { type, start, end } = window;
  const previousWindow = reportWindow(type, start, -1);
  const weekly = type === 'week';
  const dailyMonths = weekly ? [...new Set([previousWindow.start.slice(0, 7), end.slice(0, 7)])]
    : type === 'month' && !preview ? [start.slice(0, 7)] : [];
  const [monthly, ...daily] = await Promise.all([
    trendRequest({ dimension: 'month' }),
    ...dailyMonths.map((parentPeriod) => trendRequest({ dimension: 'day', parentPeriod }))
  ]);
  if (monthly.error) return monthly;
  const dayFailure = daily.find((result) => result.error);
  if (weekly && dayFailure) return dayFailure;
  const days = daily.flatMap((result) => result.data ?? []);
  const source = weekly ? days : monthly.data;
  const current = summarize(window, source);
  const previous = summarize(previousWindow, source);
  const unsplit = dailyMonths.length && !dayFailure ? monthlyOnly(window, monthly.data, days) : '';
  const previousUnsplit = weekly ? monthlyOnly(previousWindow, monthly.data, days) : '';
  const comparable = current.hasData && previous.hasData && !(weekly && (unsplit || previousUnsplit));
  const delta = (now, before) => comparable && now !== null && before !== null
    ? dashboardChange(now, before).percent : null;
  const change = {
    amount: delta(current.amount, previous.amount),
    people: delta(current.people, previous.people),
    average: delta(current.average, previous.average)
  };
  const result = { current, previous, change, unsplit, previousUnsplit };
  if (preview) return { data: result };

  // 导入的历史记录可能早于小程序的默认录入起点。
  const earliest = monthly.data.reduce((first, row) => row.period < first ? row.period : first, '2020-01') + '-01';
  const slices = channels.map(({ value: key, label, color }) => {
    const value = current.summary[key].amount;
    const before = previous.summary[key].amount;
    return {
      key, label, color, value, before, change: delta(value, before),
      share: current.amount ? value / current.amount * 100 : null
    };
  }).filter((row) => row.value > 0 || row.before > 0).sort((a, b) => b.value - a.value);
  const trend = reportTrend(window, type === 'year' ? monthly.data : days);
  const highlights = [];
  if (comparable) {
    const top = [...slices].sort((a, b) => Math.abs(b.value - b.before) - Math.abs(a.value - a.before))[0];
    if (top && top.value !== top.before) {
      highlights.push(`${top.label}变化最大，较上期${top.value > top.before ? '多收' : '少收'} ${formatMoney(Math.abs(top.value - top.before))}`);
    }
  }
  return { data: { ...result, earliest, slices, trend, highlights, dayError: dayFailure?.error } };
}

// 一次取回本期与上期的逐日毛利，避免按天或按卡片重复请求。
export async function loadReportProfit(window, readItems) {
  const previousWindow = reportWindow(window.type, window.start, -1);
  const result = await readItems({
    from: previousWindow.start,
    to: window.end,
    today: window.end
  });
  if (result.error) return result;
  const rows = Array.isArray(result.data?.days) ? result.data.days : [];
  return {
    data: {
      current: totalProfit(rows, window.start, window.end),
      previous: totalProfit(rows, previousWindow.start, previousWindow.end),
      rows
    }
  };
}
