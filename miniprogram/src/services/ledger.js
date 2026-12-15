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

export function filterLedgerRows(rows, { start, end, remark, min, max }) {
  const amountOf = (row) => row.effectiveAmount ?? row.amount;
  const peopleOf = (row) => row.effectivePeople ?? row.people;
  const records = rows.filter((row) =>
    (!start || row.period >= start) && (!end || row.period <= end) &&
    (!remark || row.remark.toLowerCase().includes(remark)) &&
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
