<script setup>
import { formatMoneyCents, formatPercentValue } from '../../services/business-analysis/money.js';

defineProps({
  rows: { type: Array, default: () => [] },
  recordedShareText: { type: String, default: '—' },
  revenueLabel: { type: String, default: '营业额估算' },
  revenueEstimationStopped: Boolean,
  missingRevenueStopMonth: { type: String, default: '' }
});
const emit = defineEmits(['open-settings']);
</script>

<template>
  <view class="channel-card">
    <view class="card-head">
      <view>
        <text class="card-title">渠道结构</text>
        <text class="card-sub">按{{ revenueLabel }}计算占比</text>
      </view>
      <text class="recorded-share">已记录渠道 {{ recordedShareText }}</text>
    </view>
    <template v-if="rows.length">
      <view class="stack-bar">
        <view v-for="row in rows" :key="row.key" class="stack-segment"
          :class="{ 'stack-segment--estimated': row.estimated }"
          :style="{ width: (row.width || 0) + '%', backgroundColor: row.estimated ? undefined : row.color }" />
      </view>
      <view class="channel-list">
        <view v-for="row in rows" :key="row.key" class="channel-row"
          :class="{ 'channel-row--estimated': row.estimated }">
          <view class="channel-name">
            <text class="channel-dot" :class="{ 'channel-dot--estimated': row.estimated }"
              :style="{ backgroundColor: row.estimated ? undefined : row.color }" />
            <text>{{ row.label }}</text>
          </view>
          <text class="channel-amount">{{ formatMoneyCents(row.cents) }}</text>
          <text class="channel-share">{{ formatPercentValue(row.share, 1) }}</text>
        </view>
      </view>
    </template>
    <view v-else class="empty-inline">当前月份暂无渠道数据。</view>
    <view v-if="revenueEstimationStopped" class="channel-note" role="button" @tap="emit('open-settings')">
      已从 {{ missingRevenueStopMonth }} 起停止估算未记录收入。查看设置 ›
    </view>
  </view>
</template>

<style scoped lang="scss">
.channel-card { margin-top: 24rpx; padding: 30rpx 32rpx 26rpx; border: 1rpx solid var(--app-border); border-radius: 40rpx; background: var(--app-card); box-shadow: 0 8rpx 24rpx rgba(15, 53, 48, .06); }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.card-title { display: block; color: var(--app-text); font-size: 30rpx; font-weight: 700; line-height: 1.3; }
.card-sub { display: block; margin-top: 8rpx; color: var(--app-text-muted); font-size: 21rpx; line-height: 1.4; }
.recorded-share { flex-shrink: 0; color: var(--app-text-muted); font-size: 20rpx; line-height: 1.4; text-align: right; }
.stack-bar { display: flex; width: 100%; height: 22rpx; margin: 26rpx 0 18rpx; overflow: hidden; border-radius: 99rpx; background: var(--app-surface-2); }
.stack-segment { display: block; box-sizing: border-box; height: 100%; flex-shrink: 0; border-right: 4rpx solid var(--app-card); border-radius: 99rpx; }
.stack-segment:last-child { border-right: 0; }
.stack-segment--estimated { background-color: var(--app-surface-2); background-image: repeating-linear-gradient(135deg, var(--app-border-soft-2) 0 6rpx, var(--app-surface-2) 6rpx 12rpx); }
.channel-list { display: flex; flex-direction: column; }
.channel-row { display: grid; grid-template-columns: minmax(0, 1fr) auto 86rpx; align-items: center; gap: 16rpx; min-height: 56rpx; border-bottom: 1rpx solid var(--app-border-light); color: var(--app-text); font-size: 24rpx; }
.channel-row:last-child { border-bottom: 0; }
.channel-row--estimated { margin-top: 4rpx; padding-top: 8rpx; border-top: 1rpx dashed var(--app-border); border-bottom: 0; color: var(--app-text-muted); }
.channel-name { display: flex; align-items: center; gap: 12rpx; min-width: 0; overflow-wrap: anywhere; }
.channel-dot { flex: 0 0 14rpx; width: 14rpx; height: 14rpx; border-radius: 50%; }
.channel-dot--estimated { background: transparent; border: 2rpx dashed var(--app-text-muted); }
.channel-amount { color: var(--app-text); font-size: 24rpx; font-weight: 700; font-variant-numeric: tabular-nums; text-align: right; white-space: normal; overflow-wrap: anywhere; }
.channel-row--estimated .channel-amount { color: var(--app-text-muted); font-weight: 600; }
.channel-share { color: var(--app-text-muted); font-size: 22rpx; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.channel-note { margin-top: 16rpx; padding-top: 14rpx; border-top: 1rpx dashed var(--app-border-light); color: var(--app-warn-text); font-size: 21rpx; line-height: 1.5; }
.empty-inline { padding: 40rpx 0 24rpx; color: var(--app-text-muted); font-size: 24rpx; text-align: center; }
@media (max-width: 360px) {
  .channel-card { padding-left: 24rpx; padding-right: 24rpx; }
  .channel-row { grid-template-columns: minmax(0, 1fr) auto 76rpx; gap: 10rpx; }
  .channel-amount { font-size: 22rpx; }
  .channel-share { font-size: 20rpx; }
}
</style>
