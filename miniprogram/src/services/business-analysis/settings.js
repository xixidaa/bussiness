const pad = (value) => String(value).padStart(2, '0');

export function naturalDays(month) {
  const [year, monthNumber] = String(month).split('-').map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
}

export function shiftMonth(month, offset) {
  const [year, monthNumber] = String(month).split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

export function shiftYear(year, offset) {
  return String(Number(year) + offset);
}

export function monthEnd(month) {
  return `${month}-${pad(naturalDays(month))}`;
}

export function monthStart(month) {
  return `${month}-01`;
}

export function dateInMonth(month, day) {
  return `${month}-${pad(Math.min(naturalDays(month), Math.max(1, Number(day) || 1)))}`;
}

export function resolveSettings(configs = [], month) {
  const global = configs.find((row) => row.scope === 'global') || {};
  const monthRow = configs.find((row) => row.scope === 'month' && row.periodKey === month);
  const pick = (field, fallback = null) => {
    if (monthRow && monthRow[field] !== null && monthRow[field] !== undefined) return monthRow[field];
    if (global[field] !== null && global[field] !== undefined) return global[field];
    return fallback;
  };
  const ratioConfigured = Boolean(
    (monthRow && monthRow.missingRevenueRatioBps !== null && monthRow.missingRevenueRatioBps !== undefined)
    || (global.missingRevenueRatioBps !== null && global.missingRevenueRatioBps !== undefined)
  );
  return {
    missingRevenueRatioBps: pick('missingRevenueRatioBps', 0),
    ratioConfigured,
    fallbackMarginBps: pick('fallbackMarginBps', null),
    businessDays: pick('businessDays', null),
    includeOwnerCost: Boolean(pick('includeOwnerCost', false)),
    plannedDays: pick('businessDays', null) ?? naturalDays(month),
    monthConfig: monthRow || null,
    globalConfig: configs.find((row) => row.scope === 'global') || null
  };
}

export function resolveMonthRow(configs = [], month) {
  return configs.find((row) => row.scope === 'month' && row.periodKey === month) || null;
}

export function resolveGlobalRow(configs = []) {
  return configs.find((row) => row.scope === 'global') || null;
}
