import { formatLocalPeriod, periodTimestamp } from './period.js';

export const ALL_CHANNEL_VALUES = ['wechat', 'alipay', 'cash', 'other'];

export function ledgerQuery({ granularity, parentPeriod, channel = 'all', start, end }) {
  const params = { granularity };
  const parentLength = granularity === 'day' ? 7 : 4;
  if (!start && !end) params.parentPeriod = parentPeriod;
  else if (start === end) params.period = start;
  else if (start && end && start.slice(0, parentLength) === end.slice(0, parentLength)) {
    params.parentPeriod = start.slice(0, parentLength);
  }
  if (channel !== 'all') params.channel = channel;
  return params;
}

export function parseLedgerFilters({ dateMode, start, end: rangeEnd, remark, min, max }) {
  const end = dateMode === 'single' ? start : rangeEnd;
  if (start && end && start > end) return { error: '开始日期不能晚于结束日期' };
  const minAmount = min.trim() === '' ? null : Number(min);
  const maxAmount = max.trim() === '' ? null : Number(max);
  const invalidAmount = (value) => value !== null && (!Number.isFinite(value) || value < 0);
  if (invalidAmount(minAmount) || invalidAmount(maxAmount)) return { error: '请输入有效的金额范围' };
  if (minAmount !== null && maxAmount !== null && minAmount > maxAmount) return { error: '最低金额不能高于最高金额' };
  return { start, end, remark: remark.trim().toLowerCase(), min: minAmount, max: maxAmount };
}

export function filterLedgerRows(rows, { start, end, remark, min, max, channels }) {
  const amountOf = (row) => row.effectiveAmount ?? row.amount;
  const peopleOf = (row) => row.effectivePeople ?? row.people;
  const records = rows.filter((row) =>
    (!channels || channels.includes(row.channel)) &&
    (!start || row.period >= start) && (!end || row.period <= end) &&
    (!remark || (row.remark || '').toLowerCase().includes(remark)) &&
    (min === null || amountOf(row) >= min) && (max === null || amountOf(row) <= max));
  // 存在日明细的月记录按日汇总值统计，与看板和年度对比口径一致。
  let cents = 0;
  let people = 0;
  for (const record of records) {
    cents += Math.round(amountOf(record) * 100);
    people += peopleOf(record);
  }
  return { records, amount: cents / 100, people };
}

export function quickRangeDates(preset, today) {
  const base = new Date(periodTimestamp(today));
  const shiftDays = (days) => formatLocalPeriod(new Date(base.getFullYear(), base.getMonth(), base.getDate() + days));
  if (preset === 'today') return { dateMode: 'single', start: today, end: today };
  if (preset === 'yesterday') {
    const day = shiftDays(-1);
    return { dateMode: 'single', start: day, end: day };
  }
  if (preset === '7d') return { dateMode: 'range', start: shiftDays(-6), end: today };
  return { dateMode: 'single', start: '', end: '' };
}

export function shiftMonth(period, delta) {
  const [year, month] = period.slice(0, 7).split('-').map(Number);
  return formatLocalPeriod(new Date(year, month - 1 + delta, 1), 'month');
}

export function requiredMonthScopes(start, end) {
  if (!start) return [];
  const from = start.slice(0, 7);
  const to = (end || start).slice(0, 7);
  const scopes = [];
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 240) {
    scopes.push(cursor);
    cursor = shiftMonth(cursor, 1);
    guard += 1;
  }
  return scopes;
}

export function sumLedgerRows(rows) {
  let cents = 0;
  let people = 0;
  for (const row of rows) {
    cents += Math.round((row.effectiveAmount ?? row.amount) * 100);
    people += row.effectivePeople ?? row.people;
  }
  return { amount: cents / 100, people };
}

export function sumLedgerProfit(rows) {
  let profitCents = 0;
  let profitCount = 0;
  for (const { itemProfitCents } of rows) {
    if (itemProfitCents == null || !Number.isFinite(Number(itemProfitCents))) continue;
    profitCents += Number(itemProfitCents);
    profitCount++;
  }
  return {
    profitCents: profitCount ? profitCents : null,
    profitCount,
    profitPartial: profitCount > 0 && profitCount < rows.length
  };
}

export function groupDayRecords(records) {
  const order = Object.fromEntries(ALL_CHANNEL_VALUES.map((value, index) => [value, index]));
  const buckets = new Map();
  for (const row of records) {
    const bucket = buckets.get(row.period) || [];
    bucket.push(row);
    buckets.set(row.period, bucket);
  }
  return [...buckets.entries()]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([period, items]) => {
      const rows = [...items].sort((left, right) => (order[left.channel] ?? 9) - (order[right.channel] ?? 9));
      const totals = sumLedgerRows(rows);
      const [, month, day] = period.split('-').map(Number);
      const weekday = `周${'日一二三四五六'[new Date(periodTimestamp(period)).getDay()]}`;
      return {
        period,
        label: `${month}月${day}日`,
        weekday,
        amount: totals.amount,
        people: totals.people,
        rows,
        channels: [...new Set(rows.map((row) => row.channel))],
        ...sumLedgerProfit(rows)
      };
    });
}

export function groupChannelTotals(records) {
  return ALL_CHANNEL_VALUES
    .map((channel) => {
      const items = records.filter((row) => row.channel === channel);
      return items.length ? { channel, ...sumLedgerRows(items) } : null;
    })
    .filter(Boolean);
}

export function buildMonthCalendar(parentPeriod, dayTotals = {}, today = '') {
  const [year, month] = parentPeriod.slice(0, 7).split('-').map(Number);
  const offset = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
  let maxAmount = 0;
  for (let day = 1; day <= daysInMonth; day += 1) {
    const period = `${parentPeriod.slice(0, 7)}-${String(day).padStart(2, '0')}`;
    if (today && period > today) continue;
    const amount = Number(dayTotals[period]) || 0;
    if (amount > maxAmount) maxAmount = amount;
  }
  const levelOf = (amount, future) => {
    if (future || amount <= 0 || maxAmount <= 0) return 0;
    const ratio = amount / maxAmount;
    if (ratio <= 0.2) return 1;
    if (ratio <= 0.4) return 2;
    if (ratio <= 0.6) return 3;
    if (ratio <= 0.8) return 4;
    return 5;
  };
  const cells = [];
  for (let index = 0; index < totalCells; index += 1) {
    const day = index - offset + 1;
    if (day < 1 || day > daysInMonth) {
      cells.push({ key: `empty-${index}`, period: '', day: 0, inMonth: false, future: false, level: 0 });
      continue;
    }
    const period = `${parentPeriod.slice(0, 7)}-${String(day).padStart(2, '0')}`;
    const future = Boolean(today && period > today);
    const amount = Number(dayTotals[period]) || 0;
    cells.push({ key: period, period, day, inMonth: true, future, amount, level: levelOf(amount, future) });
  }
  return { offset, cells, maxAmount };
}
