const MAX_CENTS = 99999999999;

export function toCentsFromYuan(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) : 0;
}

export function parseMoneyInput(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= MAX_CENTS ? cents : null;
}

export function parsePercentInput(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text)) return null;
  const bps = Math.round(Number(text) * 100);
  return Number.isSafeInteger(bps) && bps >= 0 && bps <= 10000 ? bps : null;
}

// 四舍五入，半值远离零；调用方保证分母为正。
export function roundDiv(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
  const sign = Math.sign(numerator) * Math.sign(denominator) || 1;
  const top = Math.abs(Math.trunc(numerator));
  const bottom = Math.abs(Math.trunc(denominator));
  return sign * Math.floor((top + bottom / 2) / bottom);
}

export function applyBps(cents, bps) {
  if (cents == null || bps == null) return null;
  return roundDiv(cents * bps, 10000);
}

export function formatMoneyCents(cents) {
  if (cents == null || !Number.isFinite(Number(cents))) return '—';
  const rounded = Math.round(Number(cents));
  const sign = rounded < 0 ? '−' : '';
  const [integer, decimal] = (Math.abs(rounded) / 100).toFixed(2).split('.');
  return `${sign}¥${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimal}`;
}

export function formatSignedMoneyCents(cents) {
  if (cents == null || !Number.isFinite(Number(cents))) return '—';
  const rounded = Math.round(Number(cents));
  if (rounded === 0) return '¥0.00';
  return `${rounded > 0 ? '+' : '−'}${formatMoneyCents(Math.abs(rounded))}`;
}

export function formatPercentBps(bps, digits = 2) {
  if (bps == null || !Number.isFinite(Number(bps))) return '—';
  return `${(Number(bps) / 100).toFixed(digits)}%`;
}

export function formatPercentValue(value, digits = 2) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return `${(Number(value) * 100).toFixed(digits)}%`;
}

export function formatCompactMoney(cents) {
  if (cents == null || !Number.isFinite(Number(cents))) return '—';
  const yuan = Number(cents) / 100;
  const sign = yuan < 0 ? '−' : '';
  const abs = Math.abs(yuan);
  if (abs >= 100000000) return `${sign}${Number((abs / 100000000).toPrecision(2))}亿`;
  if (abs >= 10000) return `${sign}${Number((abs / 10000).toPrecision(2))}万`;
  return `${sign}${Number(abs.toFixed(2))}`;
}

export function formatSignedPercent(value, digits = 1) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  if (Number(value) === 0) return '持平';
  return `${value > 0 ? '+' : '−'}${Math.abs(Number(value)).toFixed(digits)}%`;
}

export function formatPercentPointChange(value, digits = 1) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  if (Number(value) === 0) return '持平';
  return `${value > 0 ? '+' : '−'}${Math.abs(Number(value)).toFixed(digits)} 个百分点`;
}

export function safeRatio(numerator, denominator) {
  if (numerator == null || denominator == null || !Number.isFinite(Number(numerator))
    || !Number.isFinite(Number(denominator)) || Number(denominator) === 0) return null;
  return Number(numerator) / Number(denominator);
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export { MAX_CENTS };
