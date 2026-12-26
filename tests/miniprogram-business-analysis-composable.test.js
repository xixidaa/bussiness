import test from 'node:test';
import assert from 'node:assert/strict';
import { todayPeriod } from '../miniprogram/src/services/period.js';

function summary(amount, people) {
  return {
    wechat: { amount, people },
    alipay: { amount: 0, people: 0 },
    cash: { amount: 0, people: 0 },
    other: { amount: 0, people: 0 },
    total: { amount, people }
  };
}

function makeFacts() {
  const today = todayPeriod();
  const currentYear = Number(today.slice(0, 4));
  const currentMonthNumber = Number(today.slice(5, 7));
  const currentMonth = today.slice(0, 7);
  const previousYear = currentYear - 1;
  const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`;
  const dayKey = (month, day) => `${month}-${String(day).padStart(2, '0')}`;
  const monthlyRows = [];
  const dailyByMonth = {};
  const profitDays = [];
  for (let month = 1; month < currentMonthNumber; month += 1) {
    monthlyRows.push({ period: monthKey(currentYear, month), summary: summary(3000 + month * 10, 30) });
  }
  monthlyRows.push({ period: currentMonth, summary: summary(100, 1) });
  for (let month = 1; month <= 12; month += 1) {
    monthlyRows.push({ period: monthKey(previousYear, month), summary: summary(2800, 28) });
  }
  const currentDays = Number(today.slice(8));
  dailyByMonth[currentMonth] = Array.from({ length: currentDays }, (_, index) => ({
    period: dayKey(currentMonth, index + 1), summary: summary(100 / currentDays, 1)
  }));
  const previousMonthNumber = currentMonthNumber === 1 ? 12 : currentMonthNumber - 1;
  const previousMonthYear = currentMonthNumber === 1 ? currentYear - 1 : currentYear;
  const previousMonth = monthKey(previousMonthYear, previousMonthNumber);
  const previousDays = Math.min(currentDays, new Date(Date.UTC(previousMonthYear, previousMonthNumber, 0)).getUTCDate());
  dailyByMonth[previousMonth] = Array.from({ length: previousDays }, (_, index) => ({
    period: dayKey(previousMonth, index + 1), summary: summary(90 / previousDays, 1)
  }));
  const previousYearMonth = monthKey(previousYear, currentMonthNumber);
  const previousYearDays = Math.min(currentDays, new Date(Date.UTC(previousYear, currentMonthNumber, 0)).getUTCDate());
  dailyByMonth[previousYearMonth] = Array.from({ length: previousYearDays }, (_, index) => ({
    period: dayKey(previousYearMonth, index + 1), summary: summary(80 / previousYearDays, 1)
  }));
  for (const [month, rows] of Object.entries(dailyByMonth)) {
    for (const row of rows) {
      const amount = Math.round(row.summary.total.amount * 100);
      profitDays.push({
        period: row.period, source: 'items', profitCents: Math.round(amount * 0.15),
        covered: 1, coveredAmountCents: amount
      });
    }
    if (month === currentMonth) {
      const total = rows.reduce((sum, row) => sum + row.summary.total.amount, 0);
      monthlyRows.find((row) => row.period === month).summary = summary(total, rows.length);
    }
  }
  const budgets = ['rent', 'utilities', 'labor', 'loss', 'other'].map((category) => ({
    category, scope: 'global', periodKey: '*', amountCents: 100000, note: '', version: 1
  }));
  budgets.push({ category: 'ownerSalary', scope: 'global', periodKey: '*', amountCents: 10000, note: '', version: 1 });
  const settings = [{
    scope: 'global', periodKey: '*', missingRevenueRatioBps: 0, fallbackMarginBps: 1500,
    businessDays: null, includeOwnerCost: false, version: 1
  }];
  return { monthlyRows, dailyByMonth, profitDays, budgets, actuals: [], settings };
}

test('经营分析组合式状态能通过真实服务层取数并生成四个分区的视图', async () => {
  const data = makeFacts();
  const storage = new Map([['merchant-receipt-session', 'test-token']]);
  globalThis.__RECEIPT_API_ORIGIN__ = 'https://analysis.test';
  globalThis.uni = {
    getStorageSync: (key) => storage.get(key) ?? '',
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key),
    onNetworkStatusChange: () => {},
    getNetworkType: ({ success }) => success?.({ networkType: 'wifi' }),
    reLaunch: () => {},
    request(options) {
      const path = new URL(options.url).pathname.replace(/^\/api/, '');
      let payload;
      if (path === '/receipts/trends') {
        payload = options.data.queries.map((query) => query.dimension === 'month'
          ? data.monthlyRows
          : (data.dailyByMonth[query.parentPeriod] || []));
      } else if (path === '/receipt-items') {
        payload = { days: data.profitDays, todayPeople: 1, monthPeople: 1 };
      } else if (path === '/analysis/costs') {
        if (options.method === 'GET') {
          payload = { budgets: data.budgets, actuals: data.actuals };
        } else {
          const body = options.data;
          if (body.action === 'saveBudget') {
            data.budgets = data.budgets.map((row) => row.category === body.category
              && row.scope === body.scope && row.periodKey === body.periodKey
              ? { ...row, amountCents: body.amountCents, note: body.note, version: row.version + 1 }
              : row);
            payload = { ...body, version: 2 };
          } else {
            options.success?.({ statusCode: 400, data: { code: 400, message: 'unexpected cost action' } });
            return;
          }
        }
      } else if (path === '/analysis/settings') {
        if (options.method === 'GET') {
          payload = { configs: data.settings };
        } else {
          const body = options.data;
          const existing = data.settings.find((row) => row.scope === body.scope && row.periodKey === body.periodKey);
          const row = {
            scope: body.scope, periodKey: body.periodKey,
            missingRevenueRatioBps: body.missingRevenueRatioBps,
            missingRevenueStopMonth: body.missingRevenueStopMonth,
            fallbackMarginBps: body.fallbackMarginBps,
            businessDays: body.businessDays,
            includeOwnerCost: body.includeOwnerCost,
            version: (existing?.version || 0) + 1
          };
          data.settings = data.settings.filter((item) => !(item.scope === row.scope && item.periodKey === row.periodKey));
          data.settings.push(row);
          payload = row;
        }
      } else {
        options.success?.({ statusCode: 404, data: { code: 404, message: 'not found' } });
        return;
      }
      options.success?.({ statusCode: 200, data: { code: 0, message: 'success', data: payload } });
    }
  };
  const { sessionUser } = await import('../miniprogram/src/services/merchant.js');
  sessionUser.value = { id: 'admin', name: '管理员', role: 'admin', storeName: '测试店' };
  const { useBusinessAnalysis } = await import('../miniprogram/src/services/business-analysis/use-business-analysis.js');
  const analysis = useBusinessAnalysis();
  await analysis.load();
  assert.equal(analysis.error.value, '');
  assert.equal(analysis.loading.value, false);
  assert.ok(analysis.facts.value);
  assert.ok(analysis.overview.value);
  assert.ok(analysis.overview.value.summary.S > 0);
  assert.ok(analysis.overview.value.trend.labels.length > 0);
  assert.equal(analysis.overview.value.comparison.label, '较上月同期');
  assert.equal(analysis.selectedYears.value.length, 2);
  assert.equal(analysis.returnsRows.value.length, 2);
  assert.equal(analysis.returnsChart.value.labels.length, 2);
  assert.equal(analysis.decomposition.value.available, true);
  assert.equal(analysis.decomposition.value.sum, analysis.decomposition.value.delta);
  assert.ok(analysis.costsView.value);
  assert.equal(analysis.costsView.value.costComplete, true);
  assert.ok(analysis.simulationView.value);
  assert.ok(analysis.simulationView.value.scenarios.length >= 4);
  assert.equal(analysis.simulationView.value.targetResult.available, true);
  assert.equal(analysis.simulationView.value.breakEvenResult.available, true);
  assert.equal(analysis.costsView.value.includeOwnerCost, false);
  const beforeOwner = analysis.costsView.value.totalCostCents;
  const ownerResult = await analysis.setOwnerCost(todayPeriod().slice(0, 7), true);
  assert.equal(ownerResult.error, undefined);
  assert.equal(analysis.costsView.value.includeOwnerCost, true);
  assert.equal(analysis.costsView.value.totalCostCents, beforeOwner + 10000);
  const beforeRent = analysis.costsView.value.totalCostCents;
  const rentResult = await analysis.saveCost({
    action: 'saveBudget', category: 'rent', scope: 'global', periodKey: '*',
    amountCents: 200000, note: '调高房租', expectedVersion: 1
  });
  assert.equal(rentResult.error, undefined);
  assert.equal(analysis.costsView.value.totalCostCents, beforeRent + 100000);

  const year = todayPeriod().slice(0, 4);
  const saveRule = (missingRevenueStopMonth, expectedVersion) => analysis.saveSettings({
    action: 'saveWithRevenueStop', scope: 'global', periodKey: '*', expectedVersion,
    missingRevenueRatioBps: 500, missingRevenueStopMonth, fallbackMarginBps: 1500, businessDays: null, includeOwnerCost: false
  });
  await saveRule(null, 1);
  assert.ok(analysis.overview.value.summary.U > 0);
  assert.ok(analysis.returnsChart.value.estimatedRevenue.every(amount => amount > 0));
  assert.ok(analysis.costsView.value.summary.U > 0);
  assert.ok(analysis.simulationView.value.marginBase.U > 0);
  await saveRule(year + '-01', 2);
  assert.equal(analysis.overview.value.summary.U, 0);
  assert.equal(analysis.costsView.value.summary.U, 0);
  assert.equal(analysis.simulationView.value.marginBase.U, 0);
  const [before, after] = analysis.returnsRows.value.map(row => row.summary);
  assert.ok(before.U > 0);
  assert.equal(after.U, 0);
  assert.deepEqual(analysis.returnsChart.value.estimatedRevenue, [before.U / 100, 0]);
  assert.equal(analysis.decomposition.value.estimateEffect, -before.U);
  assert.equal(analysis.decomposition.value.revenueDelta, after.S - before.S);
});
