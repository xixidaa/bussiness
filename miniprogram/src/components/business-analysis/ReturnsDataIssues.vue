<script setup>
import { computed, ref } from 'vue';

const props = defineProps({
  rows: { type: Array, default: () => [] },
  gaps: { type: Array, default: () => [] }
});
const emit = defineEmits(['settings', 'backfill']);
const visible = ref(false);
const selectedYear = ref('');

const marginGroups = computed(() => props.rows.flatMap(({ year, summary }) => {
  const months = [...new Set(summary.months
    .filter(part => part.G == null && part.S > 0 && !part.isForecast)
    .map(part => part.month))];
  return months.length ? [{ year, months }] : [];
}));
const missingMonths = computed(() => marginGroups.value.reduce((sum, group) => sum + group.months.length, 0));
const activeGroup = computed(() => marginGroups.value.find(group => group.year === selectedYear.value)
  || marginGroups.value[0]);
const gapGroups = computed(() => {
  const byMonth = new Map();
  for (const { month, channel } of props.gaps) {
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(channel);
  }
  return Array.from(byMonth, ([month, channels]) => ({ month, channels }));
});
const issueSummary = computed(() => [
  props.gaps.length ? `${props.gaps.length} 项渠道日明细` : '',
  missingMonths.value ? `${missingMonths.value} 个月缺毛利率` : ''
].filter(Boolean).join(' · '));

function openSettings(month, scope) {
  visible.value = false;
  emit('settings', { month, scope });
}
function openBackfill(month, channel) {
  visible.value = false;
  emit('backfill', { month, channel });
}
</script>

<template>
  <view v-if="issueSummary">
    <view class="issue-entry" role="button" @tap="visible = true">
      <view class="issue-copy">
        <text class="issue-title">待完善数据</text>
        <text class="issue-meta">{{ issueSummary }}</text>
      </view>
      <text class="issue-link">查看 ›</text>
    </view>

    <wd-popup :model-value="visible" position="bottom" round root-portal safe-area-inset-bottom :z-index="940"
      @update:model-value="visible = $event">
      <view v-if="visible" class="issue-sheet">
        <view class="sheet-header">
          <text class="sheet-title">待完善数据</text>
          <text class="issue-link" role="button" @tap="visible = false">关闭</text>
        </view>
        <scroll-view scroll-y class="sheet-scroll">
          <view v-if="activeGroup" class="issue-group">
            <text class="issue-title">毛利率待配置</text>
            <text class="issue-meta">缺少参考毛利率的月份暂不计算收益。</text>
            <view class="global-action" role="button" @tap="openSettings(activeGroup.months[0], 'global')">
              设置全局兜底毛利率 ›
            </view>
            <text class="issue-meta">仅影响继承默认毛利率的月份。</text>
            <view class="sheet-options">
              <view v-for="group in marginGroups" :key="group.year" class="sheet-option"
                :class="{ 'sheet-option--on': activeGroup.year === group.year }" role="button"
                @tap="selectedYear = group.year">{{ group.year }} 年</view>
            </view>
            <text class="issue-meta">按月单独设置</text>
            <view class="sheet-options">
              <view v-for="month in activeGroup.months" :key="month" class="sheet-option" role="button"
                @tap="openSettings(month, 'month')">{{ Number(month.slice(5)) }} 月 ›</view>
            </view>
          </view>
          <view v-if="gapGroups.length" class="issue-group">
            <text class="issue-title">补录日明细</text>
            <view v-for="group in gapGroups" :key="group.month" class="gap-month">
              <text class="issue-meta">{{ group.month }}</text>
              <view class="sheet-options">
                <view v-for="channel in group.channels" :key="channel" class="sheet-option" role="button"
                  @tap="openBackfill(group.month, channel)">{{ channel }} ›</view>
              </view>
            </view>
          </view>
        </scroll-view>
      </view>
    </wd-popup>
  </view>
</template>

<style scoped>
.issue-entry { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin-top: 16rpx; padding: 18rpx 22rpx; border: 1rpx solid var(--app-border); border-radius: 18rpx; background: var(--app-card); }
.issue-copy { min-width: 0; }
.issue-title, .issue-meta { display: block; }
.issue-title { color: var(--app-text); font-size: var(--analysis-body, var(--ui-body)); font-weight: 700; }
.issue-meta { margin-top: 6rpx; color: var(--ui-explain); font-size: var(--analysis-body, var(--ui-body)); line-height: 1.45; }
.issue-link { flex-shrink: 0; color: var(--app-brand-strong); font-size: var(--analysis-body, var(--ui-body)); font-weight: 700; }
.issue-sheet { padding: 24rpx; background: var(--app-card); }
.sheet-header { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; padding-bottom: 16rpx; }
.sheet-title { color: var(--app-text); font-size: 19px; font-weight: 700; }
.sheet-scroll { height: 54vh; }
.issue-group { padding: 16rpx 0; border-top: 1rpx solid var(--app-border-light); }
.global-action { margin-top: 14rpx; padding: 18rpx; border-radius: 12rpx; background: var(--app-brand-bg); color: var(--app-brand-strong); font-size: 16px; font-weight: 700; }
.sheet-options { display: flex; flex-wrap: wrap; gap: 10rpx; margin: 12rpx 0; }
.sheet-option { padding: 12rpx 16rpx; border: 1rpx solid var(--app-border); border-radius: 12rpx; background: var(--app-surface); color: var(--app-text); font-size: 16px; }
.sheet-option--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); font-weight: 700; }
.gap-month { margin-top: 16rpx; }
</style>
