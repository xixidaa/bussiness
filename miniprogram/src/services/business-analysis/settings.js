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

// 新账号或旧接口尚未返回此字段时的默认值。显式 null 表示不限制月份。
export const DEFAULT_REVENUE_STOP_MONTH = '2027-01';

export function resolveSettings(configs = [], month) {
  const global = configs.find((row) => row.scope === 'global') || {};
  const monthRow = configs.find((row) => row.scope === 'month' && row.periodKey === month);
  const pick = (field, fallback = null) => {
    if (monthRow && monthRow[field] !== null && monthRow[field] !== undefined) return monthRow[field];
    if (global[field] !== null && global[field] !== undefined) return global[field];
    return fallback;
  };
  const { missingRevenueStopMonth = DEFAULT_REVENUE_STOP_MONTH } = global;
  // 按收款所属月份判断，停止后保留原配置但不再套用任何比例。
  const revenueEstimationStopped = Boolean(missingRevenueStopMonth && month >= missingRevenueStopMonth);
  const ratio = pick('missingRevenueRatioBps');
  return {
    missingRevenueStopMonth,
    revenueEstimationStopped,
    missingRevenueRatioBps: revenueEstimationStopped ? 0 : (ratio ?? 0),
    ratioConfigured: ratio != null,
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
