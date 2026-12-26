<script setup>
defineProps({
  composition: { type: Object, required: true },
  operations: { type: Array, default: () => [] }
});
const emit = defineEmits(['open-metric', 'open-costs']);
</script>

<template>
  <view class="overview-metrics">
  <view class="composition-card">
    <view class="card-head">
      <text class="card-title">经营构成</text>
      <text class="card-hint">由营业额到经营收益</text>
    </view>
    <view class="revenue-row" role="button" @tap="emit('open-metric', composition.revenue.key)">
      <view class="revenue-main">
        <text class="metric-label">{{ composition.revenue.label }} <text class="info">i</text></text>
        <text class="revenue-value">{{ composition.revenue.value }}</text>
      </view>
      <text class="revenue-note">{{ composition.revenue.note }}</text>
    </view>
    <view class="composition-split">
      <view class="composition-cell" role="button" @tap="emit('open-metric', composition.goods.key)">
        <text class="metric-label">{{ composition.goods.label }} <text class="info">i</text></text>
        <text class="cell-value">{{ composition.goods.value }}</text>
        <text class="cell-note">{{ composition.goods.note }}</text>
      </view>
      <view class="composition-cell composition-cell--right" role="button" @tap="emit('open-metric', composition.cost.key)">
        <text class="metric-label">{{ composition.cost.label }} <text class="info">i</text></text>
        <text class="cell-value">{{ composition.cost.value }}</text>
        <text class="cell-note">{{ composition.cost.note }}</text>
        <text v-if="composition.cost.fullCostText" class="full-cost-link" role="button"
          @tap.stop="emit('open-costs', '')">整月预计成本 {{ composition.cost.fullCostText }} ›</text>
      </view>
    </view>
    <view class="formula-bar">
      <text>{{ composition.formula.left }}</text>
      <text class="formula-right">{{ composition.formula.right }}</text>
    </view>
  </view>

  <view class="operations-card">
    <view class="card-head">
      <text class="card-title">运营效率</text>
      <text class="card-hint">较上月同期</text>
    </view>
    <view class="operations-grid">
      <view v-for="item in operations" :key="item.key" class="operation-item" role="button"
        @tap="emit('open-metric', item.key)">
        <text class="metric-label">{{ item.label }} <text class="info">i</text></text>
        <text class="operation-value">{{ item.value }}</text>
        <view class="operation-change" :class="'tone--' + item.change.direction">
          <text v-if="item.change.arrow" class="change-arrow">{{ item.change.arrow }}</text>
          <text>{{ item.change.text }}</text>
        </view>
      </view>
    </view>
  </view>
  </view>
</template>

<style scoped lang="scss">
.overview-metrics { margin-top: 24rpx; }
.composition-card, .operations-card { padding: 30rpx 32rpx 26rpx; border: 1rpx solid var(--app-border); border-radius: 40rpx; background: var(--app-card); box-shadow: 0 8rpx 24rpx rgba(15, 53, 48, .06); }
.operations-card { margin-top: 24rpx; }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.card-title { color: var(--app-text); font-size: 28rpx; font-weight: 700; line-height: 1.3; }
.card-hint { color: var(--app-text-muted); font-size: 20rpx; line-height: 1.35; text-align: right; }
.metric-label { display: flex; align-items: center; gap: 6rpx; color: var(--app-text-muted); font-size: 22rpx; line-height: 1.4; }
.info { display: inline-flex; align-items: center; justify-content: center; width: 24rpx; height: 24rpx; flex-shrink: 0; border: 1rpx solid var(--app-border-soft-2); border-radius: 50%; color: var(--app-text-muted); font-size: 16rpx; font-style: normal; font-weight: 700; line-height: 1; }
.revenue-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 16rpx; padding: 18rpx 0 16rpx; }
.revenue-main { flex: 1; min-width: 0; }
.revenue-value { display: block; margin-top: 6rpx; color: var(--app-text); font-size: 48rpx; line-height: 1.15; font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.revenue-note { flex: 0 1 42%; padding-bottom: 4rpx; color: var(--app-text-muted); font-size: 20rpx; line-height: 1.45; text-align: right; overflow-wrap: anywhere; }
.composition-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border-top: 1rpx solid var(--app-border-light); }
.composition-cell { min-width: 0; padding: 18rpx 0 6rpx; }
.composition-cell--right { padding-left: 24rpx; border-left: 1rpx solid var(--app-border-light); }
.cell-value { display: block; margin-top: 6rpx; color: var(--app-text); font-size: 40rpx; line-height: 1.15; font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.cell-note { display: block; margin-top: 6rpx; color: var(--app-text-muted); font-size: 20rpx; line-height: 1.4; }
.full-cost-link { display: inline-block; margin-top: 8rpx; padding: 4rpx 0; color: var(--app-link); font-size: 20rpx; font-weight: 600; line-height: 1.4; }
.formula-bar { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-top: 18rpx; padding: 14rpx 18rpx; border-radius: 16rpx; background: var(--app-brand-bg-2); color: var(--app-text-muted); font-size: 20rpx; line-height: 1.45; }
.formula-right { color: var(--app-brand-strong); font-size: 22rpx; font-weight: 700; text-align: right; overflow-wrap: anywhere; }
.operations-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 8rpx; }
.operation-item { min-width: 0; padding: 20rpx 0 16rpx; }
.operation-item:nth-child(odd) { padding-right: 20rpx; }
.operation-item:nth-child(even) { padding-left: 24rpx; border-left: 1rpx solid var(--app-border-light); }
.operation-item:nth-child(n+3) { border-top: 1rpx solid var(--app-border-light); }
.operation-value { display: block; margin-top: 6rpx; color: var(--app-text); font-size: 44rpx; line-height: 1.15; font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.operation-change { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4rpx; margin-top: 6rpx; color: var(--app-text-muted); font-size: 21rpx; line-height: 1.4; }
.operation-change.tone--up { color: var(--app-danger); }
.operation-change.tone--down { color: var(--app-success-strong); }
.operation-change.tone--flat, .operation-change.tone--none { color: var(--app-text-muted); }
.change-arrow { font-size: 20rpx; font-weight: 700; }
@media (max-width: 360px) {
  .composition-card, .operations-card { padding-left: 24rpx; padding-right: 24rpx; }
  .revenue-value { font-size: 42rpx; }
  .cell-value { font-size: 34rpx; }
  .operation-value { font-size: 38rpx; }
  .revenue-note { flex-basis: 46%; font-size: 19rpx; }
  .composition-cell--right { padding-left: 16rpx; }
  .operation-item:nth-child(even) { padding-left: 16rpx; }
}
</style>
