<script setup>
import { computed } from 'vue';
import RevenueWaterfallChart from './RevenueWaterfallChart.vue';
import { formatMoneyCents as money, formatSignedMoneyCents as signed } from '../../services/business-analysis/money.js';

const props = defineProps({
  decomposition: { type: Object, required: true }
});

function changeClass(value) {
  return value > 0 ? 'change-up' : value < 0 ? 'change-down' : 'change-flat';
}

const effects = computed(() => {
  const d = props.decomposition;
  const rows = [
    { label: '收款笔数', before: d.baselineN + ' 笔', after: d.currentN + ' 笔', effect: d.countEffect },
    { label: '客单价', before: money(d.baselineTicket), after: money(d.currentTicket), effect: d.ticketEffect }
  ];
  if (d.hasEstimates) {
    rows.push({
      label: '未记录收入估算', before: money(d.baseline.U), after: money(d.current.U),
      effect: d.estimateEffect, estimated: true
    });
  }
  return rows;
});
</script>

<template>
  <view class="breakdown">
    <view class="total">
      <view class="line">
        <text>营业额变化</text>
        <text class="total-value" :class="changeClass(decomposition.revenueDelta)">{{ signed(decomposition.revenueDelta) }}</text>
      </view>
      <text class="amounts">{{ money(decomposition.baseline.S) }} → {{ money(decomposition.current.S) }}</text>
    </view>
    <view v-if="decomposition.hasEstimates" class="recorded">
      <view class="line">
        <text>已记录收款变化</text>
        <text :class="changeClass(decomposition.delta)">{{ signed(decomposition.delta) }}</text>
      </view>
      <text class="amounts">{{ money(decomposition.baselineR) }} → {{ money(decomposition.currentR) }}</text>
    </view>
    <view v-for="row in effects" :key="row.label" class="effect" :class="{ estimated: row.estimated }">
      <view class="line">
        <text>{{ row.label }}</text>
        <text class="effect-value" :class="changeClass(row.effect)">影响 {{ signed(row.effect) }}</text>
      </view>
      <text class="amounts">{{ row.before }} → {{ row.after }}</text>
    </view>
    <revenue-waterfall-chart :baseline-cents="decomposition.baseline.S"
      :count-effect-cents="decomposition.countEffect" :ticket-effect-cents="decomposition.ticketEffect"
      :estimate-effect-cents="decomposition.hasEstimates ? decomposition.estimateEffect : null"
      :current-cents="decomposition.current.S" />
    <text v-if="decomposition.hasEstimates" class="formula">营业额变化 = 已记录收款变化 + 未记录收入估算变化。估算部分不计入笔数和客单价。</text>
    <text class="formula">笔数影响 = 笔数变化 × 上期客单价。客单价影响 = 已记录收款变化 − 笔数影响。计算时使用未取整的客单价。</text>
  </view>
</template>

<style scoped>
.breakdown { margin-top: 18rpx; color: var(--app-text); font-size: var(--analysis-body); line-height: 1.45; font-variant-numeric: tabular-nums; }
.total, .recorded, .effect { padding: 16rpx 18rpx; }
.total { border-radius: var(--ui-radius-sm); background: var(--app-surface); font-size: var(--analysis-label); font-weight: 700; }
.total-value { font-size: var(--analysis-heading); color: var(--app-brand-strong); }
.change-up { color: var(--ui-up); }
.change-down { color: var(--ui-down); }
.change-flat { color: var(--app-text-muted-2); }
.recorded { font-weight: 600; }
.effect { border-top: 1rpx solid var(--app-border-light); }
.effect-value { font-weight: 600; }
.estimated { border-top: 0; border-radius: 14rpx; background: var(--app-warn-bg); color: var(--app-warn-text); }
.line { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4rpx 12rpx; }
.amounts, .formula { display: block; margin-top: 6rpx; color: var(--app-text-muted); font-size: var(--analysis-body); font-weight: 400; overflow-wrap: anywhere; }
.estimated .amounts { color: inherit; }
.formula { color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.55; }
</style>
