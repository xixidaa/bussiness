import { createTrendBatcher } from '../dashboard.js';
import { businessAnalysisApi, receiptApi, receiptItemsApi } from '../merchant.js';
import { shiftMonth } from './settings.js';
import { recordedFromSummary } from './summary.js';

function monthlyMap(rows = []) {
  return Object.fromEntries(rows.map((row) => [row.period, row.summary]));
}

function dailyMap(months, results) {
  return Object.fromEntries(months.map((month, index) => [month, results[index]?.data || []]));
}

function dailyMonthsFor(today, overviewMonth) {
  const currentMonth = today.slice(0, 7);
  const previousMonth = shiftMonth(currentMonth, -1);
  const previousYearMonth = `${Number(currentMonth.slice(0, 4)) - 1}-${currentMonth.slice(5)}`;
  return [...new Set([currentMonth, previousMonth, previousYearMonth, overviewMonth].filter(Boolean))];
}

async function readDailyMonths(months, batch) {
  const results = await Promise.all(months.map((month) => batch({ dimension: 'day', parentPeriod: month })));
  const failure = results.find((result) => result.error);
  if (failure) return { error: failure.error || '日明细加载失败' };
  return { data: dailyMap(months, results) };
}

function earliestYear(monthly, today) {
  let earliest = Number(today.slice(0, 4));
  for (const [month, summary] of Object.entries(monthly)) {
    const recorded = recordedFromSummary(summary);
    if (recorded.R > 0 || recorded.N > 0) earliest = Math.min(earliest, Number(month.slice(0, 4)));
  }
  return earliest;
}

export async function loadAnalysisBase({ today, overviewMonth }) {
  const [monthlyResult, costsResult, settingsResult] = await Promise.all([
    receiptApi.trends([{ dimension: 'month' }]),
    businessAnalysisApi.costs(),
    businessAnalysisApi.settings()
  ]);
  const failure = [monthlyResult, costsResult, settingsResult].find((result) => result.error);
  if (failure) return { error: failure.error || '经营分析数据加载失败' };
  const monthly = monthlyMap(monthlyResult.data?.[0] || []);
  const months = dailyMonthsFor(today, overviewMonth);
  // 同期对比只需各年截止月的日数据，其余月份复用月汇总。
  for (const month of Object.keys(monthly)) {
    if (month.slice(5) === today.slice(5, 7) && !months.includes(month)) months.push(month);
  }
  const batch = createTrendBatcher(receiptApi.trends);
  const firstYear = earliestYear(monthly, today);
  const [daily, profitResult] = await Promise.all([
    readDailyMonths(months, batch),
    receiptItemsApi.read({ from: `${firstYear}-01-01`, to: today, today })
  ]);
  if (daily.error) return { error: daily.error };
  if (profitResult.error) return { error: profitResult.error };
  return {
    data: {
      monthly,
      daily: daily.data,
      profitDays: Array.isArray(profitResult.data?.days) ? profitResult.data.days : [],
      budgets: costsResult.data?.budgets || [],
      actuals: costsResult.data?.actuals || [],
      settings: settingsResult.data?.configs || [],
      earliestYear: firstYear
    }
  };
}

export async function loadDailyMonth(month) {
  const result = await receiptApi.trends([{ dimension: 'day', parentPeriod: month }]);
  if (result.error) return { error: result.error };
  return { data: result.data?.[0] || [] };
}

export async function reloadAnalysisConfigs() {
  const [costs, settings] = await Promise.all([businessAnalysisApi.costs(), businessAnalysisApi.settings()]);
  const failure = [costs, settings].find((result) => result.error);
  if (failure) return { error: failure.error || '配置刷新失败' };
  return {
    data: {
      budgets: costs.data?.budgets || [],
      actuals: costs.data?.actuals || [],
      settings: settings.data?.configs || []
    }
  };
}
