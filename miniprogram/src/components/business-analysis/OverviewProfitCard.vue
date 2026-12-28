<script setup>
import { computed } from 'vue';

const props = defineProps({
  view: { type: Object, required: true }
});
const emit = defineEmits(['open-metric', 'open-settings', 'open-costs']);
const extraReasons = computed(() => (props.view.reasons || []).filter((reason) =>
  !['成本未完整配置', '参考毛利率待配置', '部分渠道仅有月汇总'].includes(reason)));
</script>

<template>
  <view class="profit-card" :class="'profit-card--' + view.profitTone">
    <view class="profit-head">
      <view class="profit-title" role="button" @tap="emit('open-metric', 'net')">
        <text>{{ view.title }}</text>
        <text v-if="view.badge" class="estimate-badge" :class="{ 'estimate-badge--warn': view.badge === '待配置' }">{{ view.badge }}</text>
        <text class="info" aria-hidden="true">i</text>
      </view>
      <text class="range-text">{{ view.rangeText }}</text>
    </view>
    <view class="profit-value-row">
      <text class="profit-value" :class="{ 'profit-value--negative': view.amountNegative }">{{ view.amount }}</text>
      <view class="yield-box">
        <text class="yield-label">收益率</text>
        <text class="yield-value">{{ view.profitRateText }}</text>
      </view>
    </view>
    <view class="profit-delta-row">
      <text class="delta-pill" :class="'tone--' + view.change.direction">{{ view.change.text }}</text>
      <text class="delta-label">{{ view.change.label }}</text>
      <text v-if="view.change.deltaText" class="delta-amount" :class="'tone--' + view.change.direction">{{ view.change.deltaText }}</text>
    </view>

    <view class="profit-divider"></view>
    <view class="coverage-head">
      <view class="coverage-title" role="button" @tap="emit('open-metric', 'profit')">估算依据 <text class="info">i</text></view>
      <text class="ref-chip" :class="{ 'ref-chip--warn': !view.reference.configured }">{{ view.reference.text }}</text>
    </view>
    <view class="coverage-grid">
      <view class="coverage-item" role="button" @tap="emit('open-metric', 'profit')">
        <view class="coverage-line"><text>笔数覆盖</text><text class="coverage-value">{{ view.coverage.count.text }}</text></view>
        <view class="coverage-bar"><view class="coverage-fill" :style="{ width: view.coverage.count.width + '%' }" /></view>
        <text class="coverage-note">{{ view.coverage.count.note }}</text>
      </view>
      <view class="coverage-item" role="button" @tap="emit('open-metric', 'profit')">
        <view class="coverage-line"><text>销售额覆盖</text><text class="coverage-value">{{ view.coverage.sales.text }}</text></view>
        <view class="coverage-bar"><view class="coverage-fill" :style="{ width: view.coverage.sales.width + '%' }" /></view>
        <text class="coverage-note">{{ view.coverage.sales.note }}</text>
      </view>
    </view>

    <view v-if="view.unrecorded" class="unrecorded-alert" role="button" @tap="emit('open-metric', 'revenue')">
      <text class="alert-dot"></text>
      <text class="alert-text">{{ view.unrecorded.text }}</text>
    </view>

    <view v-if="!view.cost.complete" class="cost-warning">
      <text class="cost-warning-text">{{ view.cost.statusText }}</text>
      <view v-if="view.cost.missing.length" class="cost-chips">
        <text v-for="item in view.cost.missing" :key="item.key" class="cost-chip" role="button"
          @tap="emit('open-costs', item.key)">补充{{ item.label }} ›</text>
      </view>
    </view>
    <view v-if="extraReasons.length" class="reason-row">
      <text v-for="reason in extraReasons" :key="reason" class="reason-chip">{{ reason }}</text>
    </view>
    <text v-if="view.showSettingsLink" class="settings-link" role="button" @tap="emit('open-settings')">设置兜底毛利率 ›</text>
  </view>
</template>

<style scoped lang="scss">
.profit-card { position: relative; margin-top: var(--ui-gap); padding: 32rpx 32rpx 28rpx; overflow: hidden; border: 1rpx solid var(--app-border); border-radius: 40rpx; background: var(--app-card); box-shadow: 0 8rpx 24rpx rgba(15, 53, 48, .07); }
.profit-card::before { content: ""; position: absolute; right: -80rpx; top: -100rpx; width: 300rpx; height: 300rpx; border-radius: 50%; background: radial-gradient(circle, rgba(16, 121, 106, .10), transparent 68%); pointer-events: none; }
.profit-card--bad { border-color: var(--app-danger-border); }
.profit-card--warn { border-color: var(--app-warn-border); }
.profit-head { flex-wrap: wrap; position: relative; display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.profit-title { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; min-width: 0; color: var(--app-text-2); font-size: var(--analysis-body); font-weight: 600; line-height: 1.35; }
.estimate-badge { padding: 4rpx 14rpx; border-radius: 10rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-note); font-weight: 700; }
.estimate-badge--warn { background: var(--app-warn-bg-2); }
.info { display: inline-flex; align-items: center; justify-content: center; width: 19px; height: 19px; flex-shrink: 0; border: 1rpx solid var(--app-border-soft-2); border-radius: 50%; color: var(--app-text-muted); font-size: 15px; font-style: normal; font-weight: 700; line-height: 1; }
.range-text { flex-shrink: 0; color: var(--app-text-muted); font-size: var(--analysis-note); white-space: nowrap; }
.profit-value-row { flex-wrap: wrap; position: relative; display: flex; align-items: flex-end; justify-content: space-between; gap: 16rpx; margin-top: 8rpx; }
.profit-value { flex: 1 1 auto; min-width: 0; color: var(--app-brand-strong); font-size: var(--analysis-profit); line-height: 1.08; font-weight: 800; letter-spacing: 1rpx; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }
.profit-card--bad .profit-value, .profit-value--negative { color: var(--app-danger); }
.profit-card--warn .profit-value:not(.profit-value--negative) { color: var(--app-warn-text); }
.yield-box { margin-left: auto; display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0; padding-bottom: 8rpx; }
.yield-label { color: var(--app-text-muted); font-size: var(--analysis-note); line-height: 1.3; }
.yield-value { margin-top: 4rpx; color: var(--app-text); font-size: var(--analysis-amount); line-height: 1.15; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
.profit-delta-row { position: relative; display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx 16rpx; margin-top: 12rpx; color: var(--app-text-muted); font-size: var(--analysis-body); line-height: 1.4; }
.delta-pill { display: inline-flex; align-items: center; padding: 5rpx 14rpx; border-radius: 10rpx; background: var(--app-surface); font-size: var(--analysis-note); font-weight: 700; white-space: nowrap; }
.delta-pill.tone--up { color: var(--ui-up); background: var(--ui-up-bg); }
.delta-amount.tone--up { color: var(--ui-up); }
.delta-pill.tone--down { color: var(--ui-down); background: var(--ui-down-bg); }
.delta-amount.tone--down { color: var(--ui-down); }
.delta-pill.tone--flat, .delta-pill.tone--none { color: var(--app-text-muted); }
.delta-amount { font-weight: 700; font-variant-numeric: tabular-nums; }
.profit-divider { height: 1rpx; margin: 26rpx 0 22rpx; background: linear-gradient(90deg, var(--app-border), transparent); }
.coverage-head { flex-wrap: wrap; display: flex; align-items: center; justify-content: space-between; gap: 14rpx; margin-bottom: 16rpx; }
.coverage-title { display: flex; align-items: center; gap: 6rpx; color: var(--app-text-2); font-size: var(--analysis-body); font-weight: 600; }
.ref-chip { box-sizing: border-box; max-width: 100%; padding: 4rpx 12rpx; border-radius: 8rpx; background: var(--app-brand-bg); color: var(--app-brand-strong); font-size: var(--analysis-note); font-weight: 600; line-height: 1.35; text-align: right; }
.ref-chip--warn { background: var(--app-warn-bg); color: var(--app-warn-text); }
.coverage-grid { display: flex; flex-wrap: wrap; gap: 24rpx; font-size: var(--analysis-note); }
.coverage-item { flex: 1 1 10em; min-width: 0; }
.coverage-line { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 10rpx; color: var(--app-text-muted); font-size: var(--analysis-note); line-height: 1.4; }
.coverage-value { color: var(--app-text-2); font-size: var(--analysis-body); font-weight: 700; font-variant-numeric: tabular-nums; }
.coverage-bar { height: 10rpx; margin-top: 10rpx; overflow: hidden; border-radius: 99rpx; background: var(--app-surface-2); }
.coverage-fill { height: 100%; min-width: 0; border-radius: 99rpx; background: linear-gradient(90deg, var(--app-primary-5), var(--app-brand)); }
.coverage-note { display: block; margin-top: 10rpx; color: var(--ui-explain); font-size: var(--analysis-note); line-height: 1.4; }
.unrecorded-alert { display: flex; align-items: flex-start; gap: 10rpx; margin-top: 20rpx; padding: 14rpx 18rpx; border-radius: 16rpx; background: var(--app-warn-bg-2); color: var(--app-warn-text); font-size: var(--analysis-note); line-height: 1.45; }
.alert-dot { flex: 0 0 10rpx; width: 10rpx; height: 10rpx; margin-top: 9rpx; border-radius: 50%; background: var(--app-warn-text); opacity: .75; }
.alert-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cost-warning { margin-top: 18rpx; padding: 16rpx 18rpx; border-radius: 16rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-note); line-height: 1.5; }
.cost-warning-text { display: block; }
.cost-chips { display: flex; flex-wrap: wrap; gap: 8rpx; margin-top: 8rpx; }
.cost-chip { padding: 4rpx 12rpx; border-radius: 8rpx; background: var(--app-card); color: var(--app-warn-text); font-size: var(--analysis-note); font-weight: 600; }
.reason-row { display: flex; flex-wrap: wrap; gap: 8rpx; margin-top: 12rpx; }
.reason-chip { padding: 4rpx 10rpx; border-radius: 8rpx; background: var(--app-surface); color: var(--app-text-muted); font-size: var(--analysis-note); }
.settings-link { display: inline-block; margin-top: 14rpx; padding: 6rpx 0; color: var(--app-link); font-size: var(--analysis-body); font-weight: 600; }
@media (max-width: 360px) {
  .profit-card { padding: 28rpx 24rpx 24rpx; }
  .coverage-grid { gap: 16rpx; }
}
</style>
