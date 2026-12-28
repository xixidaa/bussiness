<script setup>
import { computed } from 'vue';
import ReturnsDataIssues from './ReturnsDataIssues.vue';
import ReturnsComboChart from './ReturnsComboChart.vue';
import RevenueChangeBreakdown from './RevenueChangeBreakdown.vue';
import {
  formatMoneyCents, formatPercentValue
} from '../../services/business-analysis/money.js';

const props = defineProps({
  rows: { type: Array, default: () => [] },
  chart: { type: Object, default: () => ({ labels: [], revenue: [], profit: [], rate: [], forecast: [] }) },
  availableYears: { type: Array, default: () => [] },
  selectedYears: { type: Array, default: () => [] },
  currentYear: { type: Number, required: true },
  currentMonth: { type: String, required: true },
  currentMode: { type: String, default: 'cumulative' },
  pairOptions: { type: Array, default: () => [] },
  activePair: { type: Array, default: null },
  decomposition: { type: Object, default: null },
  loading: Boolean,
  error: { type: String, default: '' }
});
const emit = defineEmits(['settings', 'backfill', 'toggle-year', 'update-mode', 'select-pair', 'retry']);

const modeOptions = [
  { value: 'cumulative', label: '同期' },
  { value: 'full', label: '全年' },
  { value: 'forecast', label: '全年预测' }
];
const includesCurrent = computed(() => props.selectedYears.includes(String(props.currentYear)));
const availableModes = computed(() => includesCurrent.value ? modeOptions : modeOptions.slice(0, 2));
const hasRows = computed(() => props.rows.length > 0);
const hasEstimates = computed(() => props.rows.some(({ summary }) => summary.U > 0));
const hasProfit = computed(() => props.chart.profit.some(Number.isFinite));
const hasDecomposition = computed(() => Boolean(props.decomposition?.available));

function showDetails(index) {
  const row = props.rows[index];
  if (!row) return;
  const s = row.summary;
  uni.showModal({
    title: row.year + (row.isForecast ? ' 年预测' : ' 年 · 截至 ' + s.cutoffDate.slice(5)),
    content: ['营业额 ' + formatMoneyCents(s.S),
      (row.isForecast ? '预计收款 ' : '已记录收款 ') + formatMoneyCents(s.R),
      '未记录收入估算 ' + formatMoneyCents(s.U),
      '商品毛利 ' + tableMoney(s.G, true),
      '经营成本 ' + formatMoneyCents(s.C), '经营收益 ' + tableMoney(s.P, true),
      '收益率 ' + formatPercentValue(s.profitRate), '月均收益 ' + tableMoney(s.monthlyAvgProfit)].join('\n'),
    showCancel: false
  });
}
function pairLabel(pair) {
  return `${pair[0]} → ${pair[1]}`;
}
function tableMoney(value, pending = false) {
  if (value == null) return pending ? '待配置' : '—';
  return formatMoneyCents(value);
}
</script>

<template>
  <view class="analysis-section returns-section">
    <view v-if="loading && !rows.length" class="state-panel"><wd-loading size="16" /><text>正在加载年度数据…</text></view>
    <view v-else-if="error" class="state-panel state-panel--error">
      <text class="error">{{ error }}</text><text class="retry-link" role="button" @tap="$emit('retry')">重试</text>
    </view>
    <template v-else>
      <view v-if="availableYears.length" class="panel filters-panel">
        <view class="filter-heading">
          <text class="filter-label">对比年度</text>
          <text class="filter-meta">已选 {{ selectedYears.length }} 年</text>
        </view>
        <scroll-view scroll-x class="year-scroll">
          <view class="year-chips">
            <view v-for="year in availableYears" :key="year" class="year-chip"
              :class="{ 'year-chip--on': selectedYears.includes(year) }" role="button"
              :aria-pressed="selectedYears.includes(year)" @tap="$emit('toggle-year', year)">{{ year }}</view>
          </view>
        </scroll-view>

        <view class="mode-row">
          <view v-for="option in availableModes" :key="option.value" class="mode-chip"
            :class="{ 'mode-chip--on': currentMode === option.value }" role="button"
            :aria-pressed="currentMode === option.value" @tap="$emit('update-mode', option.value)">{{ option.label }}</view>
        </view>
        <text v-if="currentMode === 'cumulative'" class="filter-meta filter-period">
          {{ chart.cutoff ? '各年截至 ' + chart.cutoff + (chart.gaps?.length ? '（按完整月份对比）' : '') : '缺少日明细，暂无完整月份可比' }}
        </text>
        <text v-else-if="currentMode === 'full' && includesCurrent" class="filter-meta filter-period">往年为全年，今年为截至今日累计</text>
        <text v-else-if="currentMode === 'forecast'" class="filter-meta filter-period">今年为全年预测，往年为全年数据</text>
      </view>

      <view v-if="hasRows" class="panel chart-panel">
        <view class="card-head">
          <text class="card-title">{{ hasProfit ? '年度收益走势' : '年度营业额' }}</text>
          <text class="filter-meta">点柱查看明细</text>
        </view>
        <returns-combo-chart @select="showDetails" :labels="chart.labels" :revenue="chart.revenue" :profit="chart.profit"
          :estimated-revenue="chart.estimatedRevenue" :rate="chart.rate" :forecast="chart.forecast" />
      </view>

      <view v-if="hasRows" class="panel annual-panel">
        <view class="card-head">
          <text class="card-title">年度明细</text>
          <text class="estimate-link" role="button" @tap="$emit('settings', { month: currentMonth, scope: 'global' })">估算设置 ›</text>
        </view>
        <view v-if="hasEstimates" class="estimate-notice">标有「含估算」的营业额已计入未记录收入估算。点击年份可查看收款和估算明细。</view>
        <view class="annual-row annual-head">
          <text>年度</text>
          <text class="annual-number">营业额</text>
          <text class="annual-number">经营收益</text>
        </view>
        <view v-for="(row, index) in rows" :key="row.year" class="annual-row annual-item"
          role="button" @tap="showDetails(index)">
          <view class="annual-year">
            <text>{{ row.year }} <text class="annual-chevron" aria-hidden="true">›</text></text>
            <text v-if="row.isForecast" class="annual-caption">预测</text>
            <text v-else-if="row.mode === 'cumulative' && currentMode === 'full'" class="annual-caption">累计 {{ row.summary.cutoffDate.slice(5) }}</text>
          </view>
          <view class="annual-number">
            <text>{{ formatMoneyCents(row.summary.S) }}</text>
            <view v-if="row.summary.U > 0" class="estimate-badge">含估算 {{ formatMoneyCents(row.summary.U) }}</view>
          </view>
          <text class="annual-number" :class="{ 'cell-negative': row.summary.P < 0, 'cell-warn': row.summary.P == null }">
            {{ tableMoney(row.summary.P, true) }}
          </text>
        </view>
        <text v-if="rows.some(row => row.summary.P != null && !row.summary.costComplete)" class="table-note">部分年度成本未补齐，收益可能偏高。</text>
      </view>

      <returns-data-issues :rows="rows" :gaps="chart.gaps" @settings="$emit('settings', $event)"
        @backfill="$emit('backfill', $event)" />

      <view v-if="hasRows" class="panel bridge-panel">
        <view class="card-head">
          <view>
            <text class="card-title">变化拆解</text>
            <text class="card-sub">选择相邻年度，比较相同期间的营业额</text>
          </view>
        </view>
        <view v-if="pairOptions.length" class="pair-row">
          <view v-for="pair in pairOptions" :key="pair.join('-')" class="pair-chip"
            :class="{ 'pair-chip--on': activePair && pair[0] === activePair[0] && pair[1] === activePair[1] }"
            role="button" @tap="$emit('select-pair', pair[0], pair[1])">{{ pairLabel(pair) }}</view>
        </view>
        <view v-if="!hasDecomposition" class="empty-inline">{{ decomposition?.reason || '暂无可拆解的相邻年度' }}</view>
        <revenue-change-breakdown v-else :decomposition="decomposition" />
      </view>

      <view v-if="!availableYears.length && !loading" class="panel empty-panel">
        <text class="empty-title">暂无年度数据</text>
        <text class="empty-sub">录入收款后即可查看年度收益对比。</text>
      </view>
    </template>
  </view>
</template>

<style scoped lang="scss">
.analysis-section { padding: var(--ui-gap-sm) var(--ui-gutter) var(--ui-gap); }
.state-panel { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 14rpx; margin-top: 20rpx; padding: 44rpx 24rpx; border-radius: 22rpx; background: var(--app-card); color: var(--app-text-muted); font-size: var(--analysis-label); }
.state-panel--error { color: var(--app-danger); }
.retry-link { color: var(--app-link); font-weight: 700; }
.panel { margin-top: 16rpx; padding: var(--receipt-panel-padding); border: 1rpx solid var(--app-border); border-radius: var(--ui-radius); background: var(--app-card); }
.filter-heading, .card-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.card-title { display: block; color: var(--app-text); font-size: var(--analysis-heading); font-weight: 700; }
.card-sub { display: block; margin-top: 6rpx; color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.4; }
.filter-label { color: var(--app-text); font-size: var(--analysis-body); font-weight: 700; }
.filter-meta { color: var(--app-text-muted); font-size: var(--analysis-body); line-height: 1.4; }
.filter-period { display: block; margin-top: 12rpx; }
.year-scroll { width: 100%; margin-top: 12rpx; white-space: nowrap; }
.year-chips { display: inline-flex; gap: 8rpx; }
.year-chip { padding: 10rpx 18rpx; border: 1rpx solid var(--app-border); border-radius: 14rpx; background: var(--app-surface); color: var(--app-text-2); font-size: var(--analysis-body); font-weight: 600; }
.year-chip--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); }
.mode-row { display: flex; gap: 8rpx; margin-top: 16rpx; }
.mode-chip { flex: 1; padding: 12rpx 0; border: 1rpx solid transparent; border-radius: 14rpx; background: var(--app-surface-2); color: var(--app-text-2); text-align: center; font-size: var(--analysis-body); font-weight: 600; white-space: nowrap; }
.mode-chip--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); }
.estimate-link { padding: 6rpx 0 6rpx 12rpx; font-size: var(--analysis-body); font-weight: 600; color: var(--app-link); }
.estimate-notice { margin-top: 14rpx; padding: 14rpx 18rpx; border-radius: 14rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-body); line-height: 1.5; }
.estimate-badge { width: fit-content; max-width: 100%; box-sizing: border-box; margin: 6rpx 0 0 auto; padding: 4rpx 8rpx; border-radius: 8rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-note); font-weight: 600; line-height: 1.4; }
.annual-row { display: grid; grid-template-columns: minmax(92rpx, .5fr) minmax(0, 1.14fr) minmax(0, 1fr); gap: 8rpx; align-items: center; }
.annual-head { margin-top: 16rpx; padding-bottom: 12rpx; color: var(--app-text-muted); font-size: var(--analysis-body); }
.annual-item { box-sizing: border-box; min-height: 76rpx; padding: 14rpx 0; border-top: 1rpx solid var(--app-border-light); color: var(--app-text); font-size: var(--analysis-body); }
.annual-year { color: var(--app-text); font-weight: 700; line-height: 1.25; }
.annual-chevron { color: var(--app-text-muted); font-weight: 400; }
.annual-caption { display: block; margin-top: 4rpx; color: var(--app-text-muted); font-size: var(--analysis-note); font-weight: 400; }
.annual-number { text-align: right; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.cell-negative { color: var(--app-danger); }
.cell-warn { color: var(--app-warn-text); }
.table-note { display: block; margin-top: 10rpx; color: var(--app-warn-text); font-size: var(--analysis-body); line-height: 1.45; }
.pair-row { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 18rpx; }
.pair-chip { padding: 10rpx 18rpx; border: 1rpx solid var(--app-border); border-radius: 12rpx; background: var(--app-surface); color: var(--app-text-2); font-size: var(--analysis-body); }
.pair-chip--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); font-weight: 700; }
.empty-inline { padding: 34rpx 0 8rpx; color: var(--app-text-muted); font-size: var(--analysis-body); text-align: center; line-height: 1.5; }
.empty-panel { text-align: center; }
.empty-title { display: block; color: var(--app-text); font-size: var(--analysis-title); font-weight: 700; }
.empty-sub { display: block; margin-top: 8rpx; color: var(--ui-explain); font-size: var(--analysis-body); }

</style>
