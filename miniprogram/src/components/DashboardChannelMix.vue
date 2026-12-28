<script setup>
import ReceiptSelectPicker from './ReceiptSelectPicker.vue';
import { formatMoney } from '../services/period.js';
import { changeText, shareText } from '../services/reports.js';

const props = defineProps({
  data: { type: Object, required: true },
  annual: { type: Boolean, default: false },
  year: { type: String, default: '' },
  choices: { type: Array, default: () => [] },
  monthComparison: { type: Object, default: null }
});
const emit = defineEmits(['update:year']);

function shareOf(row) {
  if (props.annual) return row.percent != null ? row.percent + '%' : '—';
  if (!props.data.total || !(row.value > 0)) return '—';
  return shareText(row.value / props.data.total * 100);
}

function barStyle(row) {
  const ratio = props.data.total > 0 && row.value > 0 ? row.value / props.data.total : 0;
  return { width: (ratio * 100).toFixed(2) + '%', backgroundColor: row.color };
}

function rowValueText(row) {
  if (row.status === 'incomplete') return '缺少日明细';
  if (row.status === 'missing') return '未录入';
  return formatMoney(row.value);
}

function deltaText(row) {
  if (props.annual) {
    if (!row.hasData || row.yoy == null) return '同比暂无可比数据';
    return '同比 ' + changeText(row.yoy);
  }
  return row.change || '';
}

function deltaClass(row) {
  const percent = props.annual ? row.yoy : row.changePercent;
  if (percent == null || percent === 0) return 'delta-muted';
  return percent > 0 ? 'delta-up' : 'delta-down';
}
</script>

<template>
  <view class="panel mix-panel">
    <view class="mix-head">
      <text class="sec-title">渠道结构</text>
      <view v-if="annual" class="mix-year">
        <receipt-select-picker :model-value="year" :options="choices" title="选择年份"
          @update:model-value="emit('update:year', $event)" />
      </view>
      <text v-else class="mix-caption muted">较上月同期对比</text>
    </view>

    <view v-if="data.hasFallback" class="mix-fallback receipt-hint">上年同期缺少日明细的渠道，改与上年全年比较</view>

    <template v-if="data.total > 0 || annual">
      <view v-if="data.total > 0" class="stack-bar" aria-label="渠道金额占比">
        <view v-for="row in data.rows" :key="row.key" :style="barStyle(row)" />
      </view>
      <view class="mix-grid">
        <view v-for="row in data.rows" :key="row.key" class="mix-cell">
          <view class="cell-head">
            <view class="cell-name">
              <text class="dot" :style="{ backgroundColor: row.color }" />
              <text>{{ row.label }}</text>
            </view>
            <text class="cell-pct">{{ shareOf(row) }}</text>
          </view>
          <text class="cell-amount">{{ rowValueText(row) }}</text>
          <text class="cell-delta" :class="deltaClass(row)">{{ deltaText(row) }}</text>
        </view>
      </view>
    </template>
    <view v-else class="mix-empty muted">所选范围暂无渠道数据</view>
  </view>
</template>

<style scoped>
.mix-panel { padding: 24rpx; }
.mix-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.sec-title { color: var(--app-text); font-size: var(--ui-title); font-weight: var(--ui-weight-bold); }
.mix-caption { font-size: 24rpx; }
.mix-year { width: 196rpx; }
.mix-fallback { margin-top: 12rpx; font-size: 25rpx; }
.stack-bar { display: flex; height: 22rpx; margin: 22rpx 0 20rpx; border-radius: 11rpx; overflow: hidden; gap: 4rpx; background: var(--app-surface-3); }
.stack-bar > view { flex-shrink: 0; height: 100%; }
.mix-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16rpx; }
.mix-cell { min-width: 0; padding: 18rpx; border-radius: 18rpx; background: var(--app-surface); border: 1rpx solid var(--app-border-light); }
.cell-head { display: flex; align-items: center; justify-content: space-between; gap: 8rpx; }
.cell-name { display: flex; align-items: center; gap: 8rpx; color: var(--app-text); font-size: 28rpx; font-weight: 600; }
.dot { width: 14rpx; height: 14rpx; border-radius: 50%; flex-shrink: 0; }
.cell-pct { color: var(--app-brand-strong); font-size: 30rpx; font-weight: 700; font-variant-numeric: tabular-nums; }
.cell-amount { display: block; margin-top: 10rpx; color: var(--app-text); font-size: 32rpx; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.cell-delta { display: block; margin-top: 6rpx; font-size: 24rpx; line-height: 1.4; overflow-wrap: anywhere; }
.delta-up { color: var(--ui-up); }
.delta-down { color: var(--ui-down); }
.delta-muted { color: var(--app-text-muted); }
.mix-empty { margin-top: 20rpx; padding: 24rpx 0 8rpx; font-size: 28rpx; text-align: center; }
</style>
