import {
  DASHBOARD_CHANNELS, emptyDashboardSummary, sumDashboardRows
} from '../../../client/src/utils/dashboard.js';

const pad = (value) => String(value).padStart(2, '0');
const hasTotals = ({ amount, people }) => amount > 0 || people > 0;

export function dateWindow(year, month, day) {
  const lastDay = new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
  const period = `${year}-${pad(month)}`;
  return { year, month, period, end: `${period}-${pad(Math.min(lastDay, day))}`, needsDays: day < lastDay };
}

export function monthPeriod(period, monthlySummary, cutoffDays, end) {
  const canonicalSummary = monthlySummary ?? emptyDashboardSummary();
  if (!cutoffDays) return { period, summary: canonicalSummary, incompleteChannels: [] };
  // 同渠道有日明细时，月趋势已经采用日明细汇总。仅有月记录时无法按日截取。
  const incompleteChannels = DASHBOARD_CHANNELS.filter((channel) =>
    hasTotals(canonicalSummary[channel]) && !cutoffDays.some((row) => hasTotals(row.summary[channel])));
  const summary = sumDashboardRows(cutoffDays.filter((row) => row.period <= end));
  return { period, summary, incompleteChannels };
}

export function periodStatus(period, key) {
  if (key === 'total' ? period.incompleteChannels.length : period.incompleteChannels.includes(key)) return 'incomplete';
  return hasTotals(period.summary[key]) ? 'present' : 'missing';
}
