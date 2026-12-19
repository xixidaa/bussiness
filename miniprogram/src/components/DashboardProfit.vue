<script setup>
import { computed, ref, shallowRef, watch } from 'vue';
import { getMutationCount, receiptItemsApi, sessionUser } from '../services/merchant.js';
import { formatMoney } from '../services/period.js';
import { profitAnnualComparison, profitPeriods, profitRate, totalProfit } from '../services/receipt-profit.js';
import { yearColor } from '../services/annual-dashboard.js';
import { changeText } from '../services/reports.js';
import ReceiptChart from './ReceiptChart.vue';

const props = defineProps({ selection: { type: Object, required: true }, refresh: Number, chartVisible: Boolean });
const annual = computed(() => props.selection.range === 'yearCompare');
const periods = computed(() => annual.value ? [] : profitPeriods(props.selection));
const query = computed(() => {
  const { today, years } = props.selection;
  const first = annual.value ? String(Number([...years].sort()[0]) - 1) : periods.value[0]?.slice(0, 7);
  const start = first?.length === 4 ? first + '-01' : first;
  return { from: [today.slice(0, 7), start].filter(Boolean).sort()[0] + '-01', to: today, today };
});
const result = shallowRef(null);
const failure = ref('');
const retry = ref(0);
const active = ref(-1);
const queryKey = computed(() => JSON.stringify([sessionUser.value?.id, query.value, props.refresh, getMutationCount(), retry.value]));
watch(queryKey, async (key) => {
  result.value = null;
  failure.value = '';
  if (!sessionUser.value?.id) return;
  const response = await receiptItemsApi.read(query.value);
  if (queryKey.value !== key) return;
  if (response.error) failure.value = response.error;
  else result.value = response.data;
}, { immediate: true });

const days = computed(() => result.value?.days ?? []);
const summaries = computed(() => {
  if (!result.value) return [];
  const { today } = props.selection;
  const daily = totalProfit(days.value, today, today);
  const monthly = totalProfit(days.value, today.slice(0, 7) + '-01', today);
  return [
    { title: daily.fullDays ? '今日全店毛利' : daily.hasData ? '今日已录入毛利' : '今日毛利', people: result.value.todayPeople, ...daily },
    { title: '本月累计毛利', people: result.value.monthPeople, ...monthly }
  ].map((item) => ({ ...item, rate: profitRate(item.profitCents, item.coveredAmountCents) }));
});
const annualRows = computed(() => annual.value
  ? props.selection.years.map((year) => profitAnnualComparison(days.value, year, props.selection.today))
  : []);
const trendRows = computed(() => periods.value.map((period) => ({
  period, ...totalProfit(days.value, period, period.length === 7 ? period + '-31' : period)
})));
const labels = computed(() => annual.value ? annualRows.value.map(({ year }) => year)
  : periods.value.map((period) => period.slice(5)));
const series = computed(() => [{
  color: '#0f766e',
  points: (annual.value ? annualRows.value : trendRows.value).map((row) => ({
    color: row.year ? yearColor(row.year) : undefined,
    value: row.hasData ? row.profitCents / 100 : null,
    hasData: row.hasData
  }))
}]);
const hasTrend = computed(() => series.value[0].points.some(({ hasData }) => hasData));
watch(() => props.selection, () => { active.value = -1; });
</script>

<template>
  <view class="panel profit-panel">
    <view class="profit-title">毛利分析</view>
    <view v-if="failure" class="error">
      <text>毛利数据加载失败</text>
      <wd-button variant="text" size="small" @click="retry += 1">重试</wd-button>
    </view>
    <view v-else-if="!result" class="muted">正在加载毛利…</view>
    <template v-else>
      <view class="profit-summaries">
        <view v-for="item in summaries" :key="item.title" class="profit-summary">
          <text>{{ item.title }}</text>
          <text class="profit-value">{{ item.hasData ? formatMoney(item.profitCents / 100) : '—' }}</text>
          <text v-if="item.hasData" class="muted">毛利率 {{ item.rate }}</text>
          <text v-if="item.people" :class="item.covered < item.people ? 'receipt-hint' : 'muted'">已覆盖 {{ item.covered }} / {{ item.people }} 笔</text>
        </view>
      </view>
      <view class="profit-title">{{ annual ? '年度毛利同比' : '毛利趋势' }}</view>
      <receipt-chart v-if="hasTrend && chartVisible" :labels="labels" :series="series" :area="false"
        :bars="annual" :selectable="!annual" :selected-index="active" @select="active = $event" />
      <text v-if="!hasTrend && !annual" class="muted">所选期间暂无毛利数据</text>
      <text v-if="!annual && trendRows[active]" class="muted">{{ trendRows[active].period }} · {{ trendRows[active].hasData
        ? formatMoney(trendRows[active].profitCents / 100) + ' · 已覆盖 ' + trendRows[active].covered + ' 笔' : '—' }}</text>
      <view v-for="row in annualRows" :key="row.year" class="profit-year">
        <view><text>{{ row.year }} 年</text><text v-if="row.end && row.year === selection.today.slice(0, 4)" class="muted">截至 {{ row.end.slice(5) }}</text></view>
        <view>
          <text :class="{ 'receipt-hint': !row.end }">{{ !row.end ? '暂无已结束日期' : row.hasData ? formatMoney(row.profitCents / 100) : '—' }}</text>
          <text v-if="row.end" :class="{ gain: row.percent > 0, loss: row.percent < 0, 'receipt-hint': row.percent === null }">
            {{ row.percent === null ? '暂无可比数据' : '同比 ' + changeText(row.percent) }}
          </text>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.profit-panel { display: grid; gap: 18rpx; margin-top: 18rpx; }
.profit-title { font-size: 31rpx; font-weight: 700; }
.profit-summaries { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12rpx; }
.profit-summary { display: grid; gap: 7rpx; background: var(--app-profit-bg); border-radius: 14rpx; padding: 16rpx; overflow-wrap: anywhere; }
.profit-value { color: var(--app-brand); font-size: 31rpx; font-weight: 700; }
.profit-year { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; border-top: 1px solid var(--app-border); padding-top: 12rpx; }
.profit-year > view { display: grid; gap: 4rpx; }
.profit-year > view:last-child { text-align: right; }
.gain { color: var(--app-danger); }
.loss { color: var(--app-success); }
</style>
