export const channels = [
  { value: 'wechat', label: '微信', color: '#21864c' },
  { value: 'alipay', label: '支付宝', color: '#2563eb' },
  { value: 'cash', label: '现金', color: '#b85a10' },
  { value: 'other', label: '其他', color: '#7c3aed' }
];

export const channelLabel = Object.fromEntries(channels.map(({ value, label }) => [value, label]));

export function periodTimestamp(period) {
  const [year, month = 1, day = 1] = period.split('-').map(Number);
  return new Date(year, month - 1, day).getTime();
}

export function formatLocalPeriod(date, precision = 'day') {
  const year = String(date.getFullYear());
  if (precision === 'year') return year;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  if (precision === 'month') return `${year}-${month}`;
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayPeriod() {
  return formatLocalPeriod(new Date());
}

let ledgerFilter;

export function selectReceiptInLedger({ granularity, period, channel }, { saved = false, openItems = false, receiptId } = {}) {
  ledgerFilter = { granularity, parentPeriod: period.slice(0, granularity === 'day' ? 7 : 4), channel, saved, ...(openItems ? { period, receiptId } : {}) };
}

export function openDayListInLedger(period) {
  ledgerFilter = { granularity: 'day', parentPeriod: period.slice(0, 7), expandDate: period };
}

export function takeLedgerFilter() {
  const filter = ledgerFilter;
  ledgerFilter = null;
  return filter;
}

export function money(amount) {
  return Number(amount).toFixed(2);
}

export function formatMoney(value) {
  return `¥${money(value).replace(/\B(?=(\d{3})+\.)/g, ',')}`;
}
