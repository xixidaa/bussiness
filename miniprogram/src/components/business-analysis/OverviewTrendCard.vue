<script setup>
import { computed, ref, watch } from 'vue';
import ReceiptChart from '../ReceiptChart.vue';
import { formatMoneyCents } from '../../services/business-analysis/money.js';
import { revenueLabel } from '../../services/business-analysis/metric-details.js';
import { summarizeTrendPoints } from '../../services/business-analysis/overview-view.js';

const props = defineProps({
  trend: { type: Object, required: true },
  month: { type: String, default: '' },
  mode: { type: String, default: '' }
});
const emit = defineEmits(['open-metric']);
const metric = ref('revenue');
const selectedIndex = ref(-1);
const metricOptions = [
  { value: 'revenue', label: '收款' },
  { value: 'profit', label: '毛利' }
];
const activePoints = computed(() => metric.value === 'revenue'
  ? props.trend?.revenuePoints || []
  : props.trend?.profitPoints || []);
const stats = computed(() => summarizeTrendPoints(activePoints.value));
const series = computed(() => [{
  key: metric.value,
  label: metric.value === 'revenue' ? '已记录收款' : '商品毛利估算',
  color: metric.value === 'revenue' ? '#0f766e' : '#b45309',
  points: activePoints.value
}]);
const subtitle = computed(() => `按日 · ${metric.value === 'revenue' ? '已记录收款' : '商品毛利估算'}`);
const highlightLabel = computed(() => stats.value.hasData
  ? `${stats.value.peakShortLabel} 峰值 ${stats.value.peakText}`
  : '');
const selectedDay = computed(() => selectedIndex.value >= 0 ? props.trend?.days?.[selectedIndex.value] : null);
const trendDetail = computed(() => {
  const day = selectedDay.value;
  if (!day) return '';
  if (!day.hasData) return `${day.label}暂无日明细`;
  return `${day.label}：已记录 ${formatMoneyCents(day.R)}，${revenueLabel(day)} ${formatMoneyCents(day.S)}，商品毛利 ${formatMoneyCents(day.G)}`;
});
const emptyText = computed(() => metric.value === 'revenue'
  ? '所选月份暂无日明细，无法绘制日曲线。'
  : '所选月份暂无商品毛利估算，可切换收款查看。');

function setMetric(value) {
  if (metric.value === value) return;
  metric.value = value;
  selectedIndex.value = -1;
}

watch(() => [props.month, props.mode], () => {
  metric.value = 'revenue';
  selectedIndex.value = -1;
});
</script>

<template>
  <view class="trend-card">
    <view class="card-head">
      <view class="trend-heading">
        <text class="card-title">经营走势</text>
        <text class="info" role="button" aria-label="经营走势计算口径" @tap="emit('open-metric', '')">i</text>
        <text class="card-sub">{{ subtitle }}</text>
      </view>
      <view class="trend-switch" role="group" aria-label="走势指标">
        <text v-for="option in metricOptions" :key="option.value" class="switch-option"
          :class="{ 'switch-option--on': metric === option.value }" role="button"
          :aria-pressed="metric === option.value" @tap="setMetric(option.value)">{{ option.label }}</text>
      </view>
    </view>

    <template v-if="stats.hasData">
      <view class="chart-area">
        <receipt-chart :label-font-size="14" :labels="trend.labels" :series="series" :selected-index="selectedIndex"
          :area="metric === 'revenue'" :average-value="stats.averageValue"
          :highlight-index="stats.peakIndex" :highlight-label="highlightLabel"
          :selectable="true" @select="selectedIndex = $event" />
      </view>
      <view v-if="trendDetail" class="trend-detail">{{ trendDetail }}</view>
      <view v-else class="trend-hint">点击数据点查看当日数值</view>
      <view class="trend-foot">
        <view class="trend-stat"><text>日均</text><text class="stat-value">{{ stats.averageText }}</text></view>
        <view class="trend-stat"><text>峰值</text><text class="stat-value">{{ stats.peakLabel }} · {{ stats.peakText }}</text></view>
      </view>
      <view v-if="trend.incomplete" class="inline-warn">
        部分渠道仅有月汇总（{{ trend.monthlyOnlyChannels.join('、') }}），未计入日曲线。
      </view>
    </template>
    <view v-else class="empty-inline">{{ emptyText }}</view>
  </view>
</template>

<style scoped lang="scss">
.trend-card { margin-top: var(--ui-gap); padding: 30rpx 32rpx 24rpx; border: 1rpx solid var(--app-border); border-radius: 40rpx; background: var(--app-card); box-shadow: 0 8rpx 24rpx rgba(15, 53, 48, .06); }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16rpx; }
.trend-heading { flex: 1; min-width: 0; }
.card-title { display: inline; color: var(--app-text); font-size: var(--analysis-title); font-weight: 700; line-height: 1.3; }
.info { display: inline-flex; align-items: center; justify-content: center; width: 19px; height: 19px; margin-left: 6rpx; border: 1rpx solid var(--app-border-soft-2); border-radius: 50%; color: var(--app-text-muted); font-size: 15px; font-style: normal; font-weight: 700; line-height: 1; vertical-align: 2rpx; }
.card-sub { display: block; margin-top: 8rpx; color: var(--ui-explain); font-size: var(--analysis-note); line-height: 1.4; }
.trend-switch { display: inline-flex; flex-shrink: 0; gap: 4rpx; padding: 4rpx; border-radius: 18rpx; background: var(--app-surface-2); }
.switch-option { padding: 8rpx 20rpx; border-radius: 14rpx; color: var(--app-text-2); font-size: var(--analysis-note); white-space: nowrap; }
.switch-option--on { background: var(--app-card); color: var(--app-brand-strong); font-weight: 700; box-shadow: 0 2rpx 8rpx rgba(20, 73, 65, .12); }
.chart-area { margin-top: 12rpx; }
.trend-detail { margin-top: 10rpx; padding: 14rpx 18rpx; border-radius: 14rpx; background: var(--app-surface); color: var(--app-text); font-size: var(--analysis-body); line-height: 1.5; }
.trend-hint { margin-top: 10rpx; color: var(--ui-explain); font-size: var(--analysis-note); line-height: 1.4; text-align: center; }
.trend-foot { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-top: 10rpx; padding-top: 16rpx; border-top: 1rpx solid var(--app-border-light); }
.trend-stat { display: flex; align-items: baseline; gap: 8rpx; color: var(--app-text-muted); font-size: var(--analysis-note); }
.stat-value { color: var(--app-text-2); font-size: var(--analysis-body); font-weight: 700; font-variant-numeric: tabular-nums; }
.inline-warn { margin-top: 16rpx; padding: 16rpx 18rpx; border-radius: 14rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-note); line-height: 1.5; }
.empty-inline { padding: 48rpx 0 28rpx; color: var(--app-text-muted); font-size: var(--analysis-body); line-height: 1.5; text-align: center; }
@media (max-width: 360px) {
  .trend-card { padding-left: 24rpx; padding-right: 24rpx; }
  .switch-option { padding-left: 14rpx; padding-right: 14rpx; }
}
</style>
