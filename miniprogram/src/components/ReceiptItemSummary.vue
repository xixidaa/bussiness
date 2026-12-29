<script setup>
import { computed } from 'vue';
import { formatMoney } from '../services/period.js';
import { profitRate } from '../services/receipt-profit.js';
import CategoryIcon from './CategoryIcon.vue';

const props = defineProps({ item: { type: Object, required: true } });
const time = computed(() => new Date(props.item.createdAt).toTimeString().slice(0, 5));
const rate = computed(() => profitRate(props.item.profitCents, props.item.amountCents));
</script>

<template>
  <view class="item-line">
    <view class="item-grid">
      <text class="item-amount">{{ formatMoney(item.amountCents / 100) }}</text>
      <view class="item-profit-wrap">
        <text v-if="item.profitCents == null" class="item-right receipt-hint item-missing">毛利未填</text>
        <text v-else class="item-right item-amount item-profit" :class="{ 'item-loss': item.profitCents < 0 }">
          <text class="profit-label">毛利 </text>{{ formatMoney(item.profitCents / 100) }}
        </text>
        <view v-if="item.categoryName" class="item-category">
          <CategoryIcon :icon-key="item.categoryIconKey || 'other'" size="24rpx" />
          <text>{{ item.categoryName }}</text>
        </view>
      </view>
      <text class="muted">{{ time }}</text>
      <text class="item-right muted">毛利率 {{ rate }}</text>
      <text v-if="item.productName" class="item-product">{{ item.productName }}</text>
    </view>
    <wd-icon name="arrow-left" size="26rpx" color="var(--app-text-muted)" />
  </view>
</template>

<style scoped>
.item-line { display: flex; align-items: center; gap: 12rpx; padding: 16rpx 0; }
.item-grid {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(190rpx, max-content) minmax(0, 1fr);
  align-items: baseline;
  gap: 4rpx 24rpx;
  font-size: 24rpx;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.item-amount { color: var(--app-text); font-size: 32rpx; font-weight: 700; }
.item-right { text-align: left; }
.item-profit { color: var(--app-text-green); }
.item-loss { color: var(--app-danger); }
.profit-label { font-size: 24rpx; font-weight: 500; }
.item-missing { font-size: 26rpx; font-weight: 600; }
.item-profit-wrap { display: flex; align-items: center; flex-wrap: wrap; gap: 4rpx 12rpx; min-width: 0; }
.item-product { grid-column: 1 / -1; margin-top: 4rpx; color: var(--app-text-2); }
.item-category { display: inline-flex; align-items: center; gap: 4rpx; padding: 2rpx 10rpx 2rpx 6rpx; border-radius: 8rpx; background: var(--app-brand-bg); color: var(--app-brand-strong); font-size: 24rpx; font-weight: 600; line-height: 1.25; white-space: nowrap; }
</style>
