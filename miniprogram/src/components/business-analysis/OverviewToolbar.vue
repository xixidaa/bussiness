<script setup>
import { computed, ref } from 'vue';
import ReceiptPeriodPicker from '../ReceiptPeriodPicker.vue';
import { shiftMonth } from '../../services/business-analysis/settings.js';

const props = defineProps({
  largeText: Boolean,
  month: { type: String, required: true },
  today: { type: String, required: true },
  earliestMonth: { type: String, default: '2020-01' },
  currentMonth: { type: String, required: true },
  mode: { type: String, default: 'cumulative' },
  isCurrent: Boolean,
  cutoffText: { type: String, default: '' }
});
const emit = defineEmits(['toggle-text-size', 'update-month', 'update-mode', 'return-current', 'open-settings', 'open-costs']);
const pickerRef = ref(null);
const modeOptions = [
  { value: 'cumulative', label: '累计测算' },
  { value: 'forecast', label: '全月预测' }
];
const canPrev = computed(() => props.month > props.earliestMonth);
const canNext = computed(() => props.month < props.currentMonth);
const periodText = computed(() => {
  const [year, month] = props.month.split('-');
  return `${year}年${Number(month)}月`;
});

function previousMonth() {
  if (canPrev.value) emit('update-month', shiftMonth(props.month, -1));
}
function nextMonth() {
  if (canNext.value) emit('update-month', shiftMonth(props.month, 1));
}
function openPicker() {
  pickerRef.value?.open();
}
function setMode(mode) {
  if (props.isCurrent) emit('update-mode', mode);
}
</script>

<template>
  <view class="overview-toolbar">
    <view class="toolbar-row" :class="{ 'toolbar-row--large': largeText }">
      <view class="period-control">
        <view class="period-btn" :class="{ 'period-btn--disabled': !canPrev }" role="button" aria-label="上一个月" @tap="previousMonth">‹</view>
        <view class="period-label" role="button" @tap="openPicker">{{ periodText }} <text class="period-caret">▾</text></view>
        <view class="period-btn" :class="{ 'period-btn--disabled': !canNext }" role="button" aria-label="下一个月" @tap="nextMonth">›</view>
      </view>
      <view v-if="isCurrent" class="mode-control" role="group" aria-label="统计口径">
        <text v-for="option in modeOptions" :key="option.value" class="mode-option"
          :class="{ 'mode-option--on': mode === option.value }" role="button"
          :aria-pressed="mode === option.value" @tap="setMode(option.value)">{{ option.label }}</text>
      </view>
      <text v-else class="mode-static">完整月份</text>
    </view>
    <view class="toolbar-sub">
      <text class="cutoff">{{ cutoffText }}</text>
      <view class="toolbar-links">
        <text v-if="!isCurrent" class="reset-link" role="button" @tap="$emit('return-current')">返回当前月</text>
        <text class="link" role="button" @tap="$emit('toggle-text-size')">{{ largeText ? '标准版' : '大字版' }}</text>
        <text class="dot">·</text>
        <text class="link" role="button" @tap="$emit('open-settings')">分析设置</text>
        <text class="dot">·</text>
        <text class="link" role="button" @tap="$emit('open-costs', '')">费用配置</text>
      </view>
    </view>
    <receipt-period-picker ref="pickerRef" :model-value="month" :today="today" :earliest="earliestMonth"
      precision="month" title="选择月份" :trigger="false" @update:model-value="$emit('update-month', $event)" />
  </view>
</template>

<style scoped lang="scss">
.overview-toolbar { padding: 18rpx 20rpx 14rpx; border: 1rpx solid var(--app-border); border-radius: 32rpx; background: var(--app-card); box-shadow: 0 8rpx 24rpx rgba(15, 53, 48, .06); }
.toolbar-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12rpx; min-height: 64rpx; }
.toolbar-row--large .period-control { flex-basis: 100%; }
.period-control { display: flex; justify-content: space-between; align-items: center; gap: 4rpx; flex: 1 0 auto; min-width: 0; }
.period-btn { display: flex; align-items: center; justify-content: center; flex: 0 0 50rpx; width: 50rpx; height: 50rpx; border-radius: 14rpx; background: var(--app-surface-2); color: var(--app-text); font-size: 19px; line-height: 1; }
.period-btn--disabled { opacity: .35; }
.period-label { min-width: 158rpx; padding: 0 4rpx; text-align: center; color: var(--app-text); font-size: var(--analysis-label); font-weight: 700; white-space: nowrap; }
.period-caret { color: var(--app-text-muted); font-size: var(--analysis-note); }
.mode-control { display: flex; align-items: center; flex: 1 0 9em; font-size: var(--analysis-body); min-width: 0; gap: 2rpx; padding: 4rpx; border-radius: 16rpx; background: var(--app-surface-2); }
.mode-option { flex: 1; min-width: 0; padding: 11rpx 0; border-radius: 12rpx; color: var(--app-text-2); font-size: var(--analysis-body); text-align: center; white-space: nowrap; }
.mode-option--on { background: var(--app-card); color: var(--app-brand-strong); font-weight: 700; box-shadow: 0 2rpx 8rpx rgba(20, 73, 65, .12); }
.mode-static { text-align: center; flex-shrink: 0; padding: 10rpx 16rpx; border-radius: 12rpx; background: var(--app-surface-2); color: var(--app-text-muted); font-size: var(--analysis-body); }
.toolbar-sub { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10rpx; margin-top: 10rpx; padding: 12rpx 4rpx 0; border-top: 1rpx dashed var(--app-border-light); }
.cutoff { flex-shrink: 0; color: var(--app-text-muted); font-size: var(--analysis-note); line-height: 1.4; }
.toolbar-links { margin-left: auto; display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 10rpx; min-width: 0; }
.link, .reset-link { padding: 6rpx 2rpx; color: var(--app-link); font-size: var(--analysis-note); font-weight: 600; white-space: nowrap; }
.reset-link { margin-right: 6rpx; color: var(--app-text-2); }
.dot { color: var(--app-border-soft-2); font-size: var(--analysis-note); }
@media (max-width: 360px) {
  .overview-toolbar { padding-left: 14rpx; padding-right: 14rpx; }
  .period-label { min-width: 132rpx; }
  .toolbar-sub { gap: 6rpx; }
}
</style>
