<script setup>
import { computed } from 'vue';
import { dailyAmountChange } from '../services/dashboard.js';
import { formatMoney } from '../services/period.js';

const props = defineProps({
  rows: { type: Array, default: null },
  error: { type: String, default: '' },
  opening: { type: Boolean, default: false }
});
const emit = defineEmits(['open', 'quick-add']);
const change = computed(() => dailyAmountChange(props.rows));

function profitText(day) {
  if (day.profitStatus === 'loading') return '…';
  return day.profitStatus === 'ready' && day.profitCents !== null ? formatMoney(day.profitCents / 100) : '—';
}
</script>

<template>
  <view class="daily-overview">
    <view v-if="rows" class="daily-cards">
      <view v-for="day in rows" :key="day.date" class="daily-card"
        :hover-class="day.isToday ? 'daily-pressed' : 'none'" @tap="emit('open', day)">
        <view class="daily-heading">
          <text class="daily-name">{{ day.label }}</text>
          <view class="daily-date muted">
            <text>{{ day.date.slice(5) }}</text>
            <wd-loading v-if="day.isToday && opening" size="14" />
            <wd-icon v-else-if="day.isToday" name="arrow-right" size="24rpx" color="var(--app-text-green)" />
          </view>
        </view>
        <template v-if="day.summary">
          <text class="daily-amount">{{ formatMoney(day.summary.total.amount) }}</text>
          <view class="daily-people muted">
            <text>{{ day.summary.total.people }} 笔</text>
            <text v-if="day.isToday && change" class="daily-change" :class="change.direction"
              :aria-label="'较昨日全天' + change.description">{{ change.text }}</text>
          </view>
          <view v-if="day.summary.total.amount > 0" class="daily-share">
            <view v-for="item in day.channels" :key="item.value" :style="{
              backgroundColor: item.color, flexGrow: day.summary[item.value].amount
            }" />
          </view>
          <view v-for="item in day.channels" :key="item.value" class="daily-channel"
            @tap.stop="emit('open', day, item.value)">
            <view class="legend-item">
              <view class="legend-mark" :style="{ backgroundColor: item.color }" /><text>{{ item.label }}</text>
            </view>
            <text>{{ formatMoney(day.summary[item.value].amount) }}</text>
          </view>
        </template>
        <template v-else>
          <view v-if="day.isToday && !day.error" class="daily-empty-action" role="button"
            hover-class="daily-empty-action--pressed" @tap.stop="emit('quick-add')">
            <text>今天还没有记账哦，记一笔？</text>
          </view>
          <text v-else class="daily-empty" :class="day.error ? 'error' : 'muted'">{{ day.error ? '加载失败，下拉重试' : '暂无日明细' }}</text>
        </template>
        <view class="daily-profit">
          <text class="muted">总毛利</text>
          <text class="daily-profit-value">{{ profitText(day) }}</text>
        </view>
      </view>
    </view>
    <view v-else-if="error" class="panel error">{{ error }}，请下拉重试</view>
    <view v-else class="panel loading-notice muted">
      <wd-loading size="16" /><text>正在加载今日和昨日速览…</text>
    </view>
  </view>
</template>

<style scoped lang="scss">
.daily-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14rpx; margin-bottom: 20rpx; }
.daily-card { min-width: 0; display: flex; flex-direction: column; padding: 18rpx; background: var(--app-card); border: 1rpx solid var(--app-border); border-radius: 20rpx; }
.daily-pressed { background: var(--app-tint-bg); border-color: var(--app-brand-border-3); }
.daily-empty-action {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 104rpx;
  margin-top: 10rpx;
  padding: 14rpx 16rpx;
  border: 1rpx dashed var(--app-brand-border-3);
  border-radius: 16rpx;
  background: var(--app-brand-bg);
  color: var(--app-brand-strong);
  font-size: 25rpx;
  font-weight: 600;
  line-height: 1.4;
  text-align: center;
}
.daily-empty-action--pressed { opacity: .8; }
.daily-date { display: flex; align-items: center; gap: 4rpx; }
.daily-heading, .daily-channel { display: flex; align-items: baseline; justify-content: space-between; gap: 4rpx 8rpx; font-size: 24rpx; }
.daily-name { color: var(--app-text-green); font-size: 28rpx; font-weight: 700; }
.daily-amount { display: block; margin-top: 9rpx; color: var(--app-text); font-size: 34rpx; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.daily-people, .daily-empty { display: block; margin-top: 6rpx; font-size: 24rpx; }
.daily-people { display: flex; align-items: baseline; justify-content: space-between; gap: 4rpx 8rpx; flex-wrap: wrap; }
.daily-change { max-width: 100%; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.daily-change.up { color: var(--app-danger); }
.daily-change.down { color: var(--app-success); }
.daily-share { display: flex; height: 8rpx; margin: 12rpx 0 8rpx; overflow: hidden; border-radius: 10rpx; > view { flex-basis: 0; } }
.daily-channel { align-items: center; flex-wrap: wrap; padding: 3rpx 0; font-variant-numeric: tabular-nums; }
.daily-profit {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4rpx 8rpx;
  margin-top: 9rpx;
  padding-top: 8rpx;
  border-top: 1rpx solid var(--app-border-light);
  font-size: 24rpx;
}
.daily-profit-value { color: var(--app-text); font-weight: 600; font-variant-numeric: tabular-nums; }
.legend-item { display: flex; align-items: center; gap: 8rpx; white-space: nowrap; font-size: 23rpx; }
.legend-mark { flex: 0 0 13rpx; width: 13rpx; height: 13rpx; border-radius: 50%; }
</style>
