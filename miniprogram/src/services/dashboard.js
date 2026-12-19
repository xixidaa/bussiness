import {
  buildDashboardScope, dashboardChange, dashboardPeriodSequence, dashboardPeriods, emptyDashboardSummary,
  shiftDashboardPeriod
} from '../../../client/src/utils/dashboard.js';
import { loadAnnualDashboard } from './annual-dashboard.js';
import { dateWindow, monthPeriod, periodStatus } from './dashboard-month.js';
import { channels } from './period.js';

// 合并同一轮请求，并在本次加载期间复用相同的趋势结果。
export function createTrendBatcher(fetchTrends) {
  const seen = new Map();
  let batch = [];
  let scheduled = false;

  function flush() {
    scheduled = false;
    const pending = batch;
    batch = [];
    if (!pending.length) return;
    fetchTrends(pending.map((item) => item.query)).then((response) => {
      for (const [index, item] of pending.entries()) {
        if (response.error) {
          seen.delete(item.key);
          item.resolve(response);
        } else if (!Array.isArray(response.data) || !Array.isArray(response.data[index])) {
          seen.delete(item.key);
          item.resolve({ error: '趋势结果缺失', status: 0 });
        } else {
          item.resolve({ data: response.data[index], status: response.status });
        }
      }
    }).catch((failure) => {
      console.error('批量趋势请求失败', failure);
      for (const item of pending) {
        seen.delete(item.key);
        item.resolve({ error: '趋势加载失败', status: 0 });
      }
    });
  }

  return (query) => {
    const key = JSON.stringify([query.dimension, query.parentPeriod || '', query.parentPeriods || []]);
    if (seen.has(key)) return seen.get(key);
    const promise = new Promise((resolve) => batch.push({ key, query, resolve }));
    seen.set(key, promise);
    if (!scheduled) {
      scheduled = true;
      Promise.resolve().then(flush);
    }
    return promise;
  };
}

export async function loadDashboard(selection, trendRequest) {
  if (selection.range === 'yearCompare') return loadAnnualDashboard(selection, trendRequest);

  const { dimension, periods, previousPeriods } = dashboardPeriods(selection);
  const parents = dimension === 'day' ? [...new Set([...periods, ...previousPeriods].map((period) => period.slice(0, 7)))] : [];
  const summaryQueries = parents.length ? parents.map((parentPeriod) => ({ dimension, parentPeriod })) : [{ dimension }];
  const detailQuery = selection.range === 'current' ? { dimension: 'day', parentPeriod: selection.period } : null;
  const showMonthToDate = detailQuery && selection.period === selection.today.slice(0, 7);
  const comparisonQueries = showMonthToDate
    ? [-1, -12].map((offset) => shiftDashboardPeriod(selection.period, offset, 'month'))
      .filter((period) => {
        const [year, month] = period.split('-');
        return dateWindow(year, Number(month), Number(selection.today.slice(8))).needsDays;
      }).map((parentPeriod) => ({ dimension: 'day', parentPeriod }))
    : [];
  // 首轮同时查询同期的日明细，避免等待月汇总后再发起第二轮网络请求。
  const requests = [...summaryQueries, ...(detailQuery ? [detailQuery] : []), ...comparisonQueries];
  const results = await Promise.all(requests.map((query) => trendRequest(query)));
  const requiredCount = summaryQueries.length + (detailQuery ? 1 : 0);
  const failure = results.slice(0, requiredCount).find((result) => result.error);
  if (failure) return failure;

  const source = results.slice(0, summaryQueries.length).flatMap((result) => result.data);
  const comparisonDays = new Map(comparisonQueries.map((query, index) => [query.parentPeriod, results[requiredCount + index]]));
  const monthToDate = showMonthToDate
    ? loadMonthToDate(selection.today, source, results[summaryQueries.length].data, comparisonDays)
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

function loadMonthToDate(today, monthlyRows, currentDays, comparisonDays) {
  const period = today.slice(0, 7);
  const monthlyByPeriod = new Map(monthlyRows.map((row) => [row.period, row.summary]));
  const periods = [period, shiftDashboardPeriod(period, -1, 'month'), shiftDashboardPeriod(period, -12, 'month')];
  const cutoffDay = Number(today.slice(8));
  const [current, ...previous] = periods.map((key) => {
    const [year, month] = key.split('-');
    const { end, needsDays } = dateWindow(year, Number(month), cutoffDay);
    const monthly = monthlyByPeriod.get(key);
    let days;
    if (needsDays && key === period) days = currentDays;
    else if (needsDays && monthly) {
      const result = comparisonDays.get(key);
      if (result.error) return { period: key, end, error: result.error };
      days = result.data;
    }
    return { ...monthPeriod(key, monthly, days, end), end };
  });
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

// 今日累计对比昨日全天，按分比较，避免浮点误差导致同额显示涨跌。
export function dailyAmountChange(rows) {
  const today = rows?.[0]?.summary?.total?.amount;
  const yesterday = rows?.[1]?.summary?.total?.amount;
  if (!Number.isFinite(today) || !Number.isFinite(yesterday)) return null;
  const { percent } = dashboardChange(Math.round(today * 100), Math.round(yesterday * 100));
  if (percent === null) return null;
  if (percent === 0) return { direction: 'flat', text: '持平', description: '持平' };
  const up = percent > 0;
  const value = Math.abs(percent).toFixed(1) + '%';
  return {
    direction: up ? 'up' : 'down',
    text: (up ? '↑ ' : '↓ ') + value,
    description: (up ? '增长' : '下降') + value
  };
}

// 今日/昨日总毛利：一次读取两天，接口已按“全店日毛利优先，否则逐笔合计”给出每天的有效值。
export async function loadDailyProfit(today, readItems) {
  const from = shiftDashboardPeriod(today, -1, 'day');
  const response = await readItems({ from, to: today, today });
  if (response.error) return { error: response.error };
  const days = Object.fromEntries((response.data?.days || []).map((row) => [row.period, row]));
  return { days };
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
  if (record.hasItems) return { ledgerReceipt: record };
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
    value: summary[key][metric],
    // 今日数据尚未结束，用空心点与虚线段标识，避免被误读为业绩暴跌。
    isToday: period === selection.today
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

// 当月收益预估：按已收金额 / 已过天数 × 当月天数。仅用于当月视图的提示。
export function estimateMonthTotal(month, today, amount) {
  const [year, monthNumber] = month.split('-').map(Number);
  const elapsed = Number(today.slice(8));
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  if (!elapsed || !daysInMonth || !Number.isFinite(amount)) return null;
  return {
    elapsed,
    daysInMonth,
    daily: amount / elapsed,
    estimated: amount / elapsed * daysInMonth
  };
}
