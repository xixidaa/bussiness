<script setup>
import { computed, reactive, ref, shallowRef } from 'vue';
import { onHide, onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import { dashboardChange, dashboardChannelRows } from '../../../../client/src/utils/dashboard.js';
import DashboardChannelMix from '../../components/DashboardChannelMix.vue';
import DashboardProfit from '../../components/DashboardProfit.vue';
import QuickReceipt from '../../components/QuickReceipt.vue';
import DashboardDailyCards from '../../components/DashboardDailyCards.vue';
import ReceiptChart from '../../components/ReceiptChart.vue';
import ReceiptPeriodPicker from '../../components/ReceiptPeriodPicker.vue';
import ReceiptSelectPicker from '../../components/ReceiptSelectPicker.vue';
import { annualChannelAnalysis, annualTrend } from '../../services/annual-dashboard.js';
import { createTripleTap, openDebugLog } from '../../services/debug-log.js';
import { createTrendBatcher, dashboardTrend, estimateMonthTotal, loadDailyOverview, loadDailyProfit, loadDashboard, monthToDateComparison, todayEntryTarget } from '../../services/dashboard.js';
import { getMutationCount, getSessionToken, receiptApi, receiptItemsApi, requireUser, sessionUser, signOut } from '../../services/merchant.js';
import { channels, formatLocalPeriod, formatMoney, periodTimestamp, selectReceiptInLedger, todayPeriod } from '../../services/period.js';
import { changeText, dueReports, loadReport, shareText } from '../../services/reports.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

const networkMessage = useNetworkRecovery(() => load({ refreshDaily: true }));

const ranges = [
  { value: 'current', payload: '按月' },
  { value: 'last7', payload: '近 7 天' },
  { value: 'last12', payload: '近 12 个月' },
  { value: 'yearCompare', payload: '年度对比' }
];
const metrics = [{ value: 'amount', payload: '金额' }, { value: 'people', payload: '笔数' }];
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
const previews = shallowRef(null);
const reportNames = { week: '上周概览', month: '上月概览', year: '上年概览' };
const reportCards = computed(() => {
  const result = previews.value;
  const visible = result?.userId === sessionUser.value?.id && result?.date === today.value;
  return dueReports(today.value).map((period) => ({
    ...period, name: reportNames[period.type], preview: visible ? result.items[period.type] : null
  }));
});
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
let sequence = 0;
let dailySequence = 0;
// 同账号、同筛选且没有本地写入时，短时间内复用已加载的看板。
const DASHBOARD_CACHE_TTL = 30_000;
const dashboardCache = new Map();

const isYearComparison = computed(() => filters.range === 'yearCompare');
const isAnnualTotal = computed(() => isYearComparison.value && yearView.value === 'annual');
const periodPicker = ref(null);

// 各维度对应的区间展示文案：近 7 天按日、近 12 个月按月、按月显示年月。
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
// 锚点是否为今天/本月，决定区间行右侧是否显示「截至今日」。
const isLatestPeriod = computed(() => filters.range === 'last7'
  ? filters.day === today.value
  : filters.month === today.value.slice(0, 7));
const cutoffLabel = computed(() => {
  if (!isYearComparison.value || isAnnualTotal.value || !dashboard.value || dashboard.value.cutoff === '12-31') return '';
  return formatCutoff(dashboard.value.cutoff);
});
const isDailyRange = computed(() => filters.range === 'last7');
const periodValue = computed(() => isDailyRange.value ? filters.day : filters.month);
const monthToDate = computed(() => !isYearComparison.value && dashboard.value?.monthToDate);
const monthComparison = computed(() => monthToDate.value && monthToDateComparison(monthToDate.value, 'all'));
const summary = computed(() => {
  if (isYearComparison.value || !dashboard.value) return null;
  return monthToDate.value && monthComparison.value.status !== 'incomplete'
    ? monthToDate.value.current.summary
    : dashboard.value.scope.summary;
});
// 按月视图且锚点为当月时，基于当月至今金额估算整月收益。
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
const previousSummary = computed(() => !isYearComparison.value && dashboard.value?.scope.previousSummary);
const change = computed(() => summary.value && dashboardChange(summary.value.total.amount, previousSummary.value.total.amount));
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
          : percent === null ? '上月同期无可比收款' : `较上月同期 ${changeText(percent)}`;
        return { ...row, color, previousValue: value, previousStatus, change, changePercent: comparison.status === 'present' && previousStatus === 'present' ? percent : null };
      })
  };
});
const chart = computed(() => {
  if (!dashboard.value) return null;
  const options = { metric: metric.value, channel: 'all' };
  return isYearComparison.value
    ? annualTrend(dashboard.value, { ...options, yearView: yearView.value })
    : dashboardTrend(dashboard.value, { ...options, showChannels: showChannels.value, channels });
});
const hasTrend = computed(() => chart.value?.series.some((series) => series.points.some((point) => point.hasData)));
const activeChartIndex = computed(() => {
  if (!chart.value || isAnnualTotal.value) return -1;
  return selectedIndex.value >= 0 && selectedIndex.value < chart.value.labels.length
    ? selectedIndex.value
    : chart.value.preferredIndex ?? -1;
});
const chartDetails = computed(() => {
  if (!chart.value) return [];
  if (isAnnualTotal.value) {
    const { currentYear, annualCutoff } = dashboard.value;
    return chart.value.series[0].points.map((point) => {
      const isCurrentYear = point.period === currentYear;
      return {
        ...point,
        name: `${point.period} 年`,
        key: point.period,
        cutoffLabel: isCurrentYear && annualCutoff ? formatCutoff(annualCutoff) : '',
        noElapsedDays: isCurrentYear && !annualCutoff
      };
    });
  }
  const index = activeChartIndex.value;
  if (index < 0) return [];
  return chart.value.series.map((series) => ({ ...series.points[index], name: series.label, key: series.key, color: series.color }));
});

function formatCutoff(cutoff) {
  const [month, day] = cutoff.split('-').map(Number);
  return `截至 ${month} 月 ${day} 日`;
}

function detailValue(item) {
  if (item.noElapsedDays) return '本年暂无已结束日期';
  if (item.status === 'incomplete') return '本期缺少日明细';
  if (!item.hasData) return '未录入';
  return metric.value === 'amount' ? formatMoney(item.value) : `${item.value} 笔`;
}

function formatYoY({ yoy, status, previousStatus, useFullYear }) {
  if (status !== 'present') return '';
  if (previousStatus === 'incomplete') return '上年该月缺少日明细';
  if (previousStatus === 'missing') return '上年同期无记录';
  if (yoy === null) return '上期为零，无法计算涨跌幅';
  const basis = useFullYear ? '较上年全年' : '同比';
  if (yoy === 0) return `${basis}持平`;
  return `${basis}${yoy > 0 ? '增长' : '下降'} ${Math.abs(yoy).toFixed(1)}%`;
}

// 设计稿：同比标签拆为「方向 + 基准文案 + 百分比」三段展示。
function yoyDisplay(item) {
  const { yoy, status, previousStatus } = item;
  if (status !== 'present') return null;
  if (previousStatus === 'incomplete') return { text: '上年该月缺少日明细' };
  if (previousStatus === 'missing') return { text: '上年同期无记录' };
  if (yoy === null) return { text: '上期为零，无法计算涨跌幅' };
  // 标签统一「同比增长/下降」；基期为全年时在卡片底部用黄色小字单独说明。
  if (yoy === 0) return { text: '同比持平', neutral: true };
  return {
    arrow: yoy > 0 ? '↑' : '↓',
    text: `同比${yoy > 0 ? '增长' : '下降'}`,
    percent: `${Math.abs(yoy).toFixed(1)}%`,
    down: yoy < 0,
    up: yoy > 0
  };
}

function comparisonChange({ percent }) {
  if (percent === null) return '暂无可比数据';
  if (percent === 0) return '持平 0.0%';
  return `${percent > 0 ? '增长' : '下降'} ${Math.abs(percent).toFixed(1)}%`;
}

function openReport(type) {
  uni.navigateTo({ url: `/pages/reports/index?type=${type}` });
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
    // 和看板、速览在同一轮登记查询，复用已请求的月趋势和日明细。
    const previewRequests = shouldLoadDaily ? dueReports(selection.today).map((period) => ({
      type: period.type,
      request: loadReport(period, trendRequest, { preview: true }).catch((failure) => {
        console.error('加载概览入口失败', failure);
        return { error: '概览加载失败' };
      })
    })) : [];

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
      previews.value = null;
      dailyProfits.value = { userId, date: selection.today, days: null, error: '', loaded: false };
    }
    const previewTasks = previewRequests.map(async ({ type, request }) => {
      const result = await request;
      if (!dailyActive()) return;
      previews.value = { userId, date: selection.today, items: { ...previews.value?.items, [type]: result } };
    });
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
    await Promise.all([dailyTask, profitTask, dashboardTask, ...previewTasks]);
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
  refreshFilter();
}

function changePeriod(period) {
  if (isDailyRange.value) filters.day = period;
  else filters.month = period;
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

// 带标题的轻提示：wd-toast 仅支持 icon+msg，这里用页面浮层保留标题与完整文案。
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
  // 横向由 CSS 固定左右边距（32rpx），仅按图标计算纵向位置与箭头水平位置。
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

function openQuickReceipt() {
  if (!sessionUser.value) return;
  quickReceiptRef.value?.start();
}

async function openToday(day, channel) {
  const owner = sessionUser.value?.id;
  if (!day.isToday || !owner || openingToday.value || leaving.value) return;
  if (day.date !== todayPeriod()) {
    load({ refreshDaily: true });
    return;
  }
  openingToday.value = true;
  const version = dailySequence;
  const active = () => version === dailySequence && sessionUser.value?.id === owner;
  try {
    const target = await todayEntryTarget(day.date, channel, receiptApi.list, async (options) => {
      if (!active()) return;
      const { tapIndex } = await uni.showActionSheet({ itemList: options.map((item) => item.label) });
      return options[tapIndex]?.value;
    });
    if (!active() || !target) return;
    if (target.error) uni.showToast({ title: target.error, icon: 'none' });
    else if (target.ledgerReceipt) {
      selectReceiptInLedger(target.ledgerReceipt, { openItems: true, receiptId: target.ledgerReceipt.id });
      await uni.switchTab({ url: '/pages/ledger/index' });
    } else await uni.navigateTo({ url: target.url });
  } catch (failure) {
    if (active() && !failure.errMsg?.includes('cancel')) {
      uni.showToast({ title: '打开录入失败，请重试', icon: 'none' });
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
    if (result.error) logoutError.value = result.error;
    else uni.reLaunch({ url: '/pages/login/index' });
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
  // 隐藏页面会作废尚未返回的速览、毛利和概览，不能仅凭图表缓存跳过加载。
  if (cached && dailyRows.value && profitReady && reportCards.value.every((card) => card.preview?.data)) {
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
  <view class="screen dashboard">
    <view v-if="projectionTip" class="projection-mask" @tap="closeProjection" @touchmove.stop.prevent>
      <view class="projection-tip" :style="projectionStyle" @tap.stop>
        <view class="projection-tip-head">
          <view class="projection-tip-icon">i</view>
          <text class="projection-tip-title">本月收益预估</text>
        </view>
        <text class="projection-tip-body receipt-hint">{{ projectionTip }}</text>
        <view class="projection-tip-arrow" :style="projectionArrow" />
      </view>
    </view>
    <view v-if="networkMessage" class="receipt-hint receipt-hint-box" role="status">{{ networkMessage }}</view>
    <view v-if="sessionUser" class="dashboard-header">
      <text class="dashboard-heading" @tap="onHeadingTap">{{ sessionUser.storeName || sessionUser.name }}</text>
      <wd-button size="small" variant="soft" :round="false" :loading="leaving" :disabled="leaving" @click="logout">注销</wd-button>
    </view>
    <view v-if="logoutError" class="error notice">{{ logoutError }}</view>

    <view v-if="sessionUser && reportCards.length" class="panel report-cards">
      <view v-for="card in reportCards" :key="card.type" class="report-card" hover-class="report-pressed"
        role="button" @tap="openReport(card.type)">
        <view>
          <text class="report-name">{{ card.name }}</text>
          <text class="report-label">{{ card.label }}</text>
        </view>
        <view class="report-value">
          <template v-if="card.preview?.data">
            <template v-if="card.preview.data.current.hasData">
              <text class="report-name">{{ formatMoney(card.preview.data.current.amount) }}</text>
              <text v-if="card.type === 'week' && card.preview.data.unsplit" class="report-label receipt-hint">仅含日明细</text>
              <text v-else-if="card.preview.data.change.amount !== null" class="report-label" :class="{ 'is-up': card.preview.data.change.amount > 0, 'is-down': card.preview.data.change.amount < 0 }">较上期 {{ changeText(card.preview.data.change.amount) }}</text>
              <text v-else class="report-label">{{ card.preview.data.current.people }} 笔</text>
            </template>
            <text v-else>{{ card.type === 'week' ? '暂无日明细' : '暂无记录' }}</text>
          </template>
          <text v-else>查看概览</text>
        </view>
        <wd-icon name="arrow-right" color="var(--app-brand)" size="28rpx" />
      </view>
    </view>

    <dashboard-daily-cards v-if="sessionUser" :rows="dailyRows" :error="dailyOverview.error"
      :opening="openingToday" @open="openToday" @quick-add="openQuickReceipt" />

    <wd-card custom-class="wot-panel">
      <wd-segmented custom-class="receipt-segmented" :options="ranges" :value="filters.range" @change="changeRange($event.value)">
        <template #label="{ option }">{{ option.payload }}</template>
      </wd-segmented>
      <view class="scope-controls">
        <!-- 按月：左右箭头翻月，中间点击选月 -->
        <view v-if="filters.range === 'current'" class="period-row period-row--month">
          <view class="period-arrow" hover-class="period-arrow--active" aria-label="上一个月" @click="shiftMonth(-1)">‹</view>
          <view class="period-current" hover-class="period-current--active" @click="openPicker">
            <text>{{ periodSummary }}</text><text class="period-caret">▾</text>
          </view>
          <view class="period-arrow" hover-class="period-arrow--active" aria-label="下一个月" @click="shiftMonth(1)">›</view>
        </view>
        <!-- 近 7 天 / 近 12 个月：区间展示，点击选锚点 -->
        <view v-else-if="!isYearComparison" class="period-row period-row--range" hover-class="period-current--active" @click="openPicker">
          <text class="period-icon">▦</text>
          <text class="period-range-text">{{ periodSummary }}</text>
          <text v-if="isLatestPeriod" class="period-latest">截至今日</text>
        </view>
        <!-- 年度对比：年份标签横排点选 -->
        <scroll-view v-else class="year-chips" scroll-x>
          <view v-for="year in yearOptions" :key="year" class="year-chip"
            :class="{ 'year-chip--selected': filters.years.includes(year) }"
            @click="toggleYear(year)">{{ year }}</view>
        </scroll-view>
      </view>
      <receipt-period-picker ref="periodPicker" :trigger="false" :model-value="periodValue"
        :precision="isDailyRange ? 'day' : 'month'" :today="today"
        :title="isDailyRange ? '选择日期' : '选择月份'" @update:model-value="changePeriod" />
    </wd-card>

    <wd-card v-if="error" custom-class="wot-panel">
      <view class="error notice">{{ error }}</view>
      <wd-button variant="soft" :round="false" block :disabled="loading" @click="load({ refreshDaily: true })">重试</wd-button>
    </wd-card>
    <view v-if="!dashboard && loading" class="panel loading-notice muted">
      <wd-loading size="16" /><text>正在加载看板…</text>
    </view>

    <template v-if="dashboard && sessionUser">
      <view v-if="summary" class="panel overview">
        <view class="overview-top"><text>收款金额</text><text>{{ rangeLabel }}</text></view>
        <view class="total">{{ formatMoney(summary.total.amount) }}</view>
        <template v-if="monthComparison">
          <text v-if="monthComparison.status === 'incomplete'" class="comparison-note receipt-hint-light">本月含无法按日拆分的月汇总</text>
          <text v-else-if="monthComparison.status === 'missing'" class="comparison-note">截至当日暂无收款记录</text>
          <view class="comparisons">
            <view v-for="row in monthComparison.rows" :key="row.label" class="comparison">
              <text class="comparison-name">{{ row.label }}</text>
              <text class="comparison-note">{{ formatCutoff(row.end.slice(5)) }}</text>
              <text v-if="row.value !== null" class="comparison-value">{{ formatMoney(row.value) }}</text>
              <text v-else-if="row.previousStatus === 'incomplete'" class="comparison-note receipt-hint-light">仅有月汇总</text>
              <text v-else-if="row.previousStatus === 'error'" class="comparison-note comparison-error">加载失败，下拉重试</text>
              <text class="change" :class="{ 'is-up': row.percent > 0, 'is-down': row.percent !== null && row.percent < 0, 'is-unavailable': row.percent === null }">{{ comparisonChange(row) }}</text>
            </view>
          </view>
        </template>
        <text v-else class="change" :class="{ 'is-up': change.percent > 0, 'is-down': change.percent !== null && change.percent < 0, 'is-unavailable': change.percent === null }">{{ change.text }}</text>
        <view class="overview-metrics">
          <view><text>收款笔数</text><text class="metric-value">{{ summary.total.people }} 笔</text></view>
          <view><text>客单价</text><text class="metric-value" :class="{ 'receipt-hint-light': !summary.total.people }">{{ summary.total.people ? formatMoney(summary.total.amount / summary.total.people) : '暂无笔数数据' }}</text></view>
        </view>
      </view>

      <view class="panel chart-panel">
        <view class="chart-heading">
          <view class="chart-title-wrap">
            <text class="section-title">{{ chart.title }}</text>
            <text v-if="monthProjection" id="projection-anchor" class="info-icon" role="button" aria-label="本月收益预估" @tap="showProjection">ⓘ</text>
          </view>
          <view class="chart-switch">
            <wd-segmented custom-class="receipt-segmented receipt-segmented-inline" :options="metrics" :value="metric" @change="metric = $event.value">
              <template #label="{ option }">{{ option.payload }}</template>
            </wd-segmented>
          </view>
        </view>
        <view class="chart-options">
          <view v-if="isYearComparison" class="chart-switch">
            <wd-segmented custom-class="receipt-segmented receipt-segmented-inline" :options="yearViews" :value="yearView" @change="changeYearView($event.value)">
              <template #label="{ option }">{{ option.payload }}</template>
            </wd-segmented>
          </view>
          <text v-if="cutoffLabel" class="cutoff muted">{{ cutoffLabel }}</text>
          <view v-if="!isYearComparison" class="channels-toggle">
            <wd-button size="small" :variant="showChannels ? 'base' : 'soft'" :round="false"
              @click="showChannels = !showChannels">渠道曲线</wd-button>
          </view>
        </view>
        <template v-if="hasTrend || (isYearComparison && !isAnnualTotal)">
          <view v-if="!isAnnualTotal" class="chart-legend">
            <view v-for="item in chart.series" :key="item.key" class="legend-item">
              <view class="legend-mark" :style="{ backgroundColor: item.color }" /><text>{{ item.label }}</text>
            </view>
          </view>
          <receipt-chart v-if="!quickOpen" :labels="chart.labels" :series="chart.series" :bars="chart.bars" :area="!isYearComparison" :selectable="!isAnnualTotal"
            :selected-index="activeChartIndex" @select="selectedIndex = $event" />
        </template>
        <view v-else-if="!isYearComparison" class="chart-empty muted">{{ filters.range === 'current' ? '所选月份暂无日记录' : '所选时间范围暂无记录' }}</view>
        <view v-if="chartDetails.length" class="chart-details">
          <view v-if="isYearComparison && !isAnnualTotal" class="detail-heading">{{ chart.labels[activeChartIndex] }}</view>
          <view v-for="item in chartDetails" :key="item.key" class="detail-card">
            <view class="detail-card-body" :class="{ 'has-comparison': isYearComparison && item.hasData && yoyDisplay(item), 'is-today': item.isToday, 'detail-card-body--monthly': isYearComparison && !isAnnualTotal }">
              <view class="detail-ident" :class="{ 'detail-ident--centered': !item.cutoffLabel }">
                <view class="detail-ident-name">
                  <view class="detail-dot" :style="{ backgroundColor: item.color }" />
                  <text class="detail-year">{{ item.name }}</text>
                </view>
                <text v-if="item.cutoffLabel" class="detail-cutoff muted">{{ item.cutoffLabel.replaceAll(' ', '') }}</text>
              </view>
              <view class="detail-main">
                <text class="detail-amount" :class="{ 'receipt-hint': item.status === 'incomplete' || item.noElapsedDays }">{{ detailValue(item) }}</text>
                <text v-if="isAnnualTotal && item.hasData && item.previousValue !== null" class="detail-basis muted">
                  {{ item.previousLabel }} · {{ metric === 'amount' ? formatMoney(item.previousValue) : item.previousValue + ' 笔' }}
                </text>
              </view>
              <text v-if="item.isToday" class="detail-today receipt-hint">今日进行中</text>
              <view v-if="isYearComparison && item.hasData && yoyDisplay(item)" class="detail-side">
                <view class="detail-yoy"
                :class="{ 'detail-yoy--down': yoyDisplay(item).down, 'detail-yoy--up': yoyDisplay(item).up }">
                <template v-if="yoyDisplay(item).percent">
                  <view class="detail-yoy-heading">
                    <text class="detail-yoy-arrow">{{ yoyDisplay(item).arrow }}</text>
                    <text class="detail-yoy-label">{{ yoyDisplay(item).text }}</text>
                  </view>
                  <text class="detail-yoy-percent"
                    :class="{ 'detail-yoy-percent--long': yoyDisplay(item).percent.length > 7 }">{{ yoyDisplay(item).percent }}</text>
                </template>
                <text v-else class="detail-yoy-note" :class="{ 'receipt-hint': !yoyDisplay(item).neutral }">{{ yoyDisplay(item).text }}</text>
                </view>
                <text v-if="item.useFullYear" class="detail-footnote receipt-hint">较去年全年</text>
              </view>
            </view>
          </view>
        </view>
      </view>

      <dashboard-channel-mix v-if="!quickOpen" :data="mixData" :annual="isYearComparison"
        :year="mixYear" :choices="mixChoices" :month-comparison="monthComparison"
        @update:year="mixYear = $event" />
    </template>
    <dashboard-profit v-if="sessionUser" :selection="profitSelection" :refresh="profitRefresh" :chart-visible="!quickOpen" />
    <quick-receipt ref="quickReceiptRef" :page-active="pageActive" @visibility="quickOpen = $event" @changed="load({ refreshDaily: true })" />
    <view class="quick-receipt-spacing" />
  </view>
</template>

<style scoped lang="scss">
.quick-receipt-spacing { height: 116rpx; }
.projection-mask {
  position: fixed;
  inset: 0;
  z-index: 900;
  background: var(--app-mask);
}
.projection-tip {
  position: absolute;
  left: 32rpx;
  right: 32rpx;
  box-sizing: border-box;
  padding: 30rpx 34rpx 26rpx;
  background: var(--app-overlay-bg);
  backdrop-filter: blur(12px);
  border: 1rpx solid var(--app-overlay-border);
  border-radius: 20rpx;
  box-shadow: var(--app-overlay-shadow);
  max-height: 70vh;
  overflow-y: auto;
}
.projection-tip-head {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-bottom: 16rpx;
}
.projection-tip-icon {
  flex: 0 0 34rpx;
  width: 34rpx;
  height: 34rpx;
  line-height: 34rpx;
  text-align: center;
  border-radius: 50%;
  background: var(--app-tip-icon-bg);
  color: var(--app-on-brand);
  font-size: 24rpx;
  font-weight: 700;
}
.projection-tip-title {
  font-size: 30rpx;
  font-weight: 700;
  color: var(--app-text);
}
.projection-tip-body {
  display: block;
  font-size: 26rpx;
  line-height: 1.7;
}
.projection-tip-arrow {
  position: absolute;
  left: 50%;
  bottom: -12rpx;
  width: 24rpx;
  height: 24rpx;
  background: var(--app-overlay-bg);
  border-right: 1rpx solid var(--app-overlay-border);
  border-bottom: 1rpx solid var(--app-overlay-border);
  transform: rotate(45deg);
  pointer-events: none;
}

.dashboard { padding-top: 24rpx; }
.dashboard {
  .report-cards { padding: 0; overflow: hidden; background: var(--app-report-bg); border-color: var(--app-report-border); }
  .report-card {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) auto;
    align-items: center;
    gap: 12rpx;
    padding: 20rpx 22rpx;
    color: var(--app-report-text);
    font-size: 25rpx;
  }
  .report-card + .report-card { border-top: 1rpx solid var(--app-report-border); }
  .report-pressed { background: var(--app-report-pressed); }
  .report-name { font-size: 30rpx; font-weight: 700; }
  .report-label { display: block; margin-top: 4rpx; font-size: 22rpx; color: var(--app-report-label); }
  .report-label.receipt-hint { color: var(--receipt-hint-color); }
  .report-value { text-align: right; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .comparisons {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12rpx;
    margin-top: 14rpx;
  }
  .comparison {
    min-width: 0;
    padding: 14rpx;
    border: 1rpx solid rgba(221, 248, 240, .26);
    border-radius: 14rpx;
    background: rgba(255, 255, 255, .08);

    .change { margin-top: 8rpx; }
  }
  .comparison-name { font-size: 26rpx; font-weight: 600; }
  .comparison-note { display: block; margin-top: 4rpx; color: var(--app-hero-text); font-size: 23rpx; }
  .comparison-note.receipt-hint-light { color: var(--receipt-hint-light-color); }
  .comparison-note.comparison-error { color: var(--app-hero-error); }
  .comparison-value {
    display: block;
    margin-top: 4rpx;
    color: var(--app-white);
    font-size: 30rpx;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
}
.dashboard-header { display: flex; justify-content: space-between; align-items: center; gap: 16rpx; margin-bottom: 18rpx; }
.dashboard-heading {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 32rpx;
  font-weight: 700;
}
.scope-controls { margin-top: var(--receipt-control-gap); }
.period-row {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  min-width: 0;
  min-height: var(--receipt-control-height);
  border: 1rpx solid var(--app-border-input);
  border-radius: var(--receipt-control-radius);
  background: var(--app-card);
}
.period-arrow {
  display: flex;
  flex: 0 0 88rpx;
  align-items: center;
  justify-content: center;
  align-self: stretch;
  color: var(--app-text-green);
  font-size: 44rpx;
  line-height: 1;
}
.period-arrow--active { background: var(--app-surface-2); }
.period-current {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  align-self: stretch;
  gap: 12rpx;
  min-width: 0;
  color: var(--app-text);
  font-size: 28rpx;
  font-weight: 600;
}
.period-current--active { background: var(--app-surface-2); }
.period-caret { color: var(--app-text-muted); font-size: 24rpx; }
.period-row--range { justify-content: center; gap: 16rpx; padding: 0 20rpx; }
.period-icon { flex: 0 0 auto; color: var(--app-text-green); font-size: 30rpx; }
.period-range-text {
  flex: 1;
  min-width: 0;
  color: var(--app-text);
  font-size: 28rpx;
  font-weight: 600;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.period-latest { flex: 0 0 auto; color: var(--app-text-muted); font-size: 23rpx; }
.year-chips {
  display: flex;
  width: 100%;
  min-height: var(--receipt-control-height);
  white-space: nowrap;
}
.year-chip {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: 140rpx;
  height: var(--receipt-control-height);
  margin-right: 12rpx;
  padding: 0 12rpx;
  border: 1rpx solid var(--app-border-input);
  border-radius: var(--receipt-control-radius);
  color: var(--app-text-muted);
  font-size: 26rpx;
  font-variant-numeric: tabular-nums;
}
.year-chip:last-child { margin-right: 0; }
.year-chip--selected { border-color: var(--app-chip-selected-bg); background: var(--app-chip-selected-bg); color: var(--app-white); font-weight: 600; }
.chart-switch { display: flex; min-width: 0; max-width: 100%; }

.overview { color: var(--app-white); border-color: transparent; background: var(--app-hero-bg); }
.overview-top { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 4rpx 12rpx; color: var(--app-hero-text); font-size: 24rpx; }
.total { margin: 8rpx 0 12rpx; font-size: 58rpx; line-height: 1.15; font-weight: 700; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.change { display: inline-block; padding: 5rpx 12rpx; border-radius: 8rpx; background: var(--app-surface-4); color: var(--app-text-muted); font-size: 23rpx; }
.change.is-unavailable { color: var(--receipt-hint-color); background: var(--app-warn-bg); }
.change.is-up { color: var(--app-danger); background: var(--app-danger-bg); }
.change.is-down { color: var(--app-success); background: var(--app-success-bg); }
.report-label.is-up { color: var(--app-danger); }
.report-label.is-down { color: var(--app-success); }
.overview-metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 18rpx; border-top: 1rpx solid var(--app-hero-border); margin-top: 20rpx; padding-top: 17rpx; font-size: 23rpx; color: var(--app-hero-text); }
.metric-value { display: block; margin-top: 5rpx; font-size: 28rpx; font-weight: 600; color: var(--app-white); overflow-wrap: anywhere; }
.metric-value.receipt-hint-light { color: var(--receipt-hint-light-color); }
.chart-heading, .chart-options {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--receipt-control-gap);
}
.chart-options:not(:empty) { margin-top: 14rpx; }
.section-title { font-size: 31rpx; font-weight: 700; }
.chart-title-wrap { display: flex; align-items: center; gap: 12rpx; min-width: 0; }
.info-icon { flex: 0 0 auto; color: var(--app-text-green); font-size: 30rpx; line-height: 1; padding: 6rpx; }
.channels-toggle { margin-left: auto; }
.chart-legend { display: flex; flex-wrap: wrap; gap: 9rpx 18rpx; margin: 14rpx 0 6rpx; }
.legend-item { display: flex; align-items: center; gap: 8rpx; white-space: nowrap; font-size: 23rpx; }
.legend-mark { flex: 0 0 13rpx; width: 13rpx; height: 13rpx; border-radius: 50%; }
.chart-empty { padding: 30rpx 0 12rpx; font-size: 25rpx; }
.cutoff { margin-left: auto; font-size: 22rpx; text-align: right; }
.chart-details {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  padding: 12rpx;
  border-radius: 24rpx;
  background: var(--app-chart-details-bg);
}
.detail-heading { padding: 2rpx 4rpx; font-size: 23rpx; font-weight: 700; }
.detail-card {
  overflow: hidden;
  border: 1rpx solid var(--app-border-soft);
  border-radius: 24rpx;
  background: var(--app-detail-card-bg);
  box-shadow: var(--app-detail-card-shadow);

  .detail-card-body {
    display: grid;
    grid-template-columns: 140rpx minmax(0, 1fr);
    align-items: start;
    gap: 14rpx;
    padding: 24rpx 18rpx;

    &.has-comparison { grid-template-columns: 140rpx minmax(0, 1fr) 124rpx; }
    &--monthly { align-items: center; }
    &.is-today {
      grid-template-columns: 140rpx minmax(0, 1fr) auto;
      align-items: center;
    }
  }
  .detail-ident {
    position: relative;
    min-width: 0;
    padding-left: 22rpx;
    padding-top: 4rpx;

    &--centered {
      align-self: center;
      padding-top: 0;
    }
  }
  .detail-ident-name { display: flex; align-items: center; min-height: 34rpx; }
  .detail-dot {
    position: absolute;
    left: 0;
    width: 14rpx;
    height: 14rpx;
    border-radius: 50%;
  }
  .detail-year { font-size: 25rpx; font-weight: 700; color: var(--app-text); line-height: 1.4; }
  .detail-cutoff {
    display: block;
    margin-top: 6rpx;
    font-size: 18rpx;
    line-height: 1.5;
    white-space: nowrap;
  }
  .detail-main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 6rpx;
    padding-left: 16rpx;
    border-left: 1rpx solid var(--app-divider);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .detail-side {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6rpx;
    min-width: 0;
  }
  .detail-amount { font-size: 32rpx; font-weight: 700; line-height: 1.35; }
  .detail-basis { font-size: 20rpx; line-height: 1.5; }
  .detail-today { font-size: 21rpx; font-weight: 500; white-space: nowrap; text-align: right; }
  .detail-yoy {
    box-sizing: border-box;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4rpx;
    padding: 12rpx 8rpx;
    border-radius: 20rpx;
    background: var(--app-surface-4);
    color: var(--app-text-muted);

    &--up { background: var(--app-danger-bg); color: var(--app-danger); }
    &--down { background: var(--app-success-bg); color: var(--app-success); }
  }
  .detail-yoy-heading { display: flex; align-items: center; justify-content: center; gap: 4rpx; }
  .detail-yoy-arrow { flex: 0 0 auto; font-size: 18rpx; font-weight: 700; line-height: 1; }
  .detail-yoy-label { font-size: 18rpx; white-space: nowrap; }
  .detail-yoy-percent {
    display: block;
    font-size: 26rpx;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;

    &--long { font-size: 20rpx; }
  }
  .detail-yoy-note { font-size: 19rpx; line-height: 1.5; overflow-wrap: anywhere; }
  .detail-footnote { display: block; font-size: 18rpx; line-height: 24rpx; text-align: right; white-space: nowrap; }
}



</style>
