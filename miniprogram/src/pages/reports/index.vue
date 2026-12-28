<script setup>
import { computed, ref, shallowRef } from 'vue';
import { onLoad, onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import ReceiptChart from '../../components/ReceiptChart.vue';
import ReceiptPeriodPicker from '../../components/ReceiptPeriodPicker.vue';
import ReportInsights from '../../components/ReportInsights.vue';
import { getMutationCount, getSessionToken, receiptApi, receiptItemsApi, requireUser, sessionUser } from '../../services/merchant.js';
import { formatMoney, todayPeriod } from '../../services/period.js';
import { changeText, loadReport, loadReportProfit, reportTypes, reportWindow, shareText } from '../../services/reports.js';
import { buildReportInsights } from '../../services/report-insights.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

const networkMessage = useNetworkRecovery(load);

const today = ref(todayPeriod());
const earliest = ref('2020-01-01');
const type = ref('week');
const selected = ref(reportWindow(type.value, today.value, -1));
const latest = computed(() => reportWindow(type.value, today.value, -1));
const precision = computed(() => reportTypes.find((option) => option.value === type.value).precision);
const pickerValue = computed(() => selected.value.end.slice(0, { week: 10, month: 7, year: 4 }[type.value]));
const pickerLabel = computed(() => type.value === 'week'
  ? `${selected.value.start.slice(5)} 至 ${selected.value.end.slice(5)}` : selected.value.label);
const titles = { week: '选择周内任意一天', month: '选择月份', year: '选择年份' };
const loading = ref(false);
const error = ref('');
const owner = ref(null);
const data = shallowRef(null);
const profit = shallowRef(null);
const profitLoading = ref(false);
const profitError = ref('');
const report = computed(() => owner.value === sessionUser.value?.id ? data.value : null);
const insights = computed(() => report.value
  ? buildReportInsights({ type: type.value, report: report.value, profit: profit.value })
  : { insights: [], notes: [] });
const selectedIndex = ref(0);
const point = computed(() => report.value?.trend?.series[0].points[selectedIndex.value]);
const partial = computed(() => type.value === 'week' && !!report.value?.unsplit);
const unit = computed(() => type.value === 'year' ? '个月' : '天');
let sequence = 0;
const REPORT_CACHE_TTL = 30_000;
const reportCache = new Map();

function average(value) {
  return value === null ? '—' : formatMoney(value);
}

function cacheKey() {
  const userId = sessionUser.value?.id;
  if (!userId) return '';
  const window = selected.value;
  return `${userId}|${window.type}|${window.start}|${window.end}`;
}

function cachedReport() {
  const key = cacheKey();
  const token = getSessionToken();
  if (!key || !token) return null;
  const cached = reportCache.get(key);
  return cached && cached.token === token && cached.mutation === getMutationCount()
    && Date.now() - cached.at < REPORT_CACHE_TTL ? cached : null;
}

function applyCached(cached) {
  sequence += 1;
  owner.value = sessionUser.value?.id ?? null;
  earliest.value = cached.data.earliest;
  selectedIndex.value = cached.data.trend?.peak ?? 0;
  data.value = cached.data;
  profit.value = cached.profit;
  profitError.value = '';
  profitLoading.value = false;
  loading.value = false;
  error.value = '';
}

function storeCache(key, reportData, profitData, token, mutation) {
  if (!key || !token || mutation !== getMutationCount()) return;
  if (!reportCache.has(key) && reportCache.size >= 8) {
    reportCache.delete(reportCache.keys().next().value);
  }
  reportCache.set(key, { data: reportData, profit: profitData, at: Date.now(), token, mutation });
}

async function load({ force = false } = {}) {
  const version = ++sequence;
  if (force) {
    const key = cacheKey();
    if (key) reportCache.delete(key);
  }
  loading.value = true;
  error.value = '';
  data.value = null;
  profit.value = null;
  profitLoading.value = false;
  profitError.value = '';
  try {
    const session = await requireUser();
    if (version !== sequence) return;
    if (!session.data) {
      if (session.status !== 401) error.value = session.error;
      return;
    }
    const token = getSessionToken();
    const mutation = getMutationCount();
    const key = cacheKey();
    const profitPromise = loadReportProfit(selected.value, receiptItemsApi.read)
      .catch((failure) => {
        console.error('加载毛利概览失败', failure);
        return { error: '毛利加载失败' };
      });
    const result = await loadReport(selected.value, receiptApi.trend);
    if (version !== sequence || sessionUser.value?.id !== session.data.id || token !== getSessionToken()) return;
    if (result.error) {
      error.value = result.error;
      return;
    }
    owner.value = session.data.id;
    earliest.value = result.data.earliest;
    selectedIndex.value = result.data.trend?.peak ?? 0;
    data.value = result.data;
    loading.value = false;
    profitLoading.value = true;
    const profitResult = await profitPromise;
    if (version !== sequence || sessionUser.value?.id !== session.data.id || token !== getSessionToken()) return;
    profitLoading.value = false;
    if (profitResult?.error) {
      profitError.value = '毛利数据加载失败，本次结论未包含毛利分析';
      return;
    }
    profit.value = profitResult?.data ?? null;
    storeCache(key, result.data, profit.value, token, mutation);
  } catch (failure) {
    console.error('加载历史概览失败', failure);
    if (version === sequence) error.value = '加载历史概览失败，请重试';
  } finally {
    if (version === sequence) {
      loading.value = false;
      profitLoading.value = false;
    }
  }
}

function refresh() {
  const cached = cachedReport();
  if (cached) {
    applyCached(cached);
    return;
  }
  load();
}

function changeType(value) {
  if (value === type.value) return;
  type.value = value;
  selected.value = latest.value;
  refresh();
}

function selectPeriod(anchor, offset = 0) {
  const next = reportWindow(type.value, anchor, offset);
  if (next.end < earliest.value || next.end > latest.value.end || next.start === selected.value.start) return;
  selected.value = next;
  refresh();
}

// 跨天返回或下拉刷新时，仍停留在最新一期则自动切到新的最新一期。
function refreshToday() {
  const previousLatest = latest.value;
  today.value = todayPeriod();
  if (selected.value.type === previousLatest.type && selected.value.start === previousLatest.start) {
    selected.value = latest.value;
  }
}

onLoad((options) => {
  if (reportTypes.some(({ value }) => value === options.type)) type.value = options.type;
  selected.value = latest.value;
});
onShow(() => {
  refreshToday();
  refresh();
});
onPullDownRefresh(async () => {
  refreshToday();
  try { await load({ force: true }); }
  finally { uni.stopPullDownRefresh(); }
});
</script>

<template>
  <view class="screen reports">
    <view v-if="networkMessage" class="receipt-hint receipt-hint-box" role="status">{{ networkMessage }}</view>
    <view class="panel">
      <wd-segmented custom-class="receipt-segmented" :options="reportTypes" :value="type" @change="changeType($event.value)">
        <template #label="{ option }">{{ option.payload }}</template>
      </wd-segmented>
      <view class="period-controls">
        <wd-button variant="soft" :round="false" :disabled="selected.start <= earliest"
          @click="selectPeriod(selected.start, -1)">上期</wd-button>
        <receipt-period-picker :key="type" :model-value="pickerValue" :display-value="pickerLabel" :precision="precision"
          :earliest="type === 'year' ? earliest.slice(0, 4) + '-01-01' : earliest" :today="latest.end"
          :title="titles[type]" @update:model-value="selectPeriod($event)" />
        <wd-button variant="soft" :round="false" :disabled="selected.end >= latest.end"
          @click="selectPeriod(selected.start, 1)">下期</wd-button>
      </view>
    </view>
    <view v-if="loading" class="panel loading-notice muted"><wd-loading size="16" />正在加载概览…</view>
    <view v-else-if="error" class="panel">
      <view class="notice error">{{ error }}</view>
      <wd-button variant="soft" :round="false" block @click="load">重试</wd-button>
    </view>
    <template v-else-if="report">
      <view class="panel summary">
        <view class="line">
          <text class="summary-period">{{ selected.label }}</text>
          <text v-if="selected.end === latest.end" class="badge">{{ type === 'week' ? '上周' : type === 'month' ? '上月' : '上年' }}</text>
        </view>
        <text class="baseline">对比 {{ report.previous.label }}</text>
        <view v-if="partial || report.previousUnsplit" class="warning receipt-hint-light">
          <text v-if="partial">所选周的{{ report.unsplit }}有整月汇总，周报仅计日明细。</text>
          <text v-if="report.previousUnsplit">上期{{ report.previousUnsplit }}有整月汇总，无法准确比较。</text>
        </view>
        <template v-if="report.current.hasData">
          <view class="metric-title">{{ partial ? '已记录日明细金额' : '收款总额' }}</view>
          <view class="total">{{ formatMoney(report.current.amount) }}</view>
          <view v-if="report.change.amount !== null" class="changes">
            <text class="badge" :class="{ up: report.change.amount > 0, down: report.change.amount < 0, neutral: report.change.amount === 0 }">较上期 {{ changeText(report.change.amount) }}</text>
            <text v-if="report.change.amount !== 0">{{ report.change.amount > 0 ? '多收' : '少收' }} {{ formatMoney(Math.abs(report.current.amount - report.previous.amount)) }}</text>
          </view>
          <text v-else-if="!partial && !report.previousUnsplit" class="baseline receipt-hint-light">{{ report.previous.hasData ? '上期金额为零' : '上期暂无记录' }}</text>
          <view class="metrics">
            <view>
              <text>收款笔数</text>
              <text class="number">{{ report.current.people }} 笔</text>
              <text v-if="report.change.people !== null" class="badge" :class="{ up: report.change.people > 0, down: report.change.people < 0, neutral: report.change.people === 0 }">较上期 {{ changeText(report.change.people) }}</text>
            </view>
            <view>
              <text>客单价</text>
              <text class="number">{{ average(report.current.average) }}</text>
              <text v-if="report.change.average !== null" class="badge" :class="{ up: report.change.average > 0, down: report.change.average < 0, neutral: report.change.average === 0 }">较上期 {{ changeText(report.change.average) }}</text>
              <text v-else-if="report.current.average === null" class="receipt-hint-light">笔数为零，无法计算</text>
            </view>
          </view>
        </template>
        <view v-else class="empty">{{ type === 'week' ? '所选周暂无日明细' : '本期暂无收款记录' }}</view>
        <view v-if="report.previous.hasData && !report.previousUnsplit" class="prior">
          上期收款 {{ formatMoney(report.previous.amount) }} · {{ report.previous.people }} 笔 · 客单价 {{ average(report.previous.average) }}
        </view>
      </view>
      <report-insights v-if="report.current.hasData" :insights="insights.insights" :notes="insights.notes"
        :profit-loading="profitLoading" :profit-error="profitError" />
      <template v-if="report.current.hasData">
        <view class="panel">
          <view class="line">
            <text class="heading">{{ partial ? '日明细渠道占比' : '渠道占比' }}</text>
            <text class="muted">按收款金额</text>
          </view>
          <view class="mix">
            <view class="donut"><receipt-chart mode="share" :slices="report.slices" /></view>
            <view class="breakdown">
              <view v-for="row in report.slices" :key="row.key" class="channel">
                <view class="line">
                  <view class="name"><view class="dot" :style="{ backgroundColor: row.color }" />{{ row.label }}</view>
                  <text class="amount">{{ formatMoney(row.value) }}</text>
                </view>
                <view class="line muted">
                  <text>{{ shareText(row.share) }}</text>
                  <text v-if="row.change !== null" :class="{ positive: row.change > 0, negative: row.change < 0 }">较上期 {{ changeText(row.change) }}</text>
                  <text v-else-if="report.change.amount !== null && !row.before" class="receipt-hint">上期无收款</text>
                </view>
              </view>
            </view>
          </view>
          <view v-for="text in report.highlights" :key="text" class="insight">{{ text }}</view>
        </view>
        <view class="panel">
          <view class="line">
            <text class="heading">{{ type === 'year' ? '月度收款' : '每日收款' }}</text>
            <text v-if="report.trend" class="muted">有记录 {{ report.trend.recorded }} {{ unit }}</text>
          </view>
          <view v-if="report.dayError" class="notice error">日明细加载失败，请下拉刷新</view>
          <view v-else-if="type === 'month' && report.unsplit" class="notice receipt-hint">{{ report.unsplit }}仅有月汇总，已计入总额，无法拆分到每日。</view>
          <template v-if="report.trend">
            <receipt-chart :labels="report.trend.labels" :series="report.trend.series" bars
              :selected-index="selectedIndex" @select="selectedIndex = $event" />
            <view class="line insight">
              <text>{{ point.period }}{{ selectedIndex === report.trend.peak ? ' · 最高' : '' }}</text>
              <text v-if="point.hasData">{{ formatMoney(point.value) }} · {{ point.people }} 笔</text>
              <text v-else>未录入</text>
            </view>
          </template>
        </view>
      </template>
    </template>
  </view>
</template>

<style scoped lang="scss">
.reports {
  font-variant-numeric: tabular-nums;
  font-size: 25rpx;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.period-controls {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12rpx;
  margin-top: var(--receipt-control-gap);

  :deep(.wd-button) { padding: 0 16rpx; min-height: var(--receipt-control-height); }
}
.line, .changes, .name { display: flex; align-items: center; gap: 8rpx; }
.line { justify-content: space-between; }
.line, .changes { flex-wrap: wrap; }
.heading { font-size: var(--ui-title); font-weight: var(--ui-weight-bold); }
.summary {
  background: var(--app-hero-2-bg);
  border-color: transparent;
  color: var(--app-white);
}
.summary-period { font-size: 29rpx; font-weight: 600; }
.baseline.receipt-hint-light { color: var(--receipt-hint-light-color); }
.baseline, .metric-title, .metrics, .prior { color: var(--app-hero-text-2); }
.baseline { display: block; margin-top: 4rpx; }
.metric-title, .empty { margin-top: 28rpx; }
.total { font-size: 58rpx; font-weight: 700; line-height: 1.25; margin: 4rpx 0 12rpx; }
.badge { display: inline-block; font-size: 23rpx; padding: 4rpx 12rpx; border-radius: 9rpx; background: var(--app-chip-bg); color: var(--app-chip-text); }
.badge.up { color: var(--ui-up); background: var(--ui-up-bg); }
.badge.down { color: var(--ui-down); background: var(--ui-down-bg); }
.badge.neutral { color: var(--app-text-muted); background: var(--app-surface-4); }
.changes { gap: 16rpx; }
.metrics, .prior { border-top: 1rpx solid var(--app-hero-border); margin-top: 22rpx; padding-top: 16rpx; }
.metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16rpx; }
.number { display: block; margin: 4rpx 0 8rpx; font-size: 35rpx; font-weight: 700; color: var(--app-white); }
.prior { font-size: 23rpx; }
.warning { margin-top: 14rpx; }
.mix { display: flex; gap: 24rpx; align-items: center; margin-top: 14rpx; }
.donut { flex: 0 0 202rpx; }
.breakdown { min-width: 0; flex: 1; }
.channel { font-size: 24rpx; padding: 12rpx 0; }
.channel + .channel { border-top: 1rpx solid var(--app-surface-3); }
.name { white-space: nowrap; }
.dot { width: 13rpx; height: 13rpx; border-radius: 50%; }
.amount { margin-left: auto; font-weight: 600; }
.positive { color: var(--ui-up); }
.negative { color: var(--ui-down); }
.insight { margin-top: 12rpx; padding: 14rpx 16rpx; background: var(--app-insight-bg); border-radius: 12rpx; color: var(--app-insight-text); }
</style>
