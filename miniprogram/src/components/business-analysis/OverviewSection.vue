<script setup>
import { computed, ref } from 'vue';
import AnalysisSettingsSheet from './AnalysisSettingsSheet.vue';
import OverviewToolbar from './OverviewToolbar.vue';
import OverviewProfitCard from './OverviewProfitCard.vue';
import OverviewMetricsCards from './OverviewMetricsCards.vue';
import OverviewTrendCard from './OverviewTrendCard.vue';
import OverviewChannelCard from './OverviewChannelCard.vue';
import OverviewInsightsCard from './OverviewInsightsCard.vue';
import { metricDetails, revenueLabel } from '../../services/business-analysis/metric-details.js';
import { naturalDays } from '../../services/business-analysis/settings.js';
import {
  buildChannelSummary, buildComposition, buildOperations, buildOverviewHero, orderOverviewInsights
} from '../../services/business-analysis/overview-view.js';

const props = defineProps({
  largeText: Boolean,
  data: { type: Object, default: null },
  today: { type: String, required: true },
  loading: Boolean,
  error: { type: String, default: '' },
  monthLoading: Boolean,
  monthError: { type: String, default: '' },
  filters: { type: Object, required: true },
  currentMonth: { type: String, required: true },
  earliestMonth: { type: String, default: '2020-01' },
  missingChannels: { type: Array, default: () => [] },
  settings: { type: Array, default: () => [] },
  saveSettings: { type: Function, required: true }
});
const emit = defineEmits(['toggle-text-size', 'backfill', 'costs', 'update-month', 'update-mode', 'retry', 'retry-month']);
const caliberVisible = ref(false);
const settingsVisible = ref(false);
const focusMetric = ref('');

const summary = computed(() => props.data?.summary || null);
const fullCost = computed(() => summary.value?.cost.rows.reduce((sum, row) =>
  sum + (row.included ? row.fullAmountCents : 0), 0));
const comparison = computed(() => props.data?.comparison || null);
const daysInPeriod = computed(() => {
  if (!props.data) return 1;
  return props.data.mode === 'cumulative' ? Number(props.today.slice(8)) : naturalDays(props.data.month);
});
const heroView = computed(() => buildOverviewHero({
  summary: summary.value,
  comparison: comparison.value,
  isCurrent: Boolean(props.data?.isCurrent),
  fullCost: fullCost.value
}));
const composition = computed(() => buildComposition(summary.value, fullCost.value, Boolean(props.data?.isCurrent)));
const operations = computed(() => buildOperations(summary.value, comparison.value, daysInPeriod.value));
const channelSummary = computed(() => buildChannelSummary(props.data?.channelRows || []));
const orderedInsights = computed(() => orderOverviewInsights(props.data?.insights || []));
const revenueLabelText = computed(() => summary.value ? revenueLabel(summary.value) : '营业额估算');
const metricLookup = computed(() => {
  const items = [];
  if (heroView.value) items.push({ key: 'net', label: heroView.value.title, value: heroView.value.amount });
  if (composition.value) items.push(composition.value.revenue, composition.value.goods, composition.value.cost);
  items.push(...operations.value);
  return Object.fromEntries(items.map((item) => [item.key, item]));
});

function setMode(mode) {
  if (props.data?.isCurrent) emit('update-mode', mode);
}
function returnCurrent() {
  emit('update-month', props.currentMonth);
  emit('update-mode', 'cumulative');
}
function openMetric(key) {
  focusMetric.value = key;
  caliberVisible.value = true;
}
function openSettings() {
  caliberVisible.value = false;
  settingsVisible.value = true;
}

const detail = computed(() => {
  const s = summary.value;
  if (!s) return null;
  const key = focusMetric.value;
  const metric = metricLookup.value[key] || { label: '计算口径', value: '' };
  const { formula, rows } = metricDetails(key, s, daysInPeriod.value);
  const period = s.isForecast ? s.month + ' 全月预测' : s.cutoffDate ? '截至 ' + s.cutoffDate : s.month + ' 整月';
  return {
    title: metric.label || '计算口径',
    value: metric.value,
    formula,
    rows: [['统计期间', period], ...rows].map(([label, value]) => ({ label, value }))
  };
});
</script>

<template>
  <view class="analysis-section overview-section">
    <overview-toolbar :large-text="largeText" @toggle-text-size="$emit('toggle-text-size')"
      :month="data?.month || filters.month" :today="today" :earliest-month="earliestMonth"
      :current-month="currentMonth" :mode="filters.mode" :is-current="Boolean(data?.isCurrent)"
      :cutoff-text="heroView?.cutoffText || ''"
      @update-month="$emit('update-month', $event)" @update-mode="setMode"
      @return-current="returnCurrent" @open-settings="openSettings" @open-costs="$emit('costs', '')" />

    <view v-if="loading && !data" class="state-panel"><wd-loading size="16" /><text>正在加载经营概览…</text></view>
    <view v-else-if="error" class="state-panel state-panel--error">
      <text class="error">{{ error }}</text><text class="retry-link" role="button" @tap="$emit('retry')">重试</text>
    </view>
    <view v-else-if="!data" class="state-panel">
      <wd-loading size="16" /><text>{{ monthError || '正在加载该月日明细…' }}</text>
      <text v-if="monthError" class="retry-link" role="button" @tap="$emit('retry-month')">重试</text>
    </view>
    <template v-else>
      <view v-if="monthError" class="inline-error">
        <text>{{ monthError }}</text><text class="retry-link" role="button" @tap="$emit('retry-month')">重试</text>
      </view>
      <overview-profit-card v-if="heroView" :view="heroView" @open-metric="openMetric"
        @open-settings="openSettings" @open-costs="$emit('costs', $event)" />

      <view v-for="channel in missingChannels" :key="channel" class="inline-warn" role="button"
        @tap="$emit('backfill', { month: filters.month, channel })">{{ channel }}仅有月汇总 · 补录日明细 ›</view>

      <overview-metrics-cards v-if="composition" :composition="composition" :operations="operations"
        @open-metric="openMetric" @open-costs="$emit('costs', $event)" />
      <overview-trend-card v-if="data?.trend" :trend="data.trend" :month="data.month" :mode="data.mode"
        @open-metric="openMetric" />
      <overview-channel-card v-if="summary" :rows="channelSummary.stackRows"
        :recorded-share-text="channelSummary.recordedShareText" :revenue-label="revenueLabelText"
        :revenue-estimation-stopped="summary.revenueEstimationStopped"
        :missing-revenue-stop-month="summary.missingRevenueStopMonth" @open-settings="openSettings" />
      <overview-insights-card v-if="orderedInsights.length" :insights="orderedInsights" />
    </template>

    <wd-popup v-model="caliberVisible" position="bottom" root-portal round safe-area-inset-bottom :z-index="950">
      <view v-if="detail" class="caliber-sheet">
        <view class="sheet-head">
          <text class="sheet-title">{{ detail.title }}</text>
          <view class="sheet-head-actions">
            <text v-if="!focusMetric || focusMetric === 'profit' || focusMetric === 'revenue'" class="sheet-action" role="button" @tap="openSettings">编辑口径</text>
            <text v-if="focusMetric === 'cost'" class="sheet-action" role="button" @tap="caliberVisible = false; $emit('costs', '')">费用配置</text>
            <text class="sheet-close" role="button" @tap="caliberVisible = false">关闭</text>
          </view>
        </view>
        <text v-if="detail.value" class="detail-result">{{ detail.value }}</text>
        <view class="detail-formula">{{ detail.formula }}</view>
        <view v-for="row in detail.rows" :key="row.label" class="caliber-row">
          <text class="caliber-label">{{ row.label }}</text>
          <text class="caliber-value">{{ row.value }}</text>
        </view>
      </view>
    </wd-popup>
    <analysis-settings-sheet v-model:visible="settingsVisible" :month="data?.month || filters.month" :settings="settings"
      :save-settings="saveSettings" />
  </view>
</template>

<style scoped lang="scss">
.analysis-section { padding: var(--ui-gap-sm) var(--ui-gutter) var(--ui-gap); }
.state-panel { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 14rpx; margin-top: 20rpx; padding: 44rpx 24rpx; border-radius: 22rpx; background: var(--app-card); color: var(--app-text-muted); font-size: var(--analysis-label); }
.state-panel--error { color: var(--app-danger); }
.retry-link { color: var(--app-link); font-weight: 700; }
.inline-error, .inline-warn { display: flex; justify-content: space-between; gap: 12rpx; margin-top: 16rpx; padding: 16rpx 20rpx; border-radius: 14rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-body); line-height: 1.5; }
.caliber-sheet { box-sizing: border-box; max-height: 78vh; overflow-y: auto; padding: 30rpx 28rpx calc(30rpx + env(safe-area-inset-bottom)); background: var(--app-card); }
.inline-error { background: var(--app-danger-bg); color: var(--ui-risk); }
.sheet-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18rpx; }
.sheet-title { color: var(--app-text); font-size: 21px; font-weight: 800; }
.sheet-head-actions { display: flex; align-items: center; gap: 18rpx; }
.sheet-action { color: var(--app-link); font-size: 16px; font-weight: 600; }
.sheet-close { color: var(--app-link); font-size: 16px; font-weight: 600; }
.caliber-row { display: flex; justify-content: space-between; gap: 18rpx; padding: 15rpx 0; border-bottom: 1rpx solid var(--app-border-light); font-size: 16px; line-height: 1.45; }
.caliber-label { flex: 0 0 45%; color: var(--app-text-muted); }
.caliber-value { flex: 1; color: var(--app-text); text-align: right; font-weight: 600; overflow-wrap: anywhere; }
.detail-result { display: block; font-size: 23px; font-weight: 800; color: var(--app-brand-strong); overflow-wrap: anywhere; }
.detail-formula { margin: 16rpx 0; padding: 16rpx 20rpx; border-radius: 14rpx; background: var(--app-surface); color: var(--ui-explain); font-size: 16px; line-height: 1.55; }
</style>
