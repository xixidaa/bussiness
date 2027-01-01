<script setup>
// #ifdef H5
import WebViewLinks from '../../components/WebViewLinks.vue';
// #endif
import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue';
import { onHide, onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import { dashboardChange, dashboardChannelRows } from '../../../../client/src/utils/dashboard.js';
import DashboardChannelMix from '../../components/DashboardChannelMix.vue';
import QuickReceipt from '../../components/QuickReceipt.vue';
import ReceiptChart from '../../components/ReceiptChart.vue';
import ReceiptPeriodPicker from '../../components/ReceiptPeriodPicker.vue';
import { annualChannelAnalysis, annualTrend } from '../../services/annual-dashboard.js';
import { createTripleTap, openDebugLog } from '../../services/debug-log.js';
import { createTrendBatcher, dashboardTrend, estimateMonthTotal, loadDailyOverview, loadDailyProfit, loadDashboard, monthToDateComparison } from '../../services/dashboard.js';
import { getMutationCount, getSessionToken, receiptApi, receiptItemsApi, requireUser, sessionUser, signOut } from '../../services/merchant.js';
import { channels, formatLocalPeriod, formatMoney, openDayListInLedger, periodTimestamp, todayPeriod } from '../../services/period.js';
import { profitAnnualComparison, profitPeriods, profitRate, totalProfit } from '../../services/receipt-profit.js';
import { changeText } from '../../services/reports.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

const networkMessage = useNetworkRecovery(() => load({ refreshDaily: true }));

const heroTabs = [
  { value: 'current', payload: '本月' },
  { value: 'last7', payload: '近 7 天' },
  { value: 'last12', payload: '近 12 月' },
  { value: 'yearCompare', payload: '年度对比' }
];
const metrics = [{ value: 'amount', payload: '金额' }, { value: 'people', payload: '笔数' }, { value: 'profit', payload: '毛利' }];
const onHeadingTap = createTripleTap(openDebugLog);
const yearViews = [{ value: 'monthly', payload: '各年月' }, { value: 'annual', payload: '各年汇总' }];
const channelColors = Object.fromEntries(channels.map(({ value, color }) => [value, color]));
const today = ref(todayPeriod());
const currentYear = computed(() => Number(today.value.slice(0, 4)));
const yearOptions = computed(() => Array.from({ length: currentYear.value - 2019 }, (_, index) => String(currentYear.value - index)));
// 小程序端不提供渠道筛选，固定按全部渠道统计；H5 仍保留筛选能力。
const filters = reactive({ range: 'current', day: today.value, month: today.value.slice(0, 7), years: yearOptions.value.slice(0, 2).sort() });
const yearChoice = (value) => ({ value, label: `${value} 年` });
const mixChoices = computed(() => filters.years.map(yearChoice));
const mixYear = ref(String(currentYear.value));
const dashboard = shallowRef(null);
const dailyOverview = shallowRef({ userId: null, date: '', rows: null, error: '' });
const dailyProfits = shallowRef({ userId: null, date: '', days: null, error: '', loaded: false });
const loading = ref(false);
const leaving = ref(false);
const openingToday = ref(false);
const quickOpen = ref(false);
const quickReceiptRef = ref(null);
const pageActive = ref(true);
const profitRefresh = ref(0);
const profitSelection = computed(buildSelection);
const error = ref('');
const logoutError = ref('');
const metric = ref('amount');
const yearView = ref('monthly');
const showChannels = ref(false);
const selectedIndex = ref(-1);
const showYoy = ref(false);
const yoyLoading = ref(false);
const yoyPoints = shallowRef(null);
const yoyHasGap = ref(false);
const showMom = ref(false);
const momLoading = ref(false);
const momPoints = shallowRef(null);
const momHasGap = ref(false);
const profitResult = shallowRef(null);
const profitError = ref('');
const profitRetry = ref(0);
let yoySequence = 0;
const yoyCache = new Map();
let momSequence = 0;
const momCache = new Map();
let sequence = 0;
let dailySequence = 0;
// 同账号、同筛选且没有本地写入时，短时间内复用已加载的看板。
const DASHBOARD_CACHE_TTL = 30_000;
const dashboardCache = new Map();

const isYearComparison = computed(() => filters.range === 'yearCompare');
const isAnnualTotal = computed(() => isYearComparison.value && yearView.value === 'annual');
const periodPicker = ref(null);

function shiftPeriod(period, offset, precision) {
  const date = new Date(periodTimestamp(period));
  if (precision === 'day') date.setDate(date.getDate() + offset);
  else date.setMonth(date.getMonth() + offset);
  return formatLocalPeriod(date, precision);
}
function dotted(period) {
  return period.replaceAll('-', '.');
}
const periodSummary = computed(() => {
  if (filters.range === 'last7') return `${dotted(shiftPeriod(filters.day, -6, 'day'))} — ${dotted(filters.day)}`;
  if (filters.range === 'last12') return `${dotted(shiftPeriod(filters.month, -11, 'month'))} — ${dotted(filters.month)}`;
  return `${filters.month.slice(0, 4)} 年 ${Number(filters.month.slice(5))} 月`;
});
const isLatestPeriod = computed(() => filters.range === 'last7'
  ? filters.day === today.value
  : filters.month === today.value.slice(0, 7));
const cutoffLabel = computed(() => {
  if (!isYearComparison.value || isAnnualTotal.value || !dashboard.value || dashboard.value.cutoff === '12-31') return '';
  return formatCutoff(dashboard.value.cutoff);
});
const isDailyRange = computed(() => filters.range === 'last7');
const periodValue = computed(() => isDailyRange.value ? filters.day : filters.month);
const canShiftNextMonth = computed(() => filters.month < today.value.slice(0, 7));
const monthToDate = computed(() => !isYearComparison.value && dashboard.value?.monthToDate);
const monthComparison = computed(() => monthToDate.value && monthToDateComparison(monthToDate.value, 'all'));
const summary = computed(() => {
  if (isYearComparison.value || !dashboard.value) return null;
  return monthToDate.value && monthComparison.value.status !== 'incomplete'
    ? monthToDate.value.current.summary
    : dashboard.value.scope.summary;
});
const monthProjection = computed(() => {
  if (filters.range !== 'current' || filters.month !== today.value.slice(0, 7) || !summary.value) return null;
  return estimateMonthTotal(filters.month, today.value, summary.value.total.amount);
});

const dailyRows = computed(() => {
  const overview = dailyOverview.value;
  const profits = dailyProfits.value;
  if (overview.userId !== sessionUser.value?.id || overview.date !== today.value || !overview.rows) return null;
  const profitReady = profits.userId === overview.userId && profits.date === overview.date;
  return overview.rows.map((row, index) => {
    const profit = profitReady ? profits.days?.[row.date] : null;
    return {
      ...row,
      isToday: index === 0,
      label: index === 0 ? '今日' : '昨日',
      channels: row.summary ? channels.filter(({ value }) =>
        row.summary[value].amount > 0 || row.summary[value].people > 0) : [],
      profitStatus: !profitReady || !profits.loaded ? 'loading' : profits.error ? 'error' : 'ready',
      profitCents: profit ? profit.profitCents : null
    };
  });
});
const todayRow = computed(() => dailyRows.value?.[0] || null);
const yesterdayRow = computed(() => dailyRows.value?.[1] || null);
const dayChange = computed(() => dailyRows.value && dailyRows.value[0]?.summary && dailyRows.value[1]?.summary
  ? dayChangePercent(dailyRows.value[0].summary.total.amount, dailyRows.value[1].summary.total.amount) : null);

function dayChangePercent(current, previous) {
  if (!previous) return null;
  return dashboardChange(Math.round(current * 100), Math.round(previous * 100)).percent;
}
function formatPercent(percent) {
  if (percent == null) return '—';
  if (percent === 0) return '0.0%';
  return (percent > 0 ? '+' : '−') + Math.abs(percent).toFixed(1) + '%';
}
// KPI 小卡宽度有限，预估金额取整到元并加千分位，避免长金额撑破卡片。
function formatKpiMoney(value) {
  return '¥' + String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function trendClass(percent) {
  if (percent == null || percent === 0) return 'neutral';
  return percent > 0 ? 'up' : 'down';
}

const heroTitle = computed(() => {
  if (filters.range === 'current') {
    return filters.month === today.value.slice(0, 7) ? '本月累计收款' : `${Number(filters.month.slice(5))} 月收款`;
  }
  if (filters.range === 'last7') return '近 7 天收款';
  if (filters.range === 'last12') return '近 12 个月收款';
  return '年度收款对比';
});
const heroChange = computed(() => {
  if (!summary.value) return null;
  if (monthComparison.value && monthComparison.value.status !== 'incomplete') {
    const row = monthComparison.value.rows[0];
    return { label: '较上月同期', prevLabel: '上月同期', percent: row.percent, value: row.value };
  }
  return { label: '较上期', prevLabel: '上期', percent: change.value?.percent ?? null, value: previousSummary.value?.total?.amount ?? null };
});
const previousSummary = computed(() => !isYearComparison.value && dashboard.value?.scope.previousSummary);
const change = computed(() => summary.value && previousSummary.value
  ? dashboardChange(summary.value.total.amount, previousSummary.value.total.amount) : null);
const rangeLabel = computed(() => {
  if (!summary.value) return '';
  const { period, range } = dashboard.value.selection;
  const { periods } = dashboard.value.scope;
  if (monthComparison.value) {
    return monthComparison.value.status === 'incomplete'
      ? `${period} 月汇总`
      : formatCutoff(monthToDate.value.current.end.slice(5));
  }
  return range === 'current' ? period : `${periods[0]} 至 ${periods[periods.length - 1]}`;
});
const mixData = computed(() => {
  if (!dashboard.value || !summary.value) return { total: 0, rows: [] };
  if (isYearComparison.value) return annualChannelAnalysis(dashboard.value, mixYear.value, 'all', channels);
  const { periods, previousPeriods } = dashboard.value.scope;
  const range = (values) => values.length === 1 ? values[0] : `${values[0]} 至 ${values[values.length - 1]}`;
  const baseline = monthToDate.value?.previous[0];
  const caption = baseline
    ? `本月截至 ${monthToDate.value.current.end}，对比上月截至 ${baseline.end}`
    : `${range(periods)} 对比 ${range(previousPeriods)}`;
  return {
    range: caption,
    total: summary.value.total.amount,
    rows: dashboardChannelRows(summary.value, previousSummary.value, channels)
      .map((row) => {
        const color = channelColors[row.key];
        if (!baseline) return { ...row, color, changePercent: dashboardChange(row.value, row.previousValue).percent };
        const comparison = monthToDateComparison(monthToDate.value, row.key);
        const { previousStatus, value, percent } = comparison.rows[0];
        const change = comparison.status === 'incomplete' || previousStatus === 'incomplete'
          ? '仅有月汇总，无法按日对比'
          : previousStatus === 'error' ? '上月数据加载失败'
          : percent === null ? '上月同期无可比收款' : `较上月 ${changeText(percent)}`;
        return { ...row, color, previousValue: value, previousStatus, change, changePercent: comparison.status === 'present' && previousStatus === 'present' ? percent : null };
      })
  };
});

// 毛利数据在页面层统一读取一次，供主趋势“毛利”指标、KPI 综合毛利率与毛利概览卡复用。
const profitQuery = computed(() => {
  const { today: anchor, years } = profitSelection.value;
  const first = isYearComparison.value
    ? String(Number([...years].sort()[0]) - 1)
    : profitPeriods(profitSelection.value)[0]?.slice(0, 7);
  const start = first?.length === 4 ? first + '-01' : first;
  return { from: [anchor.slice(0, 7), start].filter(Boolean).sort()[0] + '-01', to: anchor, today: anchor };
});
const profitQueryKey = computed(() => JSON.stringify([sessionUser.value?.id, profitQuery.value, profitRefresh.value, getMutationCount(), profitRetry.value]));
watch(profitQueryKey, async (key) => {
  profitResult.value = null;
  profitError.value = '';
  if (!sessionUser.value?.id) return;
  const response = await receiptItemsApi.read(profitQuery.value);
  if (profitQueryKey.value !== key) return;
  if (response.error) profitError.value = response.error;
  else profitResult.value = response.data;
}, { immediate: true });

const profitDays = computed(() => profitResult.value?.days ?? []);
const profitSummaries = computed(() => {
  if (!profitResult.value) return [];
  const todayStr = today.value;
  const daily = totalProfit(profitDays.value, todayStr, todayStr);
  const monthly = totalProfit(profitDays.value, todayStr.slice(0, 7) + '-01', todayStr);
  return [
    { title: daily.fullDays ? '今日全店毛利' : daily.hasData ? '今日已录入毛利' : '今日毛利', people: profitResult.value.todayPeople ?? daily.covered, ...daily },
    { title: '本月累计毛利', people: profitResult.value.monthPeople ?? monthly.covered, ...monthly }
  ].map((item) => ({ ...item, rate: profitRate(item.profitCents, item.coveredAmountCents), missingPeople: Math.max(0, (item.people || 0) - (item.covered || 0)) }));
});
const annualProfitRows = computed(() => isYearComparison.value
  ? filters.years.map((year) => profitAnnualComparison(profitDays.value, year, today.value))
  : []);
const periodProfitRate = computed(() => {
  const periods = profitPeriods(profitSelection.value);
  if (!profitResult.value || isYearComparison.value || !periods.length) return '—';
  const first = periods[0];
  const last = periods[periods.length - 1];
  const total = totalProfit(profitDays.value, first, last.length === 7 ? last + '-31' : last);
  return profitRate(total.profitCents, total.coveredAmountCents);
});

function shiftYearPeriod(period, offset) {
  const [year, month, day] = period.split('-').map(Number);
  const targetYear = year + offset;
  const maxDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
  const m = String(month).padStart(2, '0');
  if (day === undefined) return `${targetYear}-${m}`;
  return `${targetYear}-${m}-${String(Math.min(day, maxDay)).padStart(2, '0')}`;
}

const profitTrendPeriods = computed(() => profitPeriods(profitSelection.value));
const profitTrendPoints = computed(() => profitTrendPeriods.value.map((period) => {
  const total = totalProfit(profitDays.value, period, period.length === 7 ? period + '-31' : period);
  return { period, hasData: total.hasData, value: total.hasData ? total.profitCents / 100 : null, isToday: period === today.value, covered: total.covered };
}));

const chart = computed(() => {
  if (!dashboard.value || (metric.value === 'profit' && !profitResult.value)) return null;
  if (metric.value === 'profit' && !isYearComparison.value) {
    return {
      title: '毛利趋势',
      labels: profitTrendPeriods.value.map(period => period.length === 7 ? Number(period.slice(5)) + '月' : period.slice(5)),
      series: [{ key: 'profit', label: '毛利', color: '#0f766e', points: profitTrendPoints.value }],
      bars: profitTrendPeriods.value.length === 1,
      preferredIndex: profitTrendPoints.value.map(({ isToday }) => isToday).lastIndexOf(true)
    };
  }
  const options = { metric: metric.value, channel: 'all' };
  return isYearComparison.value
    ? annualTrend(dashboard.value, { ...options, yearView: yearView.value, profitDays: metric.value === 'profit' ? profitDays.value : [] })
    : dashboardTrend(dashboard.value, { ...options, showChannels: showChannels.value, channels });
});
const chartSeries = computed(() => {
  if (!chart.value) return [];
  if (showYoy.value && yoyPoints.value && metric.value !== 'profit' && !isYearComparison.value) {
    return [...chart.value.series, { key: 'lastYear', label: '去年同期', color: '#9aa9a6', dashed: true, points: yoyPoints.value }];
  }
  if (showMom.value && momPoints.value && metric.value !== 'profit' && !isYearComparison.value) {
    return [...chart.value.series, { key: 'prevPeriod', label: momBaseLabel.value, color: '#c29545', dashed: true, points: momPoints.value }];
  }
  return chart.value.series;
});
const hasTrend = computed(() => chart.value?.series.some((series) => series.points.some((point) => point.hasData)));
const activeChartIndex = computed(() => {
  if (!chart.value || isAnnualTotal.value) return -1;
  return selectedIndex.value >= 0 && selectedIndex.value < chart.value.labels.length
    ? selectedIndex.value
    : chart.value.preferredIndex ?? -1;
});

function formatTrendValue(point) {
  if (!point?.hasData || !Number.isFinite(point.value)) return '未录入';
  return metric.value === 'people' ? `${point.value} 笔` : formatMoney(point.value);
}

const activeSummary = computed(() => {
  if (isYearComparison.value || activeChartIndex.value < 0 || !chartSeries.value.length) return null;
  const point = chartSeries.value[0].points[activeChartIndex.value];
  if (!point) return null;
  const valueText = formatTrendValue(point);
  let sideText = point.isToday ? '今日进行中' : '';
  let sideClass = '';
  if (metric.value === 'profit') {
    if (!point.isToday && point.covered) sideText = `已覆盖 ${point.covered} 笔`;
  } else if (showYoy.value) {
    const prev = yoyPoints.value?.[activeChartIndex.value]?.value;
    if (Number.isFinite(prev) && prev !== 0 && Number.isFinite(point.value)) {
      const percent = dashboardChange(Math.round(point.value * 100), Math.round(prev * 100)).percent;
      sideText = '同比 ' + (percent > 0 ? '↑ ' : percent < 0 ? '↓ ' : '') + Math.abs(percent).toFixed(1) + '%';
      sideClass = trendClass(percent);
    } else {
      sideText = '同比暂无';
    }
  } else if (showMom.value) {
    const prev = momPoints.value?.[activeChartIndex.value]?.value;
    if (Number.isFinite(prev) && prev !== 0 && Number.isFinite(point.value)) {
      const percent = dashboardChange(Math.round(point.value * 100), Math.round(prev * 100)).percent;
      sideText = '环比 ' + (percent > 0 ? '↑ ' : percent < 0 ? '↓ ' : '') + Math.abs(percent).toFixed(1) + '%';
      sideClass = trendClass(percent);
    } else {
      sideText = '环比暂无';
    }
  }
  return { label: chart.value.labels[activeChartIndex.value] || point.period, valueText, sideText, sideClass };
});
const annualSummaryRows = computed(() => {
  if (!isYearComparison.value || !chart.value) return [];
  if (!isAnnualTotal.value) {
    const index = activeChartIndex.value;
    if (index < 0) return [];
    return chart.value.series.map((series) => ({
      label: series.label + ' ' + chart.value.labels[index],
      text: formatTrendValue(series.points[index])
    }));
  }
  return chart.value.series[0].points.map((point) => ({
    label: point.period + ' 年',
    text: formatTrendValue(point)
  }));
});

function formatCutoff(cutoff) {
  const [month, day] = cutoff.split('-').map(Number);
  return `截至 ${month} 月 ${day} 日`;
}

function openReport(type) {
  uni.navigateTo({ url: `/pages/reports/index?type=${type}` });
}

function openBusinessAnalysis() {
  uni.navigateTo({ url: '/pages/business-analysis/index' });
}

async function openReportMenu() {
  try {
    const { tapIndex } = await uni.showActionSheet({ itemList: ['上周概览', '上月概览', '上年概览'] });
    const type = ['week', 'month', 'year'][tapIndex];
    if (type) openReport(type);
  } catch (error) {
    // 用户取消菜单时不提示。
  }
}

function yoyKey() {
  return [sessionUser.value?.id, filters.range, filters.day, filters.month, metric.value].join('|');
}

async function fetchYoyPoints() {
  const periods = chart.value?.series?.[0]?.points?.map((point) => point.period) || profitPeriods(profitSelection.value);
  const lastYearPeriods = periods.map((p) => shiftYearPeriod(p, -1));
  const trendRequest = createTrendBatcher(receiptApi.trends);
  const dimension = filters.range === 'last12' ? 'month' : 'day';
  const parentMonths = dimension === 'month' ? [null] : [...new Set(lastYearPeriods.map((p) => p.slice(0, 7)))];
  const results = await Promise.all(parentMonths.map((parentPeriod) =>
    trendRequest(parentPeriod ? { dimension, parentPeriod } : { dimension })
  ));
  const failed = results.find((result) => result.error);
  if (failed) return { error: failed.error || '上年同期加载失败' };
  const byPeriod = new Map();
  results.forEach((result) => (result.data || []).forEach((row) => byPeriod.set(row.period, row.summary)));
  const key = metric.value;
  let foundCount = 0;
  const points = lastYearPeriods.map((lp) => {
    const summary = byPeriod.get(lp);
    const value = summary && summary.total ? summary.total[key] : null;
    const hasValue = Number.isFinite(value);
    if (hasValue) foundCount += 1;
    return { period: lp, value: hasValue ? value : null, hasData: hasValue };
  });
  if (!foundCount) return { error: '上年同期暂无日明细可比' };
  return { points, hasGap: points.some((point) => !point.hasData) };
}

async function loadYoySeries() {
  const key = yoyKey();
  if (yoyCache.has(key)) {
    const cached = yoyCache.get(key);
    yoyPoints.value = cached.points;
    yoyHasGap.value = cached.hasGap;
    showYoy.value = true;
    return;
  }
  const version = ++yoySequence;
  yoyLoading.value = true;
  try {
    const result = await fetchYoyPoints();
    if (version !== yoySequence) return;
    if (result.error) {
      showYoy.value = false;
      uni.showToast({ title: result.error, icon: 'none' });
      return;
    }
    if (yoyCache.size >= 12) yoyCache.delete(yoyCache.keys().next().value);
    yoyCache.set(key, result);
    yoyPoints.value = result.points;
    yoyHasGap.value = result.hasGap;
    showYoy.value = true;
  } catch (failure) {
    if (version !== yoySequence) return;
    console.error('加载去年同期趋势失败', failure);
    showYoy.value = false;
    uni.showToast({ title: '上年同期加载失败，请重试', icon: 'none' });
  } finally {
    if (version === yoySequence) yoyLoading.value = false;
  }
}

function toggleYoy() {
  if (isYearComparison.value || metric.value === 'profit' || yoyLoading.value) return;
  if (showYoy.value) {
    showYoy.value = false;
    return;
  }
  showMom.value = false;
  return loadYoySeries();
}

const momBaseLabel = computed(() => (profitPeriods(profitSelection.value)[0]?.length === 7 ? '上月' : '前一日'));

async function fetchMomPoints() {
  // 对齐图表实际展示的 X 轴周期，避免把今天之后的未来日期误判为上期缺少明细。
  const periods = chart.value?.series?.[0]?.points?.map((point) => point.period) || profitPeriods(profitSelection.value);
  if (!periods.length) return { error: '当前范围暂无可比周期' };
  const prevPeriods = periods.map((p) => shiftPeriod(p, -1, p.length === 7 ? 'month' : 'day'));
  const trendRequest = createTrendBatcher(receiptApi.trends);
  const dimension = periods[0].length === 7 ? 'month' : 'day';
  const parentMonths = dimension === 'month' ? [null] : [...new Set(prevPeriods.map((p) => p.slice(0, 7)))];
  const results = await Promise.all(parentMonths.map((parentPeriod) =>
    trendRequest(parentPeriod ? { dimension, parentPeriod } : { dimension })
  ));
  const failed = results.find((result) => result.error);
  if (failed) return { error: failed.error || '上期数据加载失败' };
  const byPeriod = new Map();
  results.forEach((result) => (result.data || []).forEach((row) => byPeriod.set(row.period, row.summary)));
  const key = metric.value;
  let foundCount = 0;
  const points = prevPeriods.map((pp) => {
    const summary = byPeriod.get(pp);
    const value = summary && summary.total ? summary.total[key] : null;
    const hasValue = Number.isFinite(value);
    if (hasValue) foundCount += 1;
    return { period: pp, value: hasValue ? value : null, hasData: hasValue };
  });
  if (!foundCount) return { error: dimension === 'month' ? '上期暂无月汇总可比' : '上期暂无日明细可比' };
  return { points, hasGap: points.some((point) => !point.hasData) };
}

async function loadMomSeries() {
  const key = [sessionUser.value?.id, filters.range, filters.day, filters.month, metric.value].join('|');
  if (momCache.has(key)) {
    const cached = momCache.get(key);
    momPoints.value = cached.points;
    momHasGap.value = cached.hasGap;
    showMom.value = true;
    return;
  }
  const version = ++momSequence;
  momLoading.value = true;
  try {
    const result = await fetchMomPoints();
    if (version !== momSequence) return;
    if (result.error) {
      showMom.value = false;
      uni.showToast({ title: result.error, icon: 'none' });
      return;
    }
    if (momCache.size >= 12) momCache.delete(momCache.keys().next().value);
    momCache.set(key, result);
    momPoints.value = result.points;
    momHasGap.value = result.hasGap;
    showMom.value = true;
  } catch (failure) {
    if (version !== momSequence) return;
    console.error('加载环比上期趋势失败', failure);
    showMom.value = false;
    uni.showToast({ title: '上期数据加载失败，请重试', icon: 'none' });
  } finally {
    if (version === momSequence) momLoading.value = false;
  }
}

function toggleMom() {
  if (isYearComparison.value || metric.value === 'profit' || momLoading.value) return;
  if (showMom.value) {
    showMom.value = false;
    return;
  }
  showYoy.value = false;
  return loadMomSeries();
}

function resetMomForContext() {
  momSequence++;
  momLoading.value = false;
  momPoints.value = null;
  if (isYearComparison.value || metric.value === 'profit') {
    showMom.value = false;
    return;
  }
  if (showMom.value) {
    showMom.value = false;
    loadMomSeries();
  }
}

function resetYoyForContext() {
  yoySequence++;
  yoyLoading.value = false;
  yoyPoints.value = null;
  if (isYearComparison.value || metric.value === 'profit') {
    showYoy.value = false;
    return;
  }
  if (showYoy.value) {
    showYoy.value = false;
    loadYoySeries();
  }
}

function changeMetric(value) {
  if (metric.value === value) return;
  metric.value = value;
  selectedIndex.value = -1;
  if (value === 'profit') showChannels.value = false;
  resetYoyForContext();
  resetMomForContext();
}

async function showProfitTrend() {
  if (isYearComparison.value) return;
  changeMetric('profit');
  await nextTick();
  if (!uni.createSelectorQuery) return;
  const info = uni.getWindowInfo ? uni.getWindowInfo() : uni.getSystemInfoSync();
  uni.createSelectorQuery()
    .select('#trend-section').boundingClientRect()
    .selectViewport().scrollOffset()
    .exec(([rect, viewport]) => {
      if (!rect || !viewport || !uni.pageScrollTo) return;
      const offset = Math.max(0, (info.windowHeight - rect.height) / 2);
      const scrollTop = Math.max(0, Math.round(viewport.scrollTop + rect.top - offset));
      uni.pageScrollTo({ scrollTop, duration: 300 });
    });
}

function openQuickReceipt() {
  quickReceiptRef.value?.start();
}

function cacheKey(selection) {
  return [selection.range, selection.period, selection.dimension, selection.today, [...selection.years].sort().join(',')].join('|');
}

function cachedDashboard(selection) {
  const userId = sessionUser.value?.id;
  const token = getSessionToken();
  if (!userId || !token || selection.today !== todayPeriod()) return null;
  const cached = dashboardCache.get(userId + '|' + cacheKey(selection));
  return cached && cached.token === token && cached.mutation === getMutationCount() && Date.now() - cached.at < DASHBOARD_CACHE_TTL
    ? cached.data
    : null;
}

function buildSelection() {
  const { range, day, month, years } = filters;
  return {
    range,
    period: range === 'last7' ? day : month,
    dimension: range === 'last7' ? 'day' : range === 'yearCompare' ? 'year' : 'month',
    years: [...years],
    today: today.value
  };
}

async function load({ refreshDaily = false } = {}) {
  if (refreshDaily) profitRefresh.value += 1;
  const version = ++sequence;
  today.value = todayPeriod();
  const selection = buildSelection();
  const token = getSessionToken();
  const mutation = getMutationCount();
  loading.value = true;
  error.value = '';
  try {
    const trendRequest = createTrendBatcher(receiptApi.trends);
    const activeUser = token ? sessionUser.value : null;
    const sessionPromise = requireUser({ refreshProfile: refreshDaily }).catch((failure) => {
      console.error('刷新登录状态失败', failure);
      return { error: '验证登录状态失败，请重试' };
    });
    const resultPromise = token ? loadDashboard(selection, trendRequest).catch((failure) => {
      console.error('加载经营看板失败', failure);
      return { error: '加载看板失败，请重试' };
    }) : null;
    const daily = dailyOverview.value;
    const profits = dailyProfits.value;
    const shouldLoadDaily = token && (refreshDaily
      || daily.userId !== sessionUser.value?.id || daily.date !== selection.today
      || profits.userId !== sessionUser.value?.id || profits.date !== selection.today);
    const versionOfDaily = shouldLoadDaily ? ++dailySequence : 0;
    const dailyPromise = shouldLoadDaily
      ? loadDailyOverview(selection.today, trendRequest).then((rows) => ({ rows }), (failure) => ({ failure }))
      : null;
    const profitPromise = shouldLoadDaily
      ? loadDailyProfit(selection.today, receiptItemsApi.read).then((result) => ({ result }), (failure) => ({ failure }))
      : null;

    // 已恢复的账号可直接展示数据；资料刷新在后台完成，首次恢复仍须等待鉴权。
    const session = activeUser ? { data: activeUser } : await sessionPromise;
    if (version !== sequence || token !== getSessionToken()) return;
    if (!session.data) {
      if (session.status !== 401) error.value = session.error;
      return;
    }
    const userId = session.data.id;
    const dailyActive = () => versionOfDaily === dailySequence && sessionUser.value?.id === userId
      && token === getSessionToken() && mutation === getMutationCount();
    if (shouldLoadDaily) {
      dailyProfits.value = { userId, date: selection.today, days: null, error: '', loaded: false };
    }
    const dailyTask = dailyPromise && (async () => {
      dailyOverview.value = { userId, date: selection.today, rows: null, error: '' };
      const { rows, failure } = await dailyPromise;
      if (!dailyActive()) return;
      if (failure) {
        console.error('加载今日和昨日速览失败', failure);
        dailyOverview.value = { userId, date: selection.today, rows: null, error: '速览加载失败' };
      } else {
        dailyOverview.value = { userId, date: selection.today, rows, error: '' };
      }
    })();
    const profitTask = profitPromise && (async () => {
      const { result, failure } = await profitPromise;
      if (!dailyActive()) return;
      if (failure || result?.error) {
        console.error('加载今日和昨日毛利失败', failure || result?.error);
        dailyProfits.value = { userId, date: selection.today, days: null, error: '毛利加载失败', loaded: true };
      } else {
        dailyProfits.value = { userId, date: selection.today, days: result.days, error: '', loaded: true };
      }
    })();

    const dashboardTask = resultPromise && (async () => {
      const result = await resultPromise;
      if (version !== sequence || sessionUser.value?.id !== userId || token !== getSessionToken()
        || mutation !== getMutationCount()) return;
      if (result.error) error.value = result.error;
      else {
        dashboard.value = result.data;
        if (mutation === getMutationCount()) {
          const key = userId + '|' + cacheKey(selection);
          if (!dashboardCache.has(key) && dashboardCache.size >= 8) {
            dashboardCache.delete(dashboardCache.keys().next().value);
          }
          dashboardCache.set(key, { data: result.data, at: Date.now(), mutation, token });
        }
      }
      loading.value = false;
    })();
    await Promise.all([dailyTask, profitTask, dashboardTask]);
  } catch (failure) {
    if (version !== sequence) return;
    console.error('加载经营看板失败', failure);
    error.value = '加载看板失败，请重试';
  } finally {
    if (version === sequence) loading.value = false;
  }
}
function refreshFilter() {
  selectedIndex.value = -1;
  const cached = cachedDashboard(buildSelection());
  if (cached) {
    sequence += 1;
    dashboard.value = cached;
    error.value = '';
    loading.value = false;
    return;
  }
  dashboard.value = null;
  load();
}

function changeRange(range) {
  if (filters.range === range) return;
  filters.range = range;
  resetYoyForContext();
  resetMomForContext();
  refreshFilter();
}

function changePeriod(period) {
  if (isDailyRange.value) filters.day = period;
  else filters.month = period;
  resetYoyForContext();
  resetMomForContext();
  refreshFilter();
}

function shiftMonth(offset) {
  const next = shiftPeriod(filters.month, offset, 'month');
  if (next > today.value.slice(0, 7) || next < '2020-01') return;
  changePeriod(next);
}

function openPicker() {
  periodPicker.value?.open();
}

// 保留预估说明浮层：点击“本月预估”小卡查看详细推算口径。
const projectionTip = ref('');
const projectionStyle = ref('');
const projectionArrow = ref('');
let projectionTimer = null;
function showProjection() {
  const projection = monthProjection.value;
  if (!projection) return;
  projectionTip.value = `本月已收 ${formatMoney(summary.value.total.amount)}，过去 ${projection.elapsed} 天日均 ${formatMoney(projection.daily)}。按此估算，${projection.daysInMonth} 天全月约 ${formatMoney(projection.estimated)}。仅为按当前进度的推算，实际以月末收款为准。`;
  clearTimeout(projectionTimer);
  projectionTimer = setTimeout(() => { projectionTip.value = ''; }, 8000);
  projectionStyle.value = '';
  projectionArrow.value = '';
  if (!uni.createSelectorQuery) return;
  uni.createSelectorQuery().select('#projection-anchor').boundingClientRect((rect) => {
    if (!rect) return;
    const info = uni.getWindowInfo ? uni.getWindowInfo() : uni.getSystemInfoSync();
    const rpx = info.windowWidth / 750;
    const marginPx = 32 * rpx;
    const bottom = info.windowHeight - rect.top + 12;
    projectionStyle.value = `bottom:${Math.round(bottom)}px;`;
    const center = rect.left + rect.width / 2;
    const arrowHalf = 12 * rpx;
    const tipInner = info.windowWidth - marginPx * 2;
    const arrowLeft = Math.min(Math.max(center - marginPx - arrowHalf, 20), tipInner - 20 - arrowHalf * 2);
    projectionArrow.value = `left:${Math.round(arrowLeft)}px;`;
  }).exec();
}
function closeProjection() {
  clearTimeout(projectionTimer);
  projectionTip.value = '';
}

function toggleYear(year) {
  const selected = filters.years.includes(year)
    ? filters.years.filter((item) => item !== year)
    : [...filters.years, year];
  if (!selected.length) return;
  applyYears(selected);
}

function applyYears(selected) {
  const years = [...selected].sort();
  if (years.join(',') === filters.years.join(',')) return;
  filters.years = years;
  mixYear.value = years[years.length - 1];
  refreshFilter();
}

function changeYearView(value) {
  yearView.value = value;
  selectedIndex.value = -1;
}

async function openToday() {
  if (openingToday.value || leaving.value) return;
  openingToday.value = true;
  try {
    openDayListInLedger(todayPeriod());
    await uni.switchTab({ url: '/pages/ledger/index' });
  } catch (failure) {
    if (!failure?.errMsg?.includes('cancel')) {
      uni.showToast({ title: '打开台账失败，请重试', icon: 'none' });
    }
  } finally {
    openingToday.value = false;
  }
}

async function logout() {
  if (leaving.value) return;
  leaving.value = true;
  logoutError.value = '';
  try {
    const result = await signOut();
    if (result.error) {
      logoutError.value = result.error;
      uni.showToast({ title: result.error, icon: 'none' });
    } else uni.reLaunch({ url: '/pages/login/index' });
  } finally {
    leaving.value = false;
  }
}

onShow(() => {
  pageActive.value = true;
  const cached = cachedDashboard(buildSelection());
  dashboard.value = cached;
  const profits = dailyProfits.value;
  const profitReady = profits.userId === sessionUser.value?.id && profits.date === today.value
    && profits.loaded && !profits.error;
  // 隐藏页面会作废尚未返回的速览和毛利，不能仅凭图表缓存跳过加载。
  if (cached && dailyRows.value && profitReady) {
    sequence += 1;
    error.value = '';
    loading.value = false;
    return;
  }
  load({ refreshDaily: true });
});
onHide(() => {
  pageActive.value = false;
  dailySequence++;
  closeProjection();
});
onPullDownRefresh(async () => {
  try { await load({ refreshDaily: true }); }
  finally { uni.stopPullDownRefresh(); }
});
</script>

<template>
  <view class="dashboard-page">
    <view v-if="projectionTip" class="projection-mask" @tap="closeProjection" @touchmove.stop.prevent>
      <view class="projection-tip" :style="projectionStyle" @tap.stop>
        <view class="projection-tip-head">
          <view class="projection-tip-icon">i</view>
          <text class="projection-tip-title">本月收益预估</text>
        </view>
        <text class="projection-tip-body">{{ projectionTip }}</text>
        <view class="projection-tip-arrow" :style="projectionArrow" />
      </view>
    </view>

    <!-- 沉浸 Hero（融于页面全局渐变，不单独铺色块） -->
    <view class="hero">
      <view v-if="sessionUser" class="hero-top">
        <text class="store-name" @tap="onHeadingTap">{{ sessionUser.storeName || sessionUser.name }}</text>
        <view class="hero-actions">
          <view class="hero-pill" role="button" hover-class="pill-pressed" @tap="openReportMenu">经营报表</view>
          <view class="hero-pill" role="button" hover-class="pill-pressed" @tap="openBusinessAnalysis">经营分析</view>
          <view class="hero-pill hero-pill--ghost" :class="{ 'hero-pill--disabled': leaving }" role="button" hover-class="pill-pressed" @tap="logout">注销</view>
        </view>
      </view>
      <view v-if="!sessionUser" class="hero-top">
        <text class="store-name">收款台账</text>
      </view>

      <!-- 今昨实时卡：放在所有维度筛选之前，避免夹在筛选与筛选结果之间 -->
      <view class="overlay-card">
        <view v-if="todayRow || yesterdayRow" class="dual-grid">
          <view class="dual-col dual-col--tap" role="button" hover-class="cell-pressed" @tap="openToday">
            <view class="dual-k dual-k--brand">{{ todayRow?.label || '今日' }} · {{ (todayRow?.date || today).slice(5) }}</view>
            <view class="dual-v">{{ todayRow?.summary ? formatMoney(todayRow.summary.total.amount) : '—' }}</view>
            <view class="dual-sub">
              <template v-if="todayRow?.summary">{{ todayRow.summary.total.people }} 笔<text class="dual-delta" :class="'dual-delta--' + trendClass(dayChange)">{{ formatPercent(dayChange) }}</text></template>
              <template v-else>
                <text>{{ todayRow?.error ? '加载失败' : '今日暂无收款' }}</text>
                <text v-if="!todayRow?.error" class="dual-cta" role="button" @tap.stop="openQuickReceipt">去记一笔 ›</text>
              </template>
            </view>
          </view>
          <view class="dual-col dual-col--border">
            <view class="dual-k">{{ yesterdayRow?.label || '昨日' }} · {{ (yesterdayRow?.date || '').slice(5) }}</view>
            <view class="dual-v dual-v--alt">{{ yesterdayRow?.summary ? formatMoney(yesterdayRow.summary.total.amount) : '—' }}</view>
            <view class="dual-sub">
              <template v-if="yesterdayRow?.summary">{{ yesterdayRow.summary.total.people }} 笔</template>
              <text v-else>暂无记录</text>
            </view>
          </view>
        </view>
        <view v-else class="dual-loading muted">{{ dailyOverview.error || '正在加载今日与昨日速览…' }}</view>
        <view class="overlap-foot">
          <text class="foot-label">今日毛利 <text class="foot-value">{{ todayRow && todayRow.profitStatus === 'ready' && todayRow.profitCents != null ? formatMoney(todayRow.profitCents / 100) : '—' }}</text></text>
          <text class="foot-link" role="button" @tap="openToday">今日明细 ›</text>
        </view>
      </view>

      <view class="hero-tabs" role="tablist">
        <view v-for="tab in heroTabs" :key="tab.value" class="hero-tab" :class="{ 'hero-tab--on': filters.range === tab.value }"
          role="tab" @tap="changeRange(tab.value)">{{ tab.payload }}</view>
      </view>

      <!-- 年度对比：大号标题是当前视图的标题，先于年份选择展示 -->
      <view v-if="isYearComparison" class="hero-amount hero-amount--year">年度收款对比</view>

      <!-- 周期筛选集中在 Hero，与上方时间胶囊组成完整筛选区 -->
      <view v-if="!isYearComparison" class="hero-period">
        <template v-if="filters.range === 'current'">
          <view class="hp-btn" role="button" aria-label="上一个月" hover-class="pill-pressed" @tap="shiftMonth(-1)">‹</view>
          <view class="hp-label" role="button" @tap="openPicker">{{ periodSummary }} ▾</view>
          <view class="hp-btn" :class="{ 'hp-btn--dis': !canShiftNextMonth }" role="button" aria-label="下一个月" hover-class="pill-pressed" @tap="shiftMonth(1)">›</view>
        </template>
        <view v-else class="hp-range" role="button" @tap="openPicker">{{ periodSummary }} · {{ isLatestPeriod ? '截至今日' : '自定义' }} ▾</view>
      </view>
      <view v-else class="hero-years">
        <scroll-view scroll-x class="hp-year-scroll">
          <view class="hp-year-chips">
            <view v-for="year in yearOptions" :key="year" class="hp-year-chip" :class="{ 'hp-year-chip--on': filters.years.includes(year) }"
              role="button" @tap="toggleYear(year)">{{ year }}</view>
          </view>
        </scroll-view>
      </view>

      <template v-if="summary">
        <view class="hero-label">{{ heroTitle }}（{{ rangeLabel }}）</view>
        <view class="hero-amount">{{ formatMoney(summary.total.amount) }}</view>
        <view class="hero-badges">
          <text v-if="heroChange && heroChange.percent != null" class="hero-badge" :class="'hero-badge--' + trendClass(heroChange.percent)">
            {{ heroChange.label }} {{ changeText(heroChange.percent) }}
          </text>
          <text v-else class="hero-sub">暂无环比数据</text>
          <text v-if="heroChange && heroChange.value != null" class="hero-prev">{{ heroChange.prevLabel }} {{ formatMoney(heroChange.value) }}</text>
        </view>
      </template>
      <template v-else-if="!isYearComparison">
        <view class="hero-label">{{ heroTitle }}</view>
        <view class="hero-amount hero-amount--mode">{{ loading ? '加载中…' : '暂无收款数据' }}</view>
      </template>
    </view>

    <view class="dash-body">
      <!-- 所选周期的指标小卡：统一带边框容器并居中对齐；仅本月进行中显示本月预估，其余维度为三列 -->
      <view v-if="summary" class="kpi-grid" :class="{ 'kpi-grid--3': !monthProjection }">
        <view class="kpi">
          <text class="kpi-label">收款笔数</text>
          <text class="kpi-value">{{ summary.total.people }}</text>
        </view>
        <view class="kpi">
          <text class="kpi-label">客单价</text>
          <text class="kpi-value">{{ summary.total.people ? formatMoney(summary.total.amount / summary.total.people) : '—' }}</text>
        </view>
        <view v-if="monthProjection" id="projection-anchor" class="kpi kpi--tap" role="button" @tap="showProjection">
          <text class="kpi-label">本月预估</text>
          <text class="kpi-value kpi-value--brand">{{ formatKpiMoney(monthProjection.estimated) }}</text>
        </view>
        <view class="kpi">
          <text class="kpi-label">综合毛利率</text>
          <text class="kpi-value">{{ periodProfitRate }}</text>
        </view>
      </view>

      <view v-if="networkMessage" class="receipt-hint receipt-hint-box">{{ networkMessage }}</view>
      <view v-if="logoutError" class="error notice">{{ logoutError }}</view>
      <view v-if="error && !dashboard" class="panel load-error">
        <text class="error">{{ error }}</text>
        <text class="link-btn" role="button" @tap="load({ refreshDaily: true })">重试</text>
      </view>

      <!-- 经营趋势卡 -->
      <view id="trend-section" class="panel trend-panel">
        <view class="trend-head">
          <text class="sec-title">{{ metric === 'profit' ? '毛利趋势' : '经营趋势' }}</text>
          <view class="seg-tabs">
            <view v-for="item in metrics" :key="item.value" class="seg-tab"
              :class="{ 'seg-tab--on': metric === item.value }" role="button" @tap="changeMetric(item.value)">{{ item.payload }}</view>
          </view>
        </view>

        <!-- 周期与年份筛选已上移至 Hero，此处仅保留展示形式切换 -->
        <view v-if="isYearComparison" class="year-view-bar">
          <view class="seg-tabs seg-tabs--small">
            <view v-for="item in yearViews" :key="item.value" class="seg-tab" :class="{ 'seg-tab--on': yearView === item.value }"
              role="button" @tap="changeYearView(item.value)">{{ item.payload }}</view>
          </view>
        </view>

        <view class="chart-toolbar">
          <view class="legend-row">
            <view v-for="item in chartSeries" :key="item.key" class="legend-item">
              <text v-if="item.dashed" class="legend-dash" :style="{ backgroundColor: item.color }" />
              <text v-else class="legend-dot" :style="{ backgroundColor: item.color }" />
              <text class="legend-label">{{ item.label }}</text>
            </view>
          </view>
          <view class="toolbar-actions">
            <text v-if="!isYearComparison && metric !== 'profit'" class="tool-chip" :class="{ 'tool-chip--on': showYoy }"
              role="button" @tap="toggleYoy">{{ yoyLoading ? '加载中…' : (showYoy ? '同比曲线 · 开' : '同比去年') }}</text>
            <text v-if="!isYearComparison && metric !== 'profit'" class="tool-chip" :class="{ 'tool-chip--on': showMom }"
              role="button" @tap="toggleMom">{{ momLoading ? '加载中…' : (showMom ? '环比曲线 · 开' : '环比上期') }}</text>
            <text v-if="!isYearComparison && metric !== 'profit'" class="tool-chip" :class="{ 'tool-chip--on': showChannels }"
              role="button" @tap="showChannels = !showChannels">渠道曲线</text>
          </view>
        </view>
        <view v-if="cutoffLabel" class="chart-note">各年{{ cutoffLabel }}</view>
        <view v-else-if="isAnnualTotal && dashboard?.annualCutoff" class="chart-note">本年{{ formatCutoff(dashboard.annualCutoff) }}，历史年份按全年统计</view>
        <view v-if="metric !== 'profit' && showYoy && yoyHasGap" class="chart-note">上年同期部分日期缺少日明细，虚线已断开</view>
        <view v-if="metric !== 'profit' && showMom && momHasGap" class="chart-note">上一周期部分日期缺少明细，环比虚线已断开</view>

        <template v-if="hasTrend && dashboard">
          <receipt-chart v-if="!quickOpen" :labels="chart.labels" :series="chartSeries" :bars="chart.bars" :area="!isYearComparison"
            :label-font-size="12" :selectable="!isAnnualTotal" :selected-index="activeChartIndex" @select="selectedIndex = $event" />
        </template>
        <view v-else class="chart-empty muted">
          {{ error ? '加载失败，请下拉重试' : loading ? '正在加载趋势…' : metric === 'profit' && profitError ? '毛利数据加载失败' : metric === 'profit' && !profitResult ? '正在加载毛利…' : '所选范围暂无记录' }}
        </view>

        <!-- 图下摘要：非各年汇总显示一行摘要，各年汇总显示精简列表 -->
        <view v-if="activeSummary" class="summary-bar">
          <text class="summary-label">{{ activeSummary.label }}</text>
          <text class="summary-value">{{ activeSummary.valueText }}</text>
          <text v-if="activeSummary.sideText" class="summary-side" :class="'txt-' + (activeSummary.sideClass || 'muted')">{{ activeSummary.sideText }}</text>
        </view>
        <view v-if="annualSummaryRows.length" class="annual-list">
          <view v-for="row in annualSummaryRows" :key="row.label" class="annual-row">
            <text>{{ row.label }}</text><text class="annual-value">{{ row.text }}</text>
          </view>
        </view>
        <receipt-period-picker ref="periodPicker" :trigger="false" :model-value="periodValue"
          :precision="isDailyRange ? 'day' : 'month'" :today="today"
          :title="isDailyRange ? '选择日期' : '选择月份'" @update:model-value="changePeriod" />
      </view>

      <!-- 渠道结构 -->
      <dashboard-channel-mix v-if="dashboard && mixData.rows?.length" :data="mixData" :annual="isYearComparison"
        :year="mixYear" :choices="mixChoices" :month-comparison="monthComparison"
        @update:year="mixYear = $event" />

      <!-- A 的毛利概览 -->
      <view class="panel profit-panel">
        <view class="profit-head">
          <text class="sec-title">毛利概览</text>
          <text v-if="!isYearComparison" class="link-btn" role="button" @tap="showProfitTrend">查看毛利趋势 ›</text>
        </view>
        <view v-if="profitError" class="profit-fail">
          <text class="error">毛利数据加载失败</text>
          <text class="link-btn" role="button" @tap="profitRetry += 1">重试</text>
        </view>
        <template v-else-if="profitSummaries.length">
          <view class="profit-grid">
            <view v-for="item in profitSummaries" :key="item.title" class="profit-box">
              <text class="profit-k">{{ item.title }}</text>
              <text class="profit-v" :class="{ loss: item.profitCents < 0 }">{{ item.hasData ? formatMoney(item.profitCents / 100) : '—' }}</text>
              <text class="profit-s">毛利率 {{ item.rate }}</text>
              <text v-if="item.people" class="profit-s" :class="{ 'receipt-hint': item.missingPeople > 0 }">
                {{ item.missingPeople > 0 ? item.missingPeople + ' 笔未填' : '已覆盖 ' + item.covered + '/' + item.people + ' 笔' }}
              </text>
            </view>
          </view>
          <view v-if="annualProfitRows.length" class="annual-list">
            <view v-for="row in annualProfitRows" :key="row.year" class="annual-row">
              <text>{{ row.year }} 年<text v-if="row.end && row.year === today.slice(0, 4)" class="muted">（截至 {{ row.end.slice(5) }}）</text></text>
              <text class="annual-value" :class="{ loss: row.profitCents < 0 }">
                {{ !row.end ? '暂无已结束日期' : row.hasData ? formatMoney(row.profitCents / 100) : '—' }}
                <text v-if="row.end" :class="row.percent > 0 ? 'txt-up' : row.percent < 0 ? 'txt-down' : 'muted'">{{ row.percent == null ? '暂无可比数据' : '同比 ' + changeText(row.percent) }}</text>
              </text>
            </view>
          </view>
        </template>
        <view v-else class="muted profit-loading">正在加载毛利…</view>
        <view class="profit-analysis-link">
          <text role="button" @tap="openBusinessAnalysis">经营分析 ›</text>
        </view>
      </view>

      <view class="quick-receipt-spacing" />
    </view>

    <quick-receipt ref="quickReceiptRef" :page-active="pageActive" @visibility="quickOpen = $event" @changed="load({ refreshDaily: true })" />
    <!-- #ifdef H5 -->
    <web-view-links />
    <!-- #endif -->
  </view>
</template>

<style scoped lang="scss">
.dashboard-page { min-height: 100vh; background: var(--app-dash-page-bg, var(--app-bg)); padding-bottom: calc(32rpx + env(safe-area-inset-bottom)); font-size: 32rpx; }
.sec-title { color: var(--app-text); font-size: var(--ui-title); font-weight: var(--ui-weight-bold); }

/* Hero：融于页面全局绿白渐变，文字固定浅色；顺序为 今昨实时 → 维度筛选 → 所选周期概览 */
.hero {
  padding: 20rpx 24rpx 28rpx;
  background: transparent;
  color: #fff;
}
.hero-top { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; min-height: 56rpx; }
.store-name { flex: 1; min-width: 0; color: #fff; font-size: 36rpx; font-weight: 700; overflow-wrap: anywhere; }
.hero-actions { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 10rpx; flex-shrink: 1; max-width: 74%; }
.hero-pill { padding: 10rpx 16rpx; border-radius: 28rpx; background: rgba(255,255,255,.14); border: 1rpx solid rgba(255,255,255,.24); color: #fff; font-size: 25rpx; font-weight: 600; white-space: nowrap; }
.hero-pill--ghost { background: rgba(255,255,255,.1); }
.hero-pill--disabled { opacity: .5; }
.pill-pressed { opacity: .78; }
.hero-tabs { display: flex; gap: 12rpx; margin-top: 28rpx; }
.hero-tab { flex: 1; min-width: 0; text-align: center; padding: 14rpx 0; border-radius: 16rpx; font-size: 28rpx; color: #d2e8e3; background: rgba(255,255,255,.11); }
.hero-tab--on { background: #fff; color: #0f625a; font-weight: 700; box-shadow: 0 4rpx 12rpx rgba(0,0,0,.12); }
.hero-period { box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 74rpx; margin-top: 20rpx; padding: 8rpx; border-radius: 20rpx; background: rgba(255,255,255,.11); border: 1rpx solid rgba(255,255,255,.17); }
.hp-btn { box-sizing: border-box; flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 56rpx; height: 56rpx; border-radius: 14rpx; background: rgba(255,255,255,.14); color: #fff; font-size: 34rpx; line-height: 1; }
.hp-btn--dis { opacity: .4; }
.hp-label { flex: 1; min-width: 0; padding: 0 8rpx; color: #fff; font-size: 30rpx; font-weight: 700; text-align: center; white-space: nowrap; }
.hp-range { flex: 1; min-width: 0; padding: 0 12rpx; color: #fff; font-size: 26rpx; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hero-years { margin-top: 20rpx; }
.hp-year-scroll { width: 100%; white-space: nowrap; }
.hp-year-chips { display: inline-flex; gap: 12rpx; }
.hp-year-chip { padding: 8rpx 22rpx; border-radius: 999rpx; background: rgba(255,255,255,.14); color: #d2e8e3; font-size: 26rpx; }
.hp-year-chip--on { background: #fff; color: #0f625a; font-weight: 700; }
.hero-label { margin-top: 28rpx; color: #cfe6e1; font-size: 28rpx; }
.hero-amount { margin-top: 8rpx; color: #fff; font-size: 72rpx; line-height: 1.2; font-weight: 700; letter-spacing: 1rpx; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.hero-amount--year { margin-top: 24rpx; }
.hero-amount--mode { font-size: 52rpx; }
.hero-badges { display: flex; align-items: center; flex-wrap: wrap; gap: 14rpx; margin-top: 18rpx; }
.hero-badge { padding: 4rpx 12rpx; border-radius: 10rpx; font-size: 25rpx; font-weight: 600; }
.hero-badge--up { background: var(--ui-up-bg); color: var(--ui-up); }
.hero-badge--down { background: var(--ui-down-bg); color: var(--ui-down); }
.hero-badge--neutral { background: #eef2f4; color: #526473; }
.hero-prev { color: #d2e8e3; font-size: 25rpx; }
.hero-sub { color: var(--app-warn-light); font-size: var(--ui-note); }

/* Hero 自带 28rpx 底部留白，与筛选条到标题的 28rpx 间距一致，下方不再叠加顶部内边距 */
.dash-body { padding: 0 var(--ui-gutter); }
/* 今昨实时卡：方案 A 深色半透明玻璃感，融入 Hero 渐变，不依赖 backdrop-filter，兼容安卓与暗色 */
.overlay-card { position: relative; z-index: 2; margin-top: 24rpx; padding: 30rpx 26rpx 22rpx; background: linear-gradient(135deg, rgba(255,255,255,.14) 0%, rgba(255,255,255,.08) 100%); border: 1rpx solid rgba(255,255,255,.22); border-radius: 32rpx; box-shadow: inset 0 1rpx 0 rgba(255,255,255,.16), 0 16rpx 40rpx rgba(6,26,32,.12); }
.dual-grid { display: grid; grid-template-columns: 1.1fr 1fr; gap: 22rpx; }
.dual-col { min-width: 0; }
.dual-col--border { border-left: 1rpx solid rgba(255,255,255,.18); padding-left: 22rpx; }
.dual-col--tap { border-radius: 12rpx; }
.cell-pressed { opacity: .75; }
.dual-k { color: #bfe2d9; font-size: 26rpx; margin-bottom: 8rpx; }
.dual-k--brand { color: #7de8d2; font-weight: 600; }
.dual-v { color: #ffffff; font-size: 46rpx; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dual-v--alt { color: rgba(255,255,255,.88); font-size: 44rpx; }
.dual-sub { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; margin-top: 6rpx; color: #cde8e1; font-size: 26rpx; }
.dual-delta { padding: 2rpx 10rpx; border-radius: 8rpx; font-size: 24rpx; line-height: 1.4; font-weight: 600; }
.dual-delta--up { color: #ffb0ba; background: rgba(255,130,145,.16); }
.dual-delta--down { color: #8be8b0; background: rgba(120,230,160,.16); }
.dual-delta--neutral { color: #cde8e1; background: rgba(255,255,255,.10); }
.dual-cta { color: #7de8d2; font-weight: 600; }
.dual-loading { padding: 12rpx 0; color: #cde8e1; font-size: 28rpx; text-align: center; }
.load-error { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin-top: 16rpx; padding: 22rpx 24rpx; font-size: 28rpx; }
.overlap-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 22rpx; padding-top: 18rpx; border-top: 1rpx solid rgba(255,255,255,.14); font-size: 28rpx; }
.foot-label { color: #bfe2d9; }
.foot-value { color: #ffffff; font-weight: 700; font-size: 30rpx; }
.foot-link { color: #7de8d2; font-size: 28rpx; font-weight: 600; }
.link-btn { color: var(--app-brand); font-size: 28rpx; font-weight: 600; }

/* KPI 容器：与下方 .panel 一致的边框卡片，完整落在全局渐变浅底上，不再负边距叠压 Hero */
.kpi-grid { box-sizing: border-box; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16rpx; margin-bottom: 20rpx; padding: 24rpx; background: var(--app-card); border: 1rpx solid var(--app-border); border-radius: 24rpx; }
.kpi-grid--3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.kpi { box-sizing: border-box; min-height: 124rpx; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 10rpx; padding: 16rpx 6rpx; background: var(--app-profit-bg); border: 1rpx solid var(--app-border-soft); border-radius: 20rpx; min-width: 0; }
.kpi--tap:active { opacity: .8; }
.kpi-label { color: var(--app-text-muted); font-size: 24rpx; line-height: 1.3; text-align: center; white-space: nowrap; }
.kpi-value { color: var(--app-text); font-size: 30rpx; line-height: 1.3; font-weight: 700; font-variant-numeric: tabular-nums; text-align: center; white-space: nowrap; }
.kpi-value--brand { color: var(--app-brand-strong); }

.trend-panel { padding: var(--receipt-panel-padding); }
.trend-head, .chart-toolbar, .profit-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; flex-wrap: wrap; }
.seg-tabs { display: inline-flex; padding: 4rpx; border-radius: 14rpx; background: var(--app-surface-2); gap: 4rpx; }
.seg-tab { padding: 8rpx 14rpx; border-radius: 10rpx; color: var(--app-text-2); font-size: 26rpx; }
.seg-tab--on { background: var(--app-card); color: var(--app-brand-strong); font-weight: 700; }
.seg-tabs--small { margin-top: 12rpx; }
.year-view-bar { margin-top: 16rpx; }
.year-view-bar .seg-tabs--small { margin-top: 0; }

.chart-toolbar { margin-top: 20rpx; }
.legend-row { display: flex; align-items: center; flex-wrap: wrap; gap: 16rpx; }
.legend-item { display: flex; align-items: center; gap: 8rpx; }
.legend-dot { width: 12rpx; height: 12rpx; border-radius: 50%; }
.legend-dash { width: 22rpx; height: 4rpx; border-radius: 2rpx; }
.legend-label { color: var(--app-text-muted); font-size: 26rpx; }
.toolbar-actions { display: flex; gap: 12rpx; flex-wrap: wrap; }
.tool-chip { padding: 8rpx 14rpx; border-radius: 12rpx; background: var(--app-surface-2); color: var(--app-text-2); font-size: 26rpx; font-weight: 600; }
.tool-chip--on { background: var(--app-brand-bg); color: var(--app-brand-strong); }
.chart-note { margin-top: 10rpx; color: var(--receipt-hint-color); font-size: 24rpx; }
.chart-empty { padding: 48rpx 0; text-align: center; font-size: 28rpx; }

.summary-bar { margin-top: 12rpx; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8rpx 16rpx; padding: 18rpx 20rpx; border-radius: 18rpx; background: var(--app-brand-bg); font-size: 28rpx; }
.summary-label { color: var(--app-text); font-weight: 600; }
.summary-value { color: var(--app-text); font-weight: 700; font-size: 32rpx; }
.summary-side { font-size: 26rpx; font-weight: 600; }
.annual-list { margin-top: 16rpx; }
.annual-row { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; padding: 14rpx 0; border-top: 1rpx solid var(--app-border-light); color: var(--app-text); font-size: 28rpx; }
.annual-value { font-weight: 700; font-variant-numeric: tabular-nums; text-align: right; line-height: 1.4; }

.txt-up { color: var(--ui-up); }
.txt-down { color: var(--ui-down); }
.txt-neutral, .txt-muted { color: var(--app-text-muted); }

.profit-panel { padding: var(--receipt-panel-padding); }
.profit-fail { display: flex; align-items: center; justify-content: space-between; margin-top: 16rpx; font-size: 28rpx; }
.profit-loading { margin-top: 16rpx; font-size: 28rpx; }
.profit-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18rpx; margin-top: 20rpx; }
.profit-box { display: flex; flex-direction: column; gap: 6rpx; padding: 20rpx; border-radius: 20rpx; background: var(--app-profit-bg); min-width: 0; }
.profit-k { color: var(--app-text-2); font-size: 26rpx; line-height: 1.35; }
.profit-v { color: var(--app-brand-strong); font-size: 40rpx; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.profit-s { color: var(--app-text-muted); font-size: 24rpx; line-height: 1.35; }
.profit-s.receipt-hint { color: var(--receipt-hint-color); font-weight: 600; }
.profit-analysis-link { margin-top: 18rpx; padding-top: 16rpx; border-top: 1rpx solid var(--app-border-light); color: var(--app-link); font-size: 26rpx; font-weight: 600; text-align: right; }
.quick-receipt-spacing { height: 150rpx; }

/* 预估说明浮层 */
.projection-mask { position: fixed; inset: 0; z-index: 900; background: var(--app-mask); }
.projection-tip { position: absolute; left: 32rpx; right: 32rpx; box-sizing: border-box; padding: 28rpx 30rpx; background: var(--app-overlay-bg); border: 1rpx solid var(--app-overlay-border); border-radius: 20rpx; box-shadow: var(--app-overlay-shadow); }
.projection-tip-head { display: flex; align-items: center; gap: 12rpx; margin-bottom: 14rpx; }
.projection-tip-icon { flex: 0 0 38rpx; width: 38rpx; height: 38rpx; line-height: 38rpx; text-align: center; border-radius: 50%; background: var(--app-tip-icon-bg); color: var(--app-on-brand); font-size: 26rpx; font-weight: 700; }
.projection-tip-title { font-size: var(--ui-title); font-weight: var(--ui-weight-bold); color: var(--app-text); }
.projection-tip-body { display: block; font-size: 30rpx; line-height: 1.45; color: var(--receipt-hint-color); }
.annual-value.loss, .profit-v.loss { color: var(--ui-risk); }
</style>
