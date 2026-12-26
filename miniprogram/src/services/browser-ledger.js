import { watch } from 'vue';
import { quickRangeDates, parseLedgerFilters, ALL_CHANNEL_VALUES } from './ledger.js';

const key = 'receipt-ledger-view-v1';

// Remember only this tab's filters. No amount rows or credentials are stored here.
export function rememberLedgerView(session, today, fields) {
  if (!session) return;
  let prior;
  try { prior = JSON.parse(sessionStorage.getItem(key)); } catch { /* optional */ }
  if (prior?.session === session && prior.day === today && valid(prior.values)) {
    const values = prior.values;
    if (['today', 'yesterday', '7d'].includes(values.quickRange)) {
      Object.assign(values.applied, quickRangeDates(values.quickRange, today));
    }
    for (const [name, field] of Object.entries(fields)) field.value = values[name];
  }
  watch(Object.values(fields), () => {
    const values = Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.value]));
    try { sessionStorage.setItem(key, JSON.stringify({ session, day: today, values })); } catch { /* optional */ }
  }, { deep: true });
}

function valid(value) {
  if (!value || !['day', 'month'].includes(value.granularity) || !['list', 'calendar'].includes(value.viewMode)
    || !Array.isArray(value.selectedChannels) || !value.selectedChannels.length
    || !value.selectedChannels.every(channel => ALL_CHANNEL_VALUES.includes(channel))
    || !/^(20\d\d)(-0[1-9]|-1[012])?$/.test(value.parentPeriod)) return false;
  const filters = value.applied;
  if (!filters || !['start', 'end', 'min', 'max', 'remark'].every(k => typeof filters[k] === 'string')) return false;
  return !parseLedgerFilters(filters).error;
}
