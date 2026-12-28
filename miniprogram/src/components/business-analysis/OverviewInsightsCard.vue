<script setup>
import { computed, ref, watch } from 'vue';

const props = defineProps({
  insights: { type: Array, default: () => [] }
});
const showAll = ref(false);
const total = computed(() => props.insights?.length || 0);
const visible = computed(() => showAll.value ? (props.insights || []) : (props.insights || []).slice(0, 3));
const hasMore = computed(() => total.value > 3);
const countLabel = computed(() => hasMore.value
  ? `${visible.value.length} / ${total.value} 条`
  : `${total.value} 条`);
const icons = { good: '✓', bad: '!', warn: '!', info: '⇅' };

function toggle() {
  if (hasMore.value) showAll.value = !showAll.value;
}

watch(() => props.insights, () => {
  showAll.value = false;
});
</script>

<template>
  <view class="insights-card">
    <view class="card-head">
      <view>
        <text class="card-title">经营建议</text>
        <text class="card-sub">根据本期数据，建议先试这些做法</text>
      </view>
      <text class="count-label">{{ countLabel }}</text>
    </view>
    <view class="insight-list">
      <view v-for="(insight, index) in visible" :key="insight.key || index"
        class="insight-item" :class="'insight-item--' + (insight.tone || 'info')">
        <view class="insight-icon">{{ icons[insight.tone] || 'i' }}</view>
        <view class="insight-main">
          <view class="insight-title-row">
            <text class="insight-title">{{ insight.title || '经营提示' }}</text>
            <text v-if="insight.tag" class="insight-tag">{{ insight.tag }}</text>
          </view>
          <text class="insight-text">{{ insight.text }}</text>
          <text v-if="insight.action" class="insight-action">{{ insight.action }}</text>
        </view>
      </view>
    </view>
    <view class="insights-foot">
      <text>以上为经营估算，非会计审计净利润</text>
      <text v-if="hasMore" class="toggle-link" role="button" @tap="toggle">
        {{ showAll ? '收起' : `查看全部 ${total} 条 ›` }}
      </text>
    </view>
  </view>
</template>

<style scoped lang="scss">
.insights-card { margin-top: var(--ui-gap); padding: 30rpx 32rpx 24rpx; border: 1rpx solid var(--app-border); border-radius: 40rpx; background: var(--app-card); box-shadow: 0 8rpx 24rpx rgba(15, 53, 48, .06); }
.card-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16rpx; }
.card-title { display: block; color: var(--app-text); font-size: var(--analysis-title); font-weight: 700; line-height: 1.3; }
.card-sub { display: block; margin-top: 8rpx; color: var(--ui-explain); font-size: var(--analysis-note); line-height: 1.4; }
.count-label { flex-shrink: 0; color: var(--app-text-muted); font-size: var(--analysis-note); line-height: 1.4; }
.insight-list { margin-top: 12rpx; }
.insight-item { display: flex; align-items: flex-start; gap: 18rpx; padding: 22rpx 0; border-top: 1rpx solid var(--app-border-light); }
.insight-item:first-child { border-top: 0; }
.insight-icon { display: flex; align-items: center; justify-content: center; flex: 0 0 48rpx; width: 48rpx; height: 48rpx; border-radius: 16rpx; background: var(--app-surface); color: var(--app-text-muted); font-size: var(--analysis-body); font-weight: 700; line-height: 1; }
.insight-item--good .insight-icon { background: var(--app-good-bg); color: var(--app-success-strong); }
.insight-item--warn .insight-icon { background: var(--app-warn-bg); color: var(--app-warn-text); }
.insight-item--bad .insight-icon { background: var(--app-bad-bg); color: var(--app-danger); }
.insight-item--info .insight-icon { background: var(--app-warn-bg); color: var(--ui-warning); }
.insight-main { flex: 1; min-width: 0; }
.insight-title-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; }
.insight-title { color: var(--app-text); font-size: var(--analysis-body); font-weight: 700; line-height: 1.4; }
.insight-item--bad .insight-title { color: var(--ui-risk); }
.insight-item--warn .insight-title { color: var(--ui-warning); }
.insight-tag { padding: 2rpx 10rpx; border-radius: 8rpx; background: var(--app-surface); color: var(--app-text-muted); font-size: var(--analysis-note); line-height: 1.45; }
.insight-text { display: block; margin-top: 8rpx; color: var(--ui-explain); font-size: var(--analysis-note); line-height: 1.55; overflow-wrap: anywhere; }
.insight-action { display: block; margin-top: 10rpx; padding: 12rpx 16rpx; border-radius: 12rpx; background: var(--app-warn-bg-2); color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.55; overflow-wrap: anywhere; }
.insights-foot { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8rpx 12rpx; margin-top: 8rpx; padding-top: 18rpx; border-top: 1rpx solid var(--app-border-light); color: var(--ui-explain); font-size: var(--analysis-note); line-height: 1.45; }
.toggle-link { padding: 6rpx 0; color: var(--app-link); font-size: var(--analysis-note); font-weight: 600; white-space: nowrap; }
@media (max-width: 360px) {
  .insights-card { padding-left: 24rpx; padding-right: 24rpx; }
  .insight-item { gap: 14rpx; }
}
</style>
