<script setup>
import { computed } from 'vue';

const props = defineProps({
  insights: { type: Array, default: () => [] },
  notes: { type: Array, default: () => [] },
  profitLoading: { type: Boolean, default: false },
  profitError: { type: String, default: '' }
});
const issueCount = computed(() => props.insights.filter((item) => item.tone === 'bad' || item.tone === 'warn').length);
const hasBad = computed(() => props.insights.some((item) => item.tone === 'bad'));
const isFocus = (item) => item.tone === 'bad' || item.tone === 'warn';
</script>

<template>
  <view class="panel report-insights">
    <view class="line">
      <text class="heading">本期结论</text>
      <text v-if="issueCount" class="issue-count" :class="{ bad: hasBad }">{{ issueCount }} 项需关注</text>
      <text v-else class="receipt-hint">基于已录入数据</text>
    </view>
    <view v-for="item in insights" :key="item.key" class="insight-item" :class="`tone-${item.tone || 'info'}`">
      <view class="insight-head">
        <text class="insight-tag">{{ item.tag }}</text>
        <text class="insight-headline">{{ item.headline }}</text>
        <text v-if="isFocus(item)" class="focus-pill">需关注</text>
      </view>
      <text v-if="item.meaning" class="insight-meaning">{{ item.meaning }}</text>
      <view v-if="item.action" class="insight-action receipt-hint">
        <text class="action-label">建议</text>
        <text class="action-text">{{ item.action }}</text>
      </view>
    </view>
    <view v-if="profitLoading" class="status muted">毛利分析加载中…</view>
    <view v-else-if="profitError" class="status error">{{ profitError }}</view>
    <view v-for="note in notes" :key="note" class="note receipt-hint">{{ note }}</view>
  </view>
</template>

<style scoped lang="scss">
.report-insights { display: grid; gap: 12rpx; }
.line { display: flex; align-items: baseline; justify-content: space-between; gap: 8rpx; }
.heading { font-size: 31rpx; font-weight: 700; }
.issue-count { font-size: 23rpx; font-weight: 600; color: var(--receipt-hint-color); }
.issue-count.bad { color: #b42336; }
.insight-item {
  display: grid;
  gap: 6rpx;
  padding: 14rpx 16rpx;
  border-radius: 12rpx;
  border-left: 6rpx solid #69af9e;
  background: #eaf3ef;
  color: #174e47;
}
.insight-head { display: flex; align-items: flex-start; gap: 8rpx; }
.insight-tag {
  flex: none;
  padding: 2rpx 10rpx;
  border-radius: 8rpx;
  background: #d0ebe2;
  color: #124b43;
  font-size: 21rpx;
  font-weight: 600;
  line-height: 1.6;
}
.insight-headline {
  min-width: 0;
  flex: 1;
  font-size: 26rpx;
  font-weight: 600;
  line-height: 1.45;
}
.focus-pill {
  flex: none;
  padding: 2rpx 10rpx;
  border-radius: 8rpx;
  font-size: 20rpx;
  font-weight: 600;
  line-height: 1.6;
}
.insight-meaning {
  display: block;
  font-size: 23rpx;
  line-height: 1.55;
  color: #355b55;
  overflow-wrap: anywhere;
}
.insight-action {
  display: flex;
  align-items: flex-start;
  gap: 8rpx;
  margin-top: 2rpx;
  padding: 8rpx 10rpx;
  border-radius: 8rpx;
  background: rgba(255, 255, 255, .55);
  font-size: 22rpx;
  line-height: 1.5;
}
.action-label { flex: none; font-weight: 600; }
.action-text { min-width: 0; flex: 1; }
.tone-bad { border-left-color: #c63943; background: #fdf0f1; color: #8f1d28; }
.tone-bad .insight-tag { background: #f7d7db; color: #8f1d28; }
.tone-bad .insight-headline { color: #b42336; }
.tone-bad .focus-pill { background: #f7d7db; color: #b42336; }
.tone-bad .insight-meaning { color: #7d3a3f; }
.tone-warn { border-left-color: #c58a16; background: #fff7e6; color: #6e4a00; }
.tone-warn .insight-tag { background: #f8e4b8; color: #7a4c00; }
.tone-warn .insight-headline { color: var(--receipt-hint-color); }
.tone-warn .focus-pill { background: #f8e4b8; color: var(--receipt-hint-color); }
.tone-warn .insight-meaning { color: var(--receipt-hint-color); }
.tone-good { border-left-color: #21864c; background: #edf7f1; color: #154a2f; }
.tone-good .insight-tag { background: #d3ebdc; color: #17623a; }
.tone-good .insight-headline { color: #15803d; }
.tone-good .insight-meaning { color: #355b48; }
.status, .note { font-size: 23rpx; }
.status.error { color: #b42336; }
</style>
