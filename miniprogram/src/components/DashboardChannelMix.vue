<script setup>
import ReceiptChart from './ReceiptChart.vue';
import ReceiptSelectPicker from './ReceiptSelectPicker.vue';
import { formatMoney } from '../services/period.js';
import { shareText } from '../services/reports.js';

const props = defineProps({
  data: { type: Object, required: true },
  annual: { type: Boolean, default: false },
  year: { type: String, default: '' },
  choices: { type: Array, default: () => [] },
  monthComparison: { type: Object, default: null }
});
const emit = defineEmits(['update:year']);

function comparisonClass(percent) {
  if (percent == null) return 'receipt-hint';
  if (percent === 0) return 'muted';
  return percent > 0 ? 'yoy-up' : 'yoy-down';
}

function formatYoY({ yoy, status, previousStatus }) {
  if (yoy === null) {
    return status !== 'incomplete' && previousStatus === 'incomplete'
      ? '暂无可比数据 · 上年截止月仅有月汇总'
      : '暂无可比数据';
  }
  if (yoy === 0) return '同比持平 0.0%';
  return `同比${yoy > 0 ? '增长' : '下降'} ${Math.abs(yoy).toFixed(1)}%`;
}
</script>

<template>
  <view class="panel chart-panel">
    <view class="chart-heading">
      <text class="section-title">渠道分析</text>
      <view v-if="annual" class="mix-year">
        <receipt-select-picker :model-value="year" :options="choices" title="选择年份"
          @update:model-value="emit('update:year', $event)" />
      </view>
    </view>
    <view class="mix-note muted">{{ data.range }}{{ annual ? ' · 对比上一年同渠道收款' : '' }}</view>
    <view v-if="data.hasFallback" class="mix-note receipt-hint">上年同期缺少日明细的渠道，改与上年全年比较。</view>
    <view v-if="data.total > 0 || annual" class="mix-layout" :class="{ 'mix-layout--annual': annual }">
      <view v-if="data.total > 0" class="mix-chart"><receipt-chart mode="share" :slices="data.rows" /></view>
      <view class="mix-rows">
        <view v-for="row in data.rows" :key="row.key" class="mix-row">
          <view class="legend-item">
            <view class="legend-mark" :style="{ backgroundColor: row.color }" /><text>{{ row.label }}</text>
          </view>
          <view class="mix-value">
            <view class="mix-numbers">
              <text :class="{ 'receipt-hint': row.status === 'incomplete' }">{{ row.status === 'incomplete' ? '本期缺少日明细' : row.status === 'missing' ? '未录入' : formatMoney(row.value) }}</text>
              <text v-if="data.total > 0 && row.value > 0" class="muted">{{ shareText(row.value / data.total * 100) }}</text>
            </view>
            <text v-if="annual && row.hasData && row.previousValue !== null" class="yoy muted">
              {{ row.previousLabel }} · {{ formatMoney(row.previousValue) }}
            </text>
            <text v-if="annual && row.hasData" class="yoy" :class="comparisonClass(row.yoy)">
              {{ formatYoY(row) }}
            </text>
            <text v-if="!annual && (row.previousValue > 0 || (props.monthComparison && row.value > 0))" class="yoy"
              :class="row.previousStatus === 'error' ? 'error' : comparisonClass(row.changePercent)">{{ row.change }}</text>
          </view>
        </view>
      </view>
    </view>
    <view v-else class="chart-empty muted">所选范围暂无渠道数据</view>
  </view>
</template>

<style scoped lang="scss">
.mix-year { min-width: 164rpx; }
.section-title { font-size: 31rpx; font-weight: 700; }
.chart-heading { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--receipt-control-gap); }
.legend-item { display: flex; align-items: center; gap: 8rpx; white-space: nowrap; font-size: 23rpx; }
.legend-mark { flex: 0 0 13rpx; width: 13rpx; height: 13rpx; border-radius: 50%; }
.mix-layout { display: flex; align-items: center; gap: 14rpx; margin-top: 7rpx; }
.mix-chart { flex: 0 0 185rpx; }
.mix-rows { flex: 1; min-width: 0; }
.mix-row { display: flex; justify-content: space-between; align-items: center; gap: 10rpx; padding: 9rpx 0; }
.mix-value { min-width: 0; font-size: 23rpx; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
.mix-note { margin-top: 12rpx; font-size: 23rpx; line-height: 1.5; }
.mix-numbers { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 2rpx 10rpx; }
.mix-numbers .muted { min-width: 61rpx; }
.mix-layout--annual { flex-wrap: wrap; }
.mix-layout--annual .mix-rows { min-width: min(100%, 310rpx); }
.yoy { display: block; margin-top: 3rpx; font-size: 21rpx; }
.yoy-up { color: var(--app-danger); }
.yoy-down { color: var(--app-success); }
</style>
