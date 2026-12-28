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
        <text class="insight-headline" :class="{ rising: item.direction === 'up', falling: item.direction === 'down' }">{{ item.headline }}</text>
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
.heading { font-size: var(--ui-title); font-weight: var(--ui-weight-bold); }
.issue-count { font-size: var(--ui-note); font-weight: 600; color: var(--receipt-hint-color); }
.issue-count.bad { color: var(--app-danger); }
.insight-item {
  display: grid;
  gap: 6rpx;
  padding: 14rpx 16rpx;
  border-radius: 12rpx;
  border-left: 6rpx solid var(--app-insight-border);
  background: var(--app-surface);
  color: var(--app-insight-text);
}
.insight-head { display: flex; align-items: flex-start; gap: 8rpx; }
.insight-tag {
  flex: none;
  padding: 2rpx 10rpx;
  border-radius: 8rpx;
  background: var(--app-chip-bg);
  color: var(--app-chip-text);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.6;
}
.insight-headline {
  min-width: 0;
  flex: 1;
  font-size: var(--ui-body);
  font-weight: 600;
  line-height: 1.45;
}
.focus-pill {
  flex: none;
  padding: 2rpx 10rpx;
  border-radius: 8rpx;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.6;
}
.insight-meaning {
  display: block;
  font-size: var(--ui-note);
  line-height: 1.55;
  color: var(--ui-explain);
  overflow-wrap: anywhere;
}
.insight-action {
  display: flex;
  align-items: flex-start;
  gap: 8rpx;
  margin-top: 2rpx;
  padding: 8rpx 10rpx;
  border-radius: 8rpx;
  background: var(--app-warn-bg-2);
  font-size: var(--ui-note);
  line-height: 1.5;
}
.action-label { flex: none; font-weight: 600; }
.action-text { min-width: 0; flex: 1; }
.tone-bad { border-left-color: var(--app-bad-border); background: var(--app-surface); color: var(--app-text); }
.tone-bad .insight-tag { background: var(--app-bad-tag-bg); color: var(--app-bad-text); }
.tone-bad .insight-headline { color: var(--app-danger); }
.tone-bad .focus-pill { background: var(--app-bad-tag-bg); color: var(--app-danger); }
.tone-warn { border-left-color: var(--app-warn-tone-border); background: var(--app-warn-tone-bg); color: var(--app-warn-tone-text); }
.tone-warn .insight-tag { background: var(--app-warn-tone-tag-bg); color: var(--app-warn-tone-tag-text); }
.tone-warn .insight-headline { color: var(--receipt-hint-color); }
.tone-warn .focus-pill { background: var(--app-warn-tone-tag-bg); color: var(--receipt-hint-color); }
.tone-good { border-left-color: var(--app-good-border); background: var(--app-surface); color: var(--app-text); }
.tone-good .insight-tag { background: var(--app-good-tag-bg); color: var(--app-good-tag-text); }
/* 方向描述变化，风险只标在边框和关注标签上。 */
.insight-item .insight-headline.rising { color: var(--ui-up); }
.insight-item .insight-headline.falling { color: var(--ui-down); }
.status, .note { font-size: var(--ui-note); }
.status.error { color: var(--app-danger); }
</style>
