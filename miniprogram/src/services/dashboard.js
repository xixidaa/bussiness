import {
  buildDashboardScope, dashboardChange, dashboardPeriodSequence, dashboardPeriods, emptyDashboardSummary,
  shiftDashboardPeriod
} from '../../../client/src/utils/dashboard.js';
import { loadAnnualDashboard } from './annual-dashboard.js';
import { dateWindow, monthPeriod, periodStatus } from './dashboard-month.js';
import { channels } from './period.js';

export async function loadDashboard(selection, trendRequest) {
  if (selection.range === 'yearCompare') return loadAnnualDashboard(selection, trendRequest);

  const { dimension, periods, previousPeriods } = dashboardPeriods(selection);
  const parents = dimension === 'day' ? [...new Set([...periods, ...previousPeriods].map((period) => period.slice(0, 7)))] : [];
  const summaryQueries = parents.length ? parents.map((parentPeriod) => ({ dimension, parentPeriod })) : [{ dimension }];
  const detailQuery = selection.range === 'current' ? { dimension: 'day', parentPeriod: selection.period } : null;
  const requests = detailQuery ? [...summaryQueries, detailQuery] : summaryQueries;
  const results = await Promise.all(requests.map((query) => trendRequest(query)));
  const failure = results.find((result) => result.error);
  if (failure) return failure;

  const source = results.slice(0, summaryQueries.length).flatMap((result) => result.data);
  const monthToDate = detailQuery && selection.period === selection.today.slice(0, 7)
    ? await loadMonthToDate(selection.today, source, results[summaryQueries.length].data, trendRequest)
    : null;
  return {
    data: {
      selection,
      scope: buildDashboardScope(selection, source),
      detailRows: detailQuery ? results[summaryQueries.length].data : [],
      monthToDate
    }
  };
}

async function loadMonthToDate(today, monthlyRows, currentDays, trendRequest) {
  const period = today.slice(0, 7);
  const monthlyByPeriod = new Map(monthlyRows.map((row) => [row.period, row.summary]));
  const periods = [period, shiftDashboardPeriod(period, -1, 'month'), shiftDashboardPeriod(period, -12, 'month')];
  const cutoffDay = Number(today.slice(8));
  const [current, ...previous] = await Promise.all(periods.map(async (key) => {
    const [year, month] = key.split('-');
    const { end, needsDays } = dateWindow(year, Number(month), cutoffDay);
    const monthly = monthlyByPeriod.get(key);
    let days;
    if (needsDays && key === period) days = currentDays;
    else if (needsDays && monthly) {
      const result = await trendRequest({ dimension: 'day', parentPeriod: key });
      if (result.error) return { period: key, end, error: result.error };
      days = result.data;
    }
    return { ...monthPeriod(key, monthly, days, end), end };
  }));
  return { current, previous };
}

export function monthToDateComparison({ current, previous }, channel) {
  const key = channel === 'all' ? 'total' : channel;
  const status = periodStatus(current, key);
  return {
    status,
    rows: previous.map((baseline, index) => {
      const label = index === 0 ? '上月同期' : '去年同期';
      const previousStatus = baseline.error ? 'error' : periodStatus(baseline, key);
      const value = previousStatus === 'present' ? baseline.summary[key].amount : null;
      const percent = status === 'present' && value !== null
        ? dashboardChange(current.summary[key].amount, value).percent
        : null;
      return { label, end: baseline.end, previousStatus, value, percent };
    })
  };
}

export async function loadDailyOverview(today, trendRequest) {
  const dates = [today, shiftDashboardPeriod(today, -1, 'day')];
  const months = [...new Set(dates.map((date) => date.slice(0, 7)))];
  const results = await Promise.all(months.map((parentPeriod) => trendRequest({ dimension: 'day', parentPeriod })));
  return dates.map((date) => {
    const result = results[months.indexOf(date.slice(0, 7))];
    if (result.error) return { date, error: result.error };
    const row = result.data.find((item) => item.period === date);
    return { date, summary: row ? row.summary : null };
  });
}

// 速览只有汇总，按当日原始记录确定编辑目标，避免把合计当成单渠道金额。
export async function todayEntryTarget(period, channel, list, chooseChannel) {
  const result = await list({ granularity: 'day', period });
  if (result.error) return { error: result.error };
  const records = result.data;
  const base = `/pages/entry/edit?from=dashboard&granularity=day&period=${period}`;
  if (!channel && !records.length) return { url: base };
  if (!channel && records.length > 1) {
    const options = channels.filter(({ value }) => records.some((row) => row.channel === value));
    channel = await chooseChannel(options);
    if (!channel) return null;
  }
  const record = channel ? records.find((row) => row.channel === channel) : records[0];
  if (!record) return { error: '该渠道记录已变更，请刷新后重试' };
  return { url: `${base}&channel=${record.channel}&id=${encodeURIComponent(record.id)}` };
}

function monthDays(month, today) {
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = month === today.slice(0, 7)
    ? Number(today.slice(8))
    : new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return dashboardPeriodSequence(`${month}-${String(lastDay).padStart(2, '0')}`, lastDay, 'day');
}

function alignRows(periods, records) {
  const byPeriod = new Map(records.map((row) => [row.period, row.summary]));
  return periods.map((period) => ({
    period,
    hasData: byPeriod.has(period),
    summary: byPeriod.get(period) ?? emptyDashboardSummary()
  }));
}

export function dashboardTrend(analysis, { metric, channel, showChannels, channels }) {
  const { selection, scope, detailRows } = analysis;
  const summaryKey = channel === 'all' ? 'total' : channel;
  const points = (rows, key = summaryKey) => rows.map(({ period, hasData, summary }) => ({
    period,
    hasData: key === 'total' ? hasData : summary[key].amount > 0 || summary[key].people > 0,
    value: summary[key][metric]
  }));
  const isMonth = selection.range === 'current';
  const rows = isMonth ? alignRows(monthDays(selection.period, selection.today), detailRows) : scope.rows;
  const series = [{ key: summaryKey, label: channel === 'all' ? '合计' : channels.find((item) => item.value === channel).label, color: '#0f766e', points: points(rows) }];
  if (channel === 'all' && showChannels) {
    for (const item of channels) {
      const channelPoints = points(rows, item.value);
      if (channelPoints.some((point) => point.hasData)) {
        series.push({ key: item.value, label: item.label, color: item.color, points: channelPoints });
      }
    }
  }
  return {
    title: '收款趋势',
    labels: rows.map(({ period }) => isMonth || scope.dimension === 'day' ? period.slice(5) : period.slice(2)),
    series,
    bars: rows.length === 1
  };
}
