import { dashboardPeriodSequence, dashboardPeriods, shiftDashboardPeriod } from '../../../client/src/utils/dashboard.js';
import { dateWindow } from './dashboard-month.js';

export function parseProfitCents(amount, loss) {
  const input = String(amount).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(input)) return null;
  const cents = Math.round(Number(input) * 100);
  if (cents > 99999999999) return null;
  return loss && cents ? -cents : cents;
}

export function profitRate(cents, amountCents) {
  return cents == null || !amountCents ? '—' : (cents / amountCents * 100).toFixed(2) + '%';
}

export function profitRateText(amount, profit) {
  const amountCents = parseProfitCents(amount, false);
  const text = String(profit ?? '').trim();
  if (!amountCents || !text) return '—';
  const loss = text.startsWith('-');
  const profitCents = parseProfitCents(loss ? text.slice(1) : text, loss);
  return profitCents === null ? '—' : profitRate(profitCents, amountCents);
}

export function profitPeriods(selection) {
  if (selection.range === 'current') {
    const [year, month] = selection.period.split('-').map(Number);
    const end = dateWindow(year, month, 31).end;
    return dashboardPeriodSequence(end, Number(end.slice(8)), 'day').filter((day) => day <= selection.today);
  }
  return dashboardPeriods(selection).periods;
}

export function totalProfit(rows, start, end) {
  return rows.reduce((total, row) => {
    if (row.period < start || row.period > end) return total;
    total.hasData = true;
    if (row.source === 'daily') total.fullDays += 1;
    total.covered += row.covered;
    total.profitCents += row.profitCents;
    total.coveredAmountCents += row.coveredAmountCents;
    return total;
  }, { hasData: false, fullDays: 0, covered: 0, profitCents: 0, coveredAmountCents: 0 });
}

export function profitAnnualComparison(rows, year, today) {
  const previousYear = String(Number(year) - 1);
  const current = year === today.slice(0, 4);
  const yesterday = shiftDashboardPeriod(today, -1, 'day');
  const end = current ? yesterday : year + '-12-31';
  const start = year + '-01-01';
  const previousEnd = current && end >= start
    ? dateWindow(previousYear, Number(end.slice(5, 7)), Number(end.slice(8))).end
    : previousYear + '-12-31';
  const total = totalProfit(rows, start, end);
  const previous = totalProfit(rows, previousYear + '-01-01', previousEnd);
  const percent = total.hasData && previous.hasData && previous.profitCents !== 0
    ? (total.profitCents - previous.profitCents) / Math.abs(previous.profitCents) * 100
    : null;
  return { ...total, year, end: end >= start ? end : null, percent };
}
