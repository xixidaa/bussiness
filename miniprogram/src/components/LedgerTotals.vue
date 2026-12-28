<script setup>
import { formatMoney } from '../services/period.js';

defineProps({
  amount: { type: Number, required: true },
  profit: { type: Object, required: true },
  month: { type: Boolean, default: false }
});
</script>

<template>
  <view class="ledger-totals">
    <view class="total-cell">
      <text>{{ month ? '整月收款' : '收款金额' }}</text>
      <text class="total-value">{{ formatMoney(amount) }}</text>
    </view>
    <view class="total-cell total-profit">
      <view class="profit-label">
        <text>{{ month ? '整月毛利' : '合计毛利' }}</text>
        <text v-if="profit.profitPartial" class="partial">部分已录</text>
      </view>
      <text class="total-value" :class="{ missing: profit.profitCents == null, loss: profit.profitCents < 0 }">
        {{ profit.profitCents == null ? '—' : formatMoney(profit.profitCents / 100) }}
      </text>
    </view>
  </view>
</template>

<style scoped>
.ledger-totals { display: flex; flex-wrap: wrap; gap: 12rpx 24rpx; font-size: 25rpx; color: var(--app-text-3); }
.total-cell { flex: 1 0 auto; max-width: 100%; display: flex; flex-direction: column; justify-content: space-between; gap: 6rpx; }
.total-profit { align-items: flex-end; text-align: right; }
.profit-label { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8rpx; }
.partial { padding: 2rpx 8rpx; border-radius: 6rpx; font-size: 22rpx; background: var(--app-warn-bg); color: var(--app-warn-text); }
.total-value { max-width: 100%; overflow-wrap: anywhere; color: var(--app-text-green); font-size: 32rpx; font-weight: 700; font-variant-numeric: tabular-nums; }
.total-value.loss { color: var(--ui-risk); }
.missing { color: var(--app-text-muted); }
</style>
