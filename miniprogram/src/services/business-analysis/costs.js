import { roundDiv } from './money.js';
import { naturalDays, resolveSettings } from './settings.js';

export const COST_CATEGORIES = [
  { key: 'rent', label: '房租', cash: true, color: '#0f766e' },
  { key: 'utilities', label: '水电', cash: true, color: '#2563eb' },
  { key: 'labor', label: '人工', cash: true, color: '#b45309' },
  { key: 'loss', label: '损耗', cash: true, color: '#be3455' },
  { key: 'other', label: '其他费用', cash: true, color: '#7c3aed' },
  { key: 'ownerSalary', label: '老板人工', cash: false, color: '#036678' }
];
export const COST_KEYS = COST_CATEGORIES.map(({ key }) => key);
export const CASH_COST_KEYS = COST_CATEGORIES.filter(({ cash }) => cash).map(({ key }) => key);
export const COST_LABELS = Object.fromEntries(COST_CATEGORIES.map(({ key, label }) => [key, label]));

export function annualMonthShare(amountCents, monthNumber) {
  const base = Math.floor(amountCents / 12);
  const remainder = amountCents % 12;
  return base + (monthNumber <= remainder ? 1 : 0);
}

export function budgetForMonth(category, month, budgets = []) {
  const monthRow = budgets.find((row) => row.category === category && row.scope === 'month' && row.periodKey === month);
  if (monthRow) return { amountCents: monthRow.amountCents, source: 'month', scope: 'month', periodKey: month, row: monthRow };
  const year = month.slice(0, 4);
  const yearRow = budgets.find((row) => row.category === category && row.scope === 'year' && row.periodKey === year);
  if (yearRow) {
    return {
      amountCents: annualMonthShare(yearRow.amountCents, Number(month.slice(5))),
      source: 'year', scope: 'year', periodKey: year, row: yearRow
    };
  }
  const globalRow = budgets.find((row) => row.category === category && row.scope === 'global');
  if (globalRow) return { amountCents: globalRow.amountCents, source: 'global', scope: 'global', periodKey: '*', row: globalRow };
  return null;
}

function actualsInMonth(actuals, month) {
  return actuals.filter((row) => String(row.occurredOn).startsWith(month));
}

export function resolveMonthCost({
  month,
  budgets = [],
  actuals = [],
  configs = [],
  asOf = null,
  mode = 'full'
}) {
  const settings = resolveSettings(configs, month);
  const days = naturalDays(month);
  const start = `${month}-01`;
  const end = `${month}-${String(days).padStart(2, '0')}`;
  let elapsedDays = days;
  if (mode === 'cumulative') {
    const cutoff = asOf || end;
    if (cutoff < start) elapsedDays = 0;
    else if (cutoff >= end) elapsedDays = days;
    else elapsedDays = Number(cutoff.slice(8));
  }
  const monthActuals = actualsInMonth(actuals, month);
  const rows = COST_CATEGORIES.map((category) => {
    const actualRows = monthActuals.filter((row) => row.category === category.key);
    const includedActuals = mode === 'cumulative' && asOf
      ? actualRows.filter((row) => row.occurredOn <= asOf)
      : actualRows;
    let amountCents = 0;
    let source = 'missing';
    let complete = false;
    let fullAmountCents = 0;
    let actualCount = actualRows.length;
    if (actualRows.length) {
      amountCents = includedActuals.reduce((sum, row) => sum + Number(row.amountCents), 0);
      fullAmountCents = actualRows.reduce((sum, row) => sum + Number(row.amountCents), 0);
      source = 'actual';
      complete = true;
    } else {
      const budget = budgetForMonth(category.key, month, budgets);
      if (budget) {
        fullAmountCents = budget.amountCents;
        amountCents = mode === 'cumulative'
          ? roundDiv(budget.amountCents * elapsedDays, days)
          : budget.amountCents;
        source = budget.source;
        complete = true;
      }
    }
    const included = category.cash || settings.includeOwnerCost;
    return {
      category: category.key,
      label: category.label,
      cash: category.cash,
      color: category.color,
      amountCents,
      fullAmountCents,
      included,
      source,
      complete,
      actualCount
    };
  });
  const cashRows = rows.filter((row) => row.cash);
  const ownerRow = rows.find((row) => row.category === 'ownerSalary');
  const cashCostCents = cashRows.reduce((sum, row) => sum + row.amountCents, 0);
  const ownerCostCents = settings.includeOwnerCost ? ownerRow.amountCents : 0;
  const missingCategories = cashRows.filter((row) => !row.complete).map((row) => row.category);
  return {
    month,
    mode,
    elapsedDays,
    days,
    settings,
    rows,
    cashRows,
    ownerRow,
    cashCostCents,
    ownerCostCents,
    ownerOptionCents: ownerRow.amountCents,
    includeOwnerCost: settings.includeOwnerCost,
    totalCostCents: cashCostCents + ownerCostCents,
    costComplete: missingCategories.length === 0,
    missingCategories
  };
}

export function resolveYearCost({
  year,
  budgets = [],
  actuals = [],
  configs = [],
  asOf = null,
  mode = 'full'
}) {
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
  const cutoffMonth = asOf ? asOf.slice(0, 7) : `${year}-12`;
  const includedMonths = mode === 'cumulative' ? months.filter((month) => month <= cutoffMonth) : months;
  const monthResults = includedMonths.map((month) => resolveMonthCost({
    month, budgets, actuals, configs,
    asOf: mode === 'cumulative' ? asOf : null,
    mode: month === cutoffMonth && mode === 'cumulative' ? 'cumulative' : 'full'
  }));
  const totals = Object.fromEntries(COST_CATEGORIES.map(({ key }) => [key, 0]));
  let cashCostCents = 0;
  let ownerCostCents = 0;
  const missingCategories = new Set();
  for (const result of monthResults) {
    for (const row of result.rows) {
      if (row.included) totals[row.category] += row.amountCents;
    }
    cashCostCents += result.cashCostCents;
    ownerCostCents += result.ownerCostCents;
    for (const category of result.missingCategories) missingCategories.add(category);
  }
  const rows = COST_CATEGORIES.map((category) => ({
    category: category.key,
    label: category.label,
    cash: category.cash,
    color: category.color,
    amountCents: totals[category.key],
    included: category.cash || monthResults.some((result) => result.includeOwnerCost),
    source: monthResults.some((result) => result.rows.find((row) => row.category === category.key)?.source !== 'missing')
      ? 'mixed' : 'missing'
  }));
  return {
    year,
    mode,
    months: monthResults,
    rows,
    cashCostCents,
    ownerCostCents,
    totalCostCents: cashCostCents + ownerCostCents,
    costComplete: missingCategories.size === 0,
    missingCategories: [...missingCategories]
  };
}

export function aggregateCostRows(cost) {
  return cost.rows.filter((row) => row.included && row.amountCents > 0);
}
