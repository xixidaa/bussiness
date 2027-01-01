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
    <view class="item-r-grid">
      <view class="item-payment">
        <text class="item-amt">{{ formatMoney(item.amountCents / 100) }}</text>
        <text class="item-time">{{ time }}</text>
      </view>
      <view class="item-margin">
        <text v-if="item.profitCents == null" class="receipt-hint item-missing">毛利未填</text>
        <view v-else class="item-profit-line">
          <text class="profit-label">毛利</text>
          <text class="item-profit" :class="{ 'item-loss': item.profitCents < 0 }">{{ formatMoney(item.profitCents / 100) }}</text>
        </view>
        <text class="item-rate">毛利率 {{ rate }}</text>
      </view>
      <view v-if="item.categoryName" class="item-cat-wrap">
        <view class="item-cat">
          <CategoryIcon :icon-key="item.categoryIconKey || 'other'" size="36rpx" />
          <text class="item-cat-name">{{ item.categoryName }}</text>
        </view>
      </view>
    </view>
    <text v-if="item.productName" class="item-prod">{{ item.productName }}</text>
  </view>
</template>

<style scoped>
.item-line { padding: 16rpx 0; overflow-wrap: anywhere; }
.item-r-grid {
  display: grid; grid-template-columns: 184rpx minmax(0, 1fr) 176rpx; align-items: center; column-gap: 16rpx;
  font-size: 24rpx; line-height: 1.2; font-variant-numeric: tabular-nums;
}
.item-amt { display: block; color: var(--app-text); font-size: 40rpx; font-weight: 800; }
.item-time, .item-rate { display: block; margin-top: 8rpx; color: var(--app-text-muted); }
.item-profit-line { display: flex; align-items: baseline; gap: 10rpx; }
.profit-label { flex: none; color: var(--app-text-muted); }
.item-profit { min-width: 0; color: var(--app-text-green); font-size: 33rpx; font-weight: 800; }
.item-loss { color: var(--app-danger); }
.item-missing { display: block; font-size: 26rpx; font-weight: 700; }
.item-cat-wrap { display: flex; justify-content: flex-end; align-items: center; }
.item-cat {
  box-sizing: border-box; width: 176rpx; height: 64rpx; padding: 0 10rpx; border-radius: 18rpx;
  background: var(--app-brand-bg); color: var(--app-brand-strong); display: flex; align-items: center;
  justify-content: center; gap: 8rpx; font-size: 26rpx; font-weight: 700; white-space: nowrap;
}
.item-cat-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.item-prod { display: block; margin-top: 10rpx; padding-left: 12rpx; border-left: 6rpx solid var(--app-brand-border); font-size: 24rpx; color: var(--app-text-2); }
</style>
