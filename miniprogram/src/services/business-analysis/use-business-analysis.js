import { computed, reactive, ref, shallowRef, watch } from 'vue';
import {
  businessAnalysisApi, getSessionToken, requireUser, sessionUser, storage
} from '../merchant.js';
import { pendingWrites, isUncertain } from '../../../../shared/pending-write.js';
import { todayPeriod } from '../period.js';
import { buildInsights, compareProfit, compareValue, decomposeRevenue, comparisonLabel } from './comparison.js';
import { resolveMonthCost, resolveYearCost } from './costs.js';
import { loadAnalysisBase, loadDailyMonth, reloadAnalysisConfigs } from './load.js';
import { roundDiv } from './money.js';
import { naturalDays, shiftMonth, shiftYear } from './settings.js';
import {
  buildDailyTrend, buildMonthAnalysis, buildMonthPartial, buildYearAnalysis, buildYearPartial,
  getAvailableYears, comparisonWindow
} from './summary.js';
import { breakEven, simulateMargin, targetProfit, MARGIN_PRESETS } from './simulation.js';

const pad = (value) => String(value).padStart(2, '0');
const currentYearOf = (today) => Number(today.slice(0, 4));
const monthOf = (today) => today.slice(0, 7);

function sameDayInMonth(day, month) {
  return `${month}-${pad(Math.min(Number(day), naturalDays(month)))}`;
}

function averageTicket(summary) {
  return summary && summary.N > 0 ? roundDiv(summary.R, summary.N) : null;
}

function createRequestId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 8)}`;
}

function readErrorMessage(result, fallback) {
  return result?.error || fallback;
}

export function useBusinessAnalysis() {
  const today = ref(todayPeriod());
  const facts = shallowRef(null);
  const loading = ref(false);
  const error = ref('');
  const monthLoading = ref(false);
  const monthError = ref('');
  const configError = ref('');
  const sequence = { value: 0 };
  let monthSequence = 0;

  const filters = reactive({
    overview: { month: today.value.slice(0, 7), mode: 'cumulative' },
    returns: { years: [], currentMode: 'cumulative', pair: null },
    costs: { periodType: 'month', month: today.value.slice(0, 7), year: today.value.slice(0, 4) },
    simulation: {
      periodType: 'month', month: today.value.slice(0, 7), year: today.value.slice(0, 4),
      marginBps: null, targetProfitCents: 0, ticketMode: 'recorded', manualTicketCents: null
    }
  });

  function setDefaultReturnYears() {
    if (!facts.value) return;
    const years = getAvailableYears(facts.value);
    const kept = filters.returns.years.filter((year) => years.includes(year));
    if (kept.length) {
      filters.returns.years = kept.sort();
    } else {
      filters.returns.years = years.slice(-4);
    }
    if (filters.returns.pair && !filters.returns.pair.every((year) => filters.returns.years.includes(year))) {
      filters.returns.pair = null;
    }
  }

  async function load() {
    const version = ++sequence.value;
    monthSequence += 1;
    monthLoading.value = false;
    const newToday = todayPeriod();
    const oldMonth = today.value.slice(0, 7);
    today.value = newToday;
    if (filters.overview.month === oldMonth) filters.overview.month = newToday.slice(0, 7);
    loading.value = true;
    error.value = '';
    monthError.value = '';
    configError.value = '';
    try {
      const session = await requireUser();
      if (version !== sequence.value) return;
      if (!session.data) {
        if (session.status !== 401) error.value = session.error || '登录状态校验失败';
        return;
      }
      const token = getSessionToken();
      const result = await loadAnalysisBase({ today: newToday, overviewMonth: filters.overview.month });
      if (version !== sequence.value || sessionUser.value?.id !== session.data.id || token !== getSessionToken()) return;
      if (result.error) {
        error.value = readErrorMessage(result, '经营分析数据加载失败，请重试');
        return;
      }
      facts.value = result.data;
      setDefaultReturnYears();
      if (!facts.value.daily[filters.overview.month]) await ensureOverviewMonth(filters.overview.month);
    } catch (failure) {
      console.error('加载经营分析失败', failure);
      if (version === sequence.value) error.value = '经营分析数据加载失败，请重试';
    } finally {
      if (version === sequence.value) loading.value = false;
    }
  }

  async function ensureOverviewMonth(month) {
    if (!facts.value || facts.value.daily[month]) {
      monthError.value = '';
      monthLoading.value = false;
      return;
    }
    const version = ++monthSequence;
    monthLoading.value = true;
    monthError.value = '';
    try {
      const result = await loadDailyMonth(month);
      if (version !== monthSequence) return;
      if (result.error) {
        monthError.value = result.error || '该月日明细加载失败，请重试';
        return;
      }
      facts.value = { ...facts.value, daily: { ...facts.value.daily, [month]: result.data } };
    } catch (failure) {
      console.error('加载月份日明细失败', failure);
      if (version === monthSequence) monthError.value = '该月日明细加载失败，请重试';
    } finally {
      if (version === monthSequence) monthLoading.value = false;
    }
  }

  watch(() => filters.overview.month, (month) => {
    ensureOverviewMonth(month);
  });

  async function reloadConfigs() {
    const result = await reloadAnalysisConfigs();
    if (result.error) {
      configError.value = result.error;
      return result;
    }
    if (facts.value) {
      facts.value = { ...facts.value, ...result.data };
    }
    configError.value = '';
    return result;
  }

  async function saveConfig(kind, payload, save) {
    const id = sessionUser.value?.id;
    if (!id) return { error: '请重新登录' };
    const writes = pendingWrites(storage, kind);
    const snapshot = JSON.stringify(payload);
    let old;
    try { old = writes.get(id); } catch (error) { return { error: error.message }; }
    if (old && old.snapshot !== snapshot) {
      const checked = await new Promise(resolve => uni.showModal({
        title: '上次保存结果待确认', content: '请先核对费用或配置，确认后再继续本次操作。',
        confirmText: '已核对', success: result => resolve(result.confirm), fail: () => resolve(false)
      }));
      if (!checked || sessionUser.value?.id !== id) return { error: '请核对上次保存结果' };
      writes.remove(id, old.payload.requestId);
    }
    const pending = old?.snapshot === snapshot ? old : { snapshot, payload: { ...payload, requestId: createRequestId(kind) } };
    try { writes.set(id, pending); } catch (error) { return { error: error.message }; }
    const result = await save(pending.payload);
    if (result.error && isUncertain(result.status)) return { ...result, error: '保存结果待确认，请核对后重试原内容' };
    writes.remove(id, pending.payload.requestId);
    if (!result.error && sessionUser.value?.id === id) await reloadConfigs();
    return result;
  }

  const saveCost = payload => saveConfig('cost', payload, businessAnalysisApi.saveCost);
  const saveSettings = payload => saveConfig('settings', payload, businessAnalysisApi.saveSettings);

  async function setOwnerCost(month, includeOwnerCost) {
    if (!facts.value) return { error: '数据尚未加载' };
    const existing = facts.value.settings.find((row) => row.scope === 'month' && row.periodKey === month);
    return saveSettings({
      action: 'save',
      scope: 'month',
      periodKey: month,
      missingRevenueRatioBps: existing ? existing.missingRevenueRatioBps : null,
      fallbackMarginBps: existing ? existing.fallbackMarginBps : null,
      businessDays: existing ? existing.businessDays : null,
      includeOwnerCost,
      expectedVersion: existing?.version || 0
    });
  }

  const availableYears = computed(() => getAvailableYears(facts.value));
  const currentYear = computed(() => currentYearOf(today.value));
  const currentMonth = computed(() => monthOf(today.value));

  function toggleYear(year) {
    const selected = filters.returns.years;
    if (selected.includes(year)) {
      if (selected.length === 1) return;
      filters.returns.years = selected.filter((item) => item !== year).sort();
    } else {
      filters.returns.years = [...selected, year].sort();
    }
    if (filters.returns.currentMode === 'forecast' && !filters.returns.years.includes(String(currentYear.value))) {
      filters.returns.currentMode = 'full';
    }
    filters.returns.pair = null;
  }

  const selectedYears = computed(() => filters.returns.years
    .filter((year) => availableYears.value.includes(year)).sort());

  const periodWindow = computed(() => comparisonWindow(facts.value, selectedYears.value, today.value));
  const returnsRows = computed(() => {
    const window = periodWindow.value;
    const requested = filters.returns.currentMode;
    if (!facts.value || (requested === 'cumulative' && window.unavailable)) return [];
    return selectedYears.value.map((year) => {
      const isCurrent = Number(year) === currentYear.value;
      const mode = requested === 'cumulative' ? 'cumulative'
        : !isCurrent ? 'full' : requested === 'forecast' ? 'forecast' : 'cumulative';
      const summary = requested === 'cumulative'
        ? buildYearPartial({ facts: facts.value, year, cutoffDate: window.cutoff(year), today: today.value })
        : buildYearAnalysis({ facts: facts.value, year, today: today.value, mode });
      const baselineYear = shiftYear(year, -1);
      const baseline = mode === 'cumulative'
        ? buildYearPartial({ facts: facts.value, year: baselineYear,
          cutoffDate: requested === 'cumulative' ? window.cutoff(baselineYear)
            : sameDayInMonth(today.value.slice(8), baselineYear + '-' + today.value.slice(5, 7)), today: today.value })
        : buildYearAnalysis({ facts: facts.value, year: baselineYear, today: today.value, mode: 'full' });
      return { year, isCurrent, mode, summary, baseline, comparison: compareProfit(summary.P, baseline.P),
        isForecast: mode === 'forecast' };
    });
  });

  const returnsChart = computed(() => {
    const rows = returnsRows.value;
    return {
      gaps: filters.returns.currentMode === 'cumulative' ? periodWindow.value.gaps : [],
      cutoff: rows[0]?.summary.cutoffDate?.slice(5) || '',
      labels: rows.map(({ year }) => year),
      revenue: rows.map(({ summary }) => summary.S == null ? null : summary.S / 100),
      estimatedRevenue: rows.map(({ summary }) => summary.U / 100),
      profit: rows.map(({ summary }) => summary.P == null ? null : summary.P / 100),
      rate: rows.map(({ summary }) => summary.profitRate == null ? null : summary.profitRate * 100),
      forecast: rows.map(({ isForecast }) => isForecast)
    };
  });

  const pairOptions = computed(() => {
    const years = selectedYears.value;
    const pairs = [];
    for (let index = 0; index < years.length - 1; index += 1) {
      if (Number(years[index + 1]) === Number(years[index]) + 1) pairs.push([years[index], years[index + 1]]);
    }
    return pairs;
  });

  const activePair = computed(() => {
    const stored = filters.returns.pair;
    if (stored && pairOptions.value.some(([a, b]) => a === stored[0] && b === stored[1])) return stored;
    return pairOptions.value.at(-1) || null;
  });

  function selectPair(a, b) {
    filters.returns.pair = [a, b];
  }

  const decomposition = computed(() => {
    const pair = activePair.value;
    if (!pair) return { available: false, reason: '需要至少两个相邻且有数据的年度' };
    const [baselineYear, currentYearValue] = pair;
    const includesCurrent = Number(currentYearValue) === currentYear.value;
    if (includesCurrent && filters.returns.currentMode === 'forecast') {
      return { available: false, reason: '预测年度不做量价拆解' };
    }
    if (includesCurrent && filters.returns.currentMode === 'full') {
      return { available: false, reason: '今年尚未结束，请切换到同期查看量价拆解' };
    }
    const baseline = returnsRows.value.find(row => row.year === baselineYear)?.summary;
    const current = returnsRows.value.find(row => row.year === currentYearValue)?.summary;
    if (!baseline || !current) return { available: false, reason: '暂无完整月份可比' };
    if (current.dailyIncomplete || baseline.dailyIncomplete) {
      return { available: false, reason: '仅有月汇总，无法按相同日期间截取', baseline, current };
    }
    const result = decomposeRevenue({ baseline, current });
    return { ...result, baseline, current, pair };
  });

  const overview = computed(() => {
    if (!facts.value) return null;
    const month = filters.overview.month;
    if (!facts.value.daily[month]) return null;
    const isCurrent = month === currentMonth.value;
    const mode = isCurrent ? filters.overview.mode : 'full';
    const summary = buildMonthAnalysis({ facts: facts.value, month, today: today.value, mode });
    if (!summary) return null;
    const previousMonth = shiftMonth(month, -1);
    const baseline = isCurrent && mode === 'cumulative'
      ? buildMonthPartial({
        facts: facts.value, month: previousMonth, cutoffDate: sameDayInMonth(today.value.slice(8), previousMonth),
        today: today.value
      })
      : buildMonthAnalysis({ facts: facts.value, month: previousMonth, today: today.value, mode: 'full' });
    const currentDays = mode === 'cumulative' ? Number(today.value.slice(8)) : naturalDays(month);
    const baselineDays = baseline.cutoffDate ? Number(baseline.cutoffDate.slice(8)) : naturalDays(previousMonth);
    const currentTicket = averageTicket(summary);
    const baselineTicket = averageTicket(baseline);
    const dailyCurrent = summary.S == null ? null : roundDiv(summary.S, currentDays);
    const dailyBaseline = baseline.S == null ? null : roundDiv(baseline.S, baselineDays);
    const decompositionValue = summary.isForecast ? null : decomposeRevenue({ current: summary, baseline });
    const comparison = {
      label: comparisonLabel(mode, isCurrent),
      profit: compareProfit(summary.P, baseline.P),
      people: compareValue(summary.N, baseline.N),
      ticket: compareValue(currentTicket, baselineTicket),
      daily: compareValue(dailyCurrent, dailyBaseline),
      grossMarginDelta: summary.grossMarginRate == null || baseline.grossMarginRate == null
        ? null : (summary.grossMarginRate - baseline.grossMarginRate) * 100,
      baseline,
      decomposition: decompositionValue
    };
    const trend = buildDailyTrend({ facts: facts.value, month, today: today.value, summary });
    const channelRows = summary.byChannel.map((row) => ({ ...row }));
    if (summary.U > 0) {
      channelRows.push({
        key: 'unrecorded', label: '未记录收入（估算）', color: '#9aa9a5', cents: summary.U,
        share: summary.S > 0 ? summary.U / summary.S : null, estimated: true
      });
    }
    const insights = buildInsights({
      summary,
      comparison: decompositionValue?.available ? {
        peopleDelta: summary.N - baseline.N,
        ticketDelta: currentTicket == null || baselineTicket == null ? null : currentTicket - baselineTicket,
        countEffect: decompositionValue.countEffect,
        ticketEffect: decompositionValue.ticketEffect
      } : null
    });
    return {
      month, isCurrent, mode, summary, baseline, comparison, trend, channelRows, insights,
      canReturnCurrent: !isCurrent || (isCurrent && mode !== 'cumulative' && filters.overview.mode !== 'cumulative'),
      earliestMonth: `${facts.value.earliestYear || currentYear.value}-01`
    };
  });

  function changeOverviewMonth(month) {
    if (!month || month > currentMonth.value) return;
    filters.overview.month = month;
  }

  function returnCurrentMonth() {
    filters.overview.month = currentMonth.value;
    filters.overview.mode = 'cumulative';
  }

  const costsView = computed(() => {
    if (!facts.value) return null;
    const periodType = filters.costs.periodType;
    if (periodType === 'year') {
      const year = filters.costs.year;
      const isCurrent = Number(year) === currentYear.value;
      const cost = resolveYearCost({
        year, budgets: facts.value.budgets, actuals: facts.value.actuals, configs: facts.value.settings, mode: 'full'
      });
      const summary = buildYearAnalysis({
        facts: facts.value, year, today: today.value, mode: isCurrent ? 'forecast' : 'full'
      });
      const revenue = summary?.S ?? null;
      return {
        periodType, year, month: null, isCurrent, cost, summary,
        totalCostCents: cost.totalCostCents, revenueCents: revenue,
        costRatio: revenue > 0 ? cost.totalCostCents / revenue : null,
        costComplete: cost.costComplete,
        basisLabel: isCurrent ? '全年预计成本' : '年度总成本',
        revenueLabel: isCurrent ? '全年预计营业额' : '年度营业额',
        rows: cost.rows,
        breakdown: cost.rows.filter((row) => row.included && row.amountCents > 0),
        months: cost.months.map((item) => ({ ...item, month: item.month, totalCostCents: item.totalCostCents })),
        includeOwnerCost: cost.rows.find((row) => row.category === 'ownerSalary')?.included || false
      };
    }
    const month = filters.costs.month;
    const isCurrent = month === currentMonth.value;
    const cost = resolveMonthCost({
      month, budgets: facts.value.budgets, actuals: facts.value.actuals, configs: facts.value.settings, mode: 'full'
    });
    const summary = buildMonthAnalysis({ facts: facts.value, month, today: today.value, mode: isCurrent ? 'forecast' : 'full' });
    const revenue = summary?.S ?? null;
    return {
      periodType, month, year: month.slice(0, 4), isCurrent, cost, summary,
      totalCostCents: cost.totalCostCents, revenueCents: revenue,
      costRatio: revenue > 0 ? cost.totalCostCents / revenue : null,
      costComplete: cost.costComplete,
      basisLabel: isCurrent ? '全月预计成本' : '当月总成本',
      revenueLabel: isCurrent ? '全月预计营业额' : '当月营业额',
      rows: cost.rows,
      breakdown: cost.rows.filter((row) => row.included && row.amountCents > 0),
      months: [],
      includeOwnerCost: cost.includeOwnerCost
    };
  });

  const simulationView = computed(() => {
    if (!facts.value) return null;
    const periodType = filters.simulation.periodType;
    let marginBase;
    if (periodType === 'year') {
      const year = filters.simulation.year;
      const isCurrent = Number(year) === currentYear.value;
      marginBase = buildYearAnalysis({ facts: facts.value, year, today: today.value, mode: isCurrent ? 'forecast' : 'full' });
    } else {
      const month = filters.simulation.month;
      const isCurrent = month === currentMonth.value;
      marginBase = buildMonthAnalysis({ facts: facts.value, month, today: today.value, mode: isCurrent ? 'forecast' : 'full' });
    }
    const month = filters.simulation.month;
    const monthIsCurrent = month === currentMonth.value;
    const monthSummary = buildMonthAnalysis({ facts: facts.value, month, today: today.value, mode: monthIsCurrent ? 'forecast' : 'full' });
    const defaultMarginBps = marginBase?.referenceMarginBps ?? null;
    const effectiveMarginBps = filters.simulation.marginBps ?? defaultMarginBps ?? 0;
    const monthlyAverage = periodType === 'year';
    const scenarios = [...new Set([...MARGIN_PRESETS, effectiveMarginBps])]
      .sort((a, b) => a - b)
      .map((marginBps) => ({
        marginBps,
        preset: MARGIN_PRESETS.includes(marginBps),
        ...simulateMargin({ S: marginBase?.S, C: marginBase?.C || 0, marginBps, monthlyAverage })
      }));
    const recordedTicket = averageTicket(monthSummary);
    const averageTicketCents = filters.simulation.ticketMode === 'manual'
      ? filters.simulation.manualTicketCents
      : recordedTicket;
    const targetResult = targetProfit({
      C: monthSummary?.C || 0,
      targetProfitCents: filters.simulation.targetProfitCents || 0,
      marginBps: effectiveMarginBps,
      businessDays: monthSummary?.businessDays || naturalDays(month),
      averageTicketCents,
      currentS: monthSummary?.S
    });
    const breakEvenResult = breakEven({
      C: monthSummary?.C || 0,
      marginBps: effectiveMarginBps,
      businessDays: monthSummary?.businessDays || naturalDays(month),
      averageTicketCents,
      currentS: monthSummary?.S
    });
    return {
      periodType, monthlyAverage, marginBase, monthSummary,
      defaultMarginBps, effectiveMarginBps, scenarios,
      recordedTicket, averageTicketCents, targetResult, breakEvenResult,
      monthIsCurrent
    };
  });

  function setMarginBps(value) {
    filters.simulation.marginBps = value == null ? null : Math.max(0, Math.min(10000, Math.round(value)));
  }

  function setPeriod(part, key, value) {
    filters[part][key] = value;
  }

  function invalidate() {
    sequence.value += 1;
    monthSequence += 1;
  }

  return {
    today, facts, loading, error, monthLoading, monthError, configError,
    filters, availableYears, currentYear, currentMonth, selectedYears, returnsRows, returnsChart,
    pairOptions, activePair, decomposition, overview, costsView, simulationView,
    load, ensureOverviewMonth, saveCost, saveSettings, setOwnerCost, reloadConfigs,
    toggleYear, selectPair, changeOverviewMonth, returnCurrentMonth, setMarginBps, setPeriod,
    invalidate
  };
}
