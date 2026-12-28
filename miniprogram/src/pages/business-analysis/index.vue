<script setup>
import { ref } from 'vue';
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import AnalysisSettingsSheet from '../../components/business-analysis/AnalysisSettingsSheet.vue';
import BackfillSheet from '../../components/business-analysis/BackfillSheet.vue';
import { CHANNEL_LABELS, monthlyOnlyChannels } from '../../services/business-analysis/summary.js';
import OverviewSection from '../../components/business-analysis/OverviewSection.vue';
import ReturnsSection from '../../components/business-analysis/ReturnsSection.vue';
import CostsSection from '../../components/business-analysis/CostsSection.vue';
import SimulationSection from '../../components/business-analysis/SimulationSection.vue';
import { getMutationCount, storage } from '../../services/merchant.js';
import { todayPeriod } from '../../services/period.js';
import { useBusinessAnalysis } from '../../services/business-analysis/use-business-analysis.js';

const tabs = [
  { value: 'overview', label: '经营概览' },
  { value: 'returns', label: '收益对比' },
  { value: 'costs', label: '成本费用' },
  { value: 'simulation', label: '模拟测算' }
];
const activeTab = ref('overview');
const textSizeKey = 'business-analysis-text-size';
const largeText = ref(storage.getItem(textSizeKey) === 'large');

function toggleTextSize() {
  largeText.value = !largeText.value;
  if (!storage.setItem(textSizeKey, largeText.value ? 'large' : 'standard')) {
    uni.showToast({ title: '字号仅本次生效', icon: 'none' });
  }
}

const {
  today, facts, loading, error, monthLoading, monthError, configError,
  filters, availableYears, currentYear, currentMonth, selectedYears, returnsRows, returnsChart,
  pairOptions, activePair, decomposition, overview, costsView, simulationView,
  load, ensureOverviewMonth, saveCost, saveSettings, setOwnerCost, setMarginBps, setPeriod,
  toggleYear, selectPair, changeOverviewMonth, returnCurrentMonth, invalidate
} = useBusinessAnalysis();

const returnsSettings = ref(null);
const backfill = ref(null);
function openBackfill({ month, channel }) {
  const key = Object.keys(CHANNEL_LABELS).find(name => CHANNEL_LABELS[name] === channel);
  const source = facts.value?.monthly[month]?.[key];
  if (!source || !key) return;
  backfill.value = { month, channel: key, label: channel, originalPeople: Number(source.people),
    originalCents: Math.round(source.amount * 100) };
}
function finishBackfill() {
  backfill.value = null;
  refresh({ force: true });
}

let lastMutation = -1;
let lastDate = '';

function refresh({ force = false } = {}) {
  lastMutation = getMutationCount();
  lastDate = todayPeriod();
  if (force) invalidate();
  return load();
}

function setOverviewMode(mode) {
  filters.overview.mode = mode;
}
function setReturnsMode(mode) {
  filters.returns.currentMode = mode;
}
function retryMonth() {
  ensureOverviewMonth(filters.overview.month);
}
const costCategory = ref('');
function openCosts(category) {
  const month = filters.overview.month;
  Object.assign(filters.costs, { periodType: 'month', month, year: month.slice(0, 4) });
  selectTab('costs');
  costCategory.value = category;
}
function selectTab(tab) {
  costCategory.value = '';
  if (activeTab.value === tab) return;
  activeTab.value = tab;
  if (typeof uni.pageScrollTo === 'function') uni.pageScrollTo({ scrollTop: 0, duration: 0 });
}

onShow(() => {
  const date = todayPeriod();
  const mutation = getMutationCount();
  if (facts.value && date === lastDate && mutation === lastMutation) return;
  refresh();
});
onPullDownRefresh(async () => {
  try {
    await refresh({ force: true });
  } finally {
    uni.stopPullDownRefresh();
  }
});
</script>

<template>
  <view class="business-analysis-page" :class="{ 'analysis-large': largeText }">
    <view v-if="configError" class="config-banner" role="status">
      <text>{{ configError }}</text>
      <text class="config-retry" role="button" @tap="refresh({ force: true })">重试</text>
    </view>

    <view class="analysis-tabs-wrap">
      <view class="analysis-tabs" role="tablist" aria-label="经营分析内容">
        <view v-for="tab in tabs" :key="tab.value" class="analysis-tab"
          :class="{ 'analysis-tab--on': activeTab === tab.value }" role="tab"
          :aria-selected="activeTab === tab.value" @tap="selectTab(tab.value)">{{ tab.label }}</view>
      </view>
    </view>

    <view class="analysis-content">
      <overview-section v-if="activeTab === 'overview'" :data="overview" :today="today" :loading="loading"
        :error="error" :month-loading="monthLoading" :month-error="monthError" :filters="filters.overview"
        :large-text="largeText" @toggle-text-size="toggleTextSize"
        @backfill="openBackfill" :missing-channels="facts ? monthlyOnlyChannels(facts, filters.overview.month) : []"
        :current-month="currentMonth" :earliest-month="overview?.earliestMonth || '2020-01'"
        :settings="facts?.settings || []" :save-settings="saveSettings"
        @update-month="changeOverviewMonth" @update-mode="setOverviewMode" @retry="refresh({ force: true })"
        @retry-month="retryMonth" @costs="openCosts" />

      <returns-section v-else-if="activeTab === 'returns'" :rows="returnsRows" :chart="returnsChart"
        :available-years="availableYears" :selected-years="selectedYears" :current-year="currentYear" :current-month="currentMonth"
        :current-mode="filters.returns.currentMode" :pair-options="pairOptions" :active-pair="activePair"
        :decomposition="decomposition" :loading="loading" :error="error" @settings="returnsSettings = $event" @toggle-year="toggleYear" @backfill="openBackfill"
        @update-mode="setReturnsMode" @select-pair="selectPair" @retry="refresh({ force: true })" />

      <costs-section v-else-if="activeTab === 'costs'" :view="costsView" :initial-category="costCategory" :filters="filters.costs" :today="today"
        :current-month="currentMonth" :current-year="currentYear" :budgets="facts?.budgets || []"
        :actuals="facts?.actuals || []" :loading="loading" :error="error" :config-error="configError"
        :save-cost="saveCost" :set-owner-cost="setOwnerCost" :set-period="setPeriod"
        @retry="refresh({ force: true })" />

      <simulation-section v-else-if="activeTab === 'simulation'" :view="simulationView"
        :filters="filters.simulation" :today="today" :current-month="currentMonth" :current-year="currentYear"
        :loading="loading" :error="error" :set-period="setPeriod" :set-margin-bps="setMarginBps"
        @retry="refresh({ force: true })" />
    </view>

    <analysis-settings-sheet v-if="returnsSettings" :visible="true" :month="returnsSettings.month"
      :initial-scope="returnsSettings.scope" :settings="facts?.settings || []" :save-settings="saveSettings"
      @update:visible="returnsSettings = null" />
    <backfill-sheet v-if="backfill" :source="backfill" :today="today" @close="backfill = null" @saved="finishBackfill" />
    <view class="page-safe-bottom" />
  </view>
</template>

<style scoped lang="scss">
.business-analysis-page {
  --analysis-note: var(--ui-note);
  --analysis-body: var(--ui-body);
  --analysis-label: var(--ui-label);
  --analysis-title: 16px;
  --analysis-heading: var(--ui-title);
  --analysis-amount: 19px;
  --analysis-metric: var(--ui-metric);
  --analysis-profit: 80rpx;
  --analysis-total: 56rpx;
  --analysis-revenue: 44rpx;
  min-height: 100vh; background: var(--app-dash-page-bg, var(--app-bg)); padding-bottom: calc(20rpx + env(safe-area-inset-bottom));
}
.analysis-large {
  --analysis-note: 15px;
  --analysis-body: 16px;
  --analysis-label: 17px;
  --analysis-title: 18px;
  --analysis-heading: 19px;
  --analysis-amount: 21px;
  --analysis-metric: 23px;
  --analysis-profit: 94rpx;
  --analysis-total: 64rpx;
  --analysis-revenue: 48rpx;
}
.analysis-tabs-wrap { position: sticky; top: var(--window-top, 0px); z-index: 30; padding: 14rpx 24rpx 16rpx; background: var(--app-hero-top, #10243a); border-bottom: 1rpx solid rgba(255, 255, 255, .12); }
.analysis-tabs { display: flex; gap: 10rpx; padding: 8rpx; border-radius: 22rpx; background: rgba(255, 255, 255, .12); border: 1rpx solid rgba(255, 255, 255, .18); }
.analysis-tab { flex: 1; min-width: 0; padding: 15rpx 0; border-radius: 14rpx; color: #d2e8e3; font-size: var(--analysis-body); font-weight: 600; text-align: center; white-space: nowrap; }
.analysis-tab--on { background: #fff; color: #0f625a; font-weight: 700; box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, .12); }
.analysis-content { padding-top: 16rpx; }
.config-banner { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin: 12rpx 24rpx 0; padding: 18rpx 22rpx; border-radius: 16rpx; background: var(--app-danger-bg); color: var(--ui-risk); font-size: var(--analysis-body); }
.config-retry { flex-shrink: 0; color: var(--app-link); font-weight: 700; }
.page-safe-bottom { height: 16rpx; }
@media (max-width: 350px) {
  .analysis-tabs-wrap { padding-left: 16rpx; padding-right: 16rpx; }
}
</style>
