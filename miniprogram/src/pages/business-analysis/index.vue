<script setup>
import { getCurrentInstance, onUnmounted, reactive } from 'vue';
import { onPullDownRefresh, onReady, onShow } from '@dcloudio/uni-app';
import OverviewSection from '../../components/business-analysis/OverviewSection.vue';
import ReturnsSection from '../../components/business-analysis/ReturnsSection.vue';
import CostsSection from '../../components/business-analysis/CostsSection.vue';
import SimulationSection from '../../components/business-analysis/SimulationSection.vue';
import { getMutationCount } from '../../services/merchant.js';
import { todayPeriod } from '../../services/period.js';
import { useBusinessAnalysis } from '../../services/business-analysis/use-business-analysis.js';

const instance = getCurrentInstance()?.proxy;
const {
  today, facts, loading, error, monthLoading, monthError, configError,
  filters, availableYears, currentYear, currentMonth, selectedYears, returnsRows, returnsChart,
  pairOptions, activePair, decomposition, overview, costsView, simulationView,
  load, ensureOverviewMonth, saveCost, saveSettings, setOwnerCost, setMarginBps, setPeriod,
  toggleYear, selectPair, changeOverviewMonth, returnCurrentMonth, invalidate
} = useBusinessAnalysis();

const visible = reactive({ overview: true, returns: false, costs: false, simulation: false });
const observers = [];
let lastMutation = -1;
let lastDate = '';

function setupObservers() {
  if (typeof uni.createIntersectionObserver !== 'function') {
    visible.returns = true;
    visible.costs = true;
    visible.simulation = true;
    return;
  }
  for (const key of ['returns', 'costs', 'simulation']) {
    try {
      const observer = uni.createIntersectionObserver(instance, { observeAll: false });
      observer.relativeToViewport({ bottom: 500 }).observe(`#section-${key}`, (result) => {
        if (result.intersectionRatio > 0) visible[key] = true;
      });
      observers.push(observer);
    } catch (failure) {
      console.error('初始化分析分区观察器失败', key, failure);
      visible[key] = true;
    }
  }
}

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

onReady(() => {
  setupObservers();
});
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
onUnmounted(() => {
  for (const observer of observers) {
    try { observer.disconnect(); } catch (failure) { /* 页面已销毁 */ }
  }
});
</script>

<template>
  <view class="business-analysis-page">
    <view v-if="configError" class="config-banner" role="status">
      <text>{{ configError }}</text>
      <text class="config-retry" role="button" @tap="refresh({ force: true })">重试</text>
    </view>

    <view id="section-overview" class="analysis-anchor">
      <overview-section v-if="visible.overview" :data="overview" :today="today" :loading="loading" :error="error"
        :month-loading="monthLoading" :month-error="monthError" :filters="filters.overview"
        :current-month="currentMonth" :earliest-month="overview?.earliestMonth || '2020-01'"
        :settings="facts?.settings || []" :save-settings="saveSettings"
        @update-month="changeOverviewMonth" @update-mode="setOverviewMode" @retry="refresh({ force: true })"
        @retry-month="retryMonth" />
    </view>

    <view id="section-returns" class="analysis-anchor">
      <returns-section v-if="visible.returns" :rows="returnsRows" :chart="returnsChart"
        :available-years="availableYears" :selected-years="selectedYears" :current-year="currentYear"
        :current-mode="filters.returns.currentMode" :pair-options="pairOptions" :active-pair="activePair"
        :decomposition="decomposition" :loading="loading" :error="error" @toggle-year="toggleYear"
        @update-mode="setReturnsMode" @select-pair="selectPair" @retry="refresh({ force: true })" />
      <view v-else class="section-placeholder">继续向下查看收益对比</view>
    </view>

    <view id="section-costs" class="analysis-anchor">
      <costs-section v-if="visible.costs" :view="costsView" :filters="filters.costs" :today="today"
        :current-month="currentMonth" :current-year="currentYear" :budgets="facts?.budgets || []"
        :actuals="facts?.actuals || []" :loading="loading" :error="error" :config-error="configError"
        :save-cost="saveCost" :set-owner-cost="setOwnerCost" :set-period="setPeriod"
        @retry="refresh({ force: true })" />
      <view v-else class="section-placeholder">继续向下查看成本费用</view>
    </view>

    <view id="section-simulation" class="analysis-anchor">
      <simulation-section v-if="visible.simulation" :view="simulationView" :filters="filters.simulation"
        :today="today" :current-month="currentMonth" :current-year="currentYear" :loading="loading"
        :error="error" :set-period="setPeriod" :set-margin-bps="setMarginBps"
        @retry="refresh({ force: true })" />
      <view v-else class="section-placeholder">继续向下查看模拟测算</view>
    </view>

    <view class="page-safe-bottom" />
  </view>
</template>

<style scoped lang="scss">
.business-analysis-page { min-height: 100vh; background: var(--app-dash-page-bg, var(--app-bg)); padding-top: 8rpx; padding-bottom: calc(20rpx + env(safe-area-inset-bottom)); }
.analysis-anchor { min-height: 80rpx; }
.section-placeholder { margin: 0 24rpx 24rpx; padding: 34rpx 24rpx; border: 1rpx dashed var(--app-border); border-radius: 22rpx; background: var(--app-card); color: var(--app-text-muted); font-size: 25rpx; text-align: center; }
.config-banner { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin: 12rpx 24rpx 0; padding: 18rpx 22rpx; border-radius: 16rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: 25rpx; }
.config-retry { flex-shrink: 0; color: var(--app-link); font-weight: 700; }
.page-safe-bottom { height: 16rpx; }
</style>
