<script setup>
import { computed } from 'vue';
import ReturnsComboChart from './ReturnsComboChart.vue';
import RevenueWaterfallChart from './RevenueWaterfallChart.vue';
import {
  formatMoneyCents, formatPercentValue, formatSignedMoneyCents
} from '../../services/business-analysis/money.js';

const props = defineProps({
  rows: { type: Array, default: () => [] },
  chart: { type: Object, default: () => ({ labels: [], revenue: [], profit: [], rate: [], forecast: [] }) },
  availableYears: { type: Array, default: () => [] },
  selectedYears: { type: Array, default: () => [] },
  currentYear: { type: Number, required: true },
  currentMode: { type: String, default: 'cumulative' },
  pairOptions: { type: Array, default: () => [] },
  activePair: { type: Array, default: null },
  decomposition: { type: Object, default: null },
  loading: Boolean,
  error: { type: String, default: '' }
});
const emit = defineEmits(['toggle-year', 'update-mode', 'select-pair', 'retry']);

const modeOptions = [
  { value: 'cumulative', label: '当年累计' },
  { value: 'forecast', label: '全年预测' }
];
const includesCurrent = computed(() => props.selectedYears.includes(String(props.currentYear)));
const hasRows = computed(() => props.rows.length > 0);
const hasDecomposition = computed(() => Boolean(props.decomposition?.available));

function pairLabel(pair) {
  return `${pair[0]} → ${pair[1]}`;
}
function countText(value) {
  return `${value} 笔`;
}
function tableMoney(value, pending = false) {
  if (value == null) return pending ? '待配置' : '—';
  return formatMoneyCents(value);
}
</script>

<template>
  <view class="analysis-section returns-section">
    <view class="section-head">
      <view>
        <text class="section-kicker">经营分析</text>
        <text class="section-title">收益对比</text>
      </view>
      <text class="section-badge">年度</text>
    </view>

    <view v-if="loading && !rows.length" class="state-panel"><wd-loading size="16" /><text>正在加载年度数据…</text></view>
    <view v-else-if="error" class="state-panel state-panel--error">
      <text class="error">{{ error }}</text><text class="retry-link" role="button" @tap="$emit('retry')">重试</text>
    </view>
    <template v-else>
      <view class="year-panel">
        <view class="year-panel-head">
          <text class="card-title">选择年度</text>
          <text class="card-sub">默认展示最近四个有数据年度，至少保留一个</text>
        </view>
        <scroll-view scroll-x class="year-scroll">
          <view class="year-chips">
            <view v-for="year in availableYears" :key="year" class="year-chip"
              :class="{ 'year-chip--on': selectedYears.includes(year) }" role="button"
              @tap="$emit('toggle-year', year)">
              <text v-if="selectedYears.includes(year)" class="year-check">✓</text>{{ year }}
            </view>
          </view>
        </scroll-view>
        <view v-if="!availableYears.length" class="empty-inline">暂无可用于年度对比的收款数据。</view>
      </view>

      <view v-if="hasRows" class="mode-card">
        <view class="mode-head">
          <text class="mode-label">当前年度口径</text>
          <text v-if="includesCurrent" class="mode-hint">{{ currentMode === 'forecast' ? '全年预测对比去年全年' : '当年累计对比去年同期' }}</text>
          <text v-else class="mode-hint">选择 {{ currentYear }} 年后可切换累计 / 全年预测</text>
        </view>
        <view v-if="includesCurrent" class="mode-row">
          <view v-for="option in modeOptions" :key="option.value" class="mode-chip"
            :class="{ 'mode-chip--on': currentMode === option.value }" role="button"
            @tap="$emit('update-mode', option.value)">{{ option.label }}</view>
        </view>
        <view v-if="currentMode === 'forecast' && includesCurrent" class="forecast-note">当前年度为预测值，其他年度为全年实际值；预测值不参与量价拆解。</view>
      </view>

      <view v-if="hasRows" class="panel chart-panel">
        <view class="card-head">
          <view>
            <text class="card-title">年度组合图</text>
            <text class="card-sub">柱状图为营业额与经营收益，折线为收益率（右轴）</text>
          </view>
        </view>
        <returns-combo-chart :labels="chart.labels" :revenue="chart.revenue" :profit="chart.profit"
          :rate="chart.rate" :forecast="chart.forecast" />
        <view v-if="includesCurrent && currentMode === 'cumulative'" class="chart-note">当前年度柱为截至今日的累计，其他年度为全年，比较时请留意口径。</view>
      </view>

      <view v-if="hasRows" class="panel table-panel">
        <view class="card-head">
          <view>
            <text class="card-title">年度明细</text>
            <text class="card-sub">左右滑动查看完整指标</text>
          </view>
        </view>
        <scroll-view scroll-x class="table-scroll">
          <view class="annual-table">
            <view class="table-row table-head">
              <text class="cell cell-year">年份</text>
              <text class="cell cell-money">营业额</text>
              <text class="cell cell-money">商品毛利</text>
              <text class="cell cell-money">经营成本</text>
              <text class="cell cell-money">经营收益</text>
              <text class="cell cell-rate">收益率</text>
              <text class="cell cell-money">月均收益</text>
            </view>
            <view v-for="row in rows" :key="row.year" class="table-row">
              <view class="cell cell-year">
                <text class="year-cell">{{ row.year }}</text>
                <text v-if="row.isForecast" class="forecast-tag">预测</text>
                <text v-else-if="row.isCurrent && row.mode === 'cumulative'" class="forecast-tag forecast-tag--cum">累计</text>
              </view>
              <text class="cell cell-money">{{ formatMoneyCents(row.summary.S) }}</text>
              <text class="cell cell-money" :class="{ 'cell-warn': row.summary.G == null }">{{ tableMoney(row.summary.G, true) }}</text>
              <text class="cell cell-money">{{ formatMoneyCents(row.summary.C) }}</text>
              <text class="cell cell-money" :class="{ 'cell-negative': row.summary.P < 0, 'cell-warn': row.summary.P == null }">{{ tableMoney(row.summary.P, true) }}</text>
              <text class="cell cell-rate">{{ formatPercentValue(row.summary.profitRate) }}</text>
              <text class="cell cell-money">{{ tableMoney(row.summary.monthlyAvgProfit) }}</text>
            </view>
          </view>
        </scroll-view>
        <view v-if="rows.some((row) => !row.summary.costComplete)" class="table-note">部分年度成本配置不完整，收益仅按已配置成本测算，可能高估。</view>
        <view v-if="rows.some((row) => row.summary.G == null)" class="table-note">部分年度参考毛利率待配置，商品毛利与经营收益暂不能计算。</view>
      </view>

      <view v-if="hasRows" class="panel bridge-panel">
        <view class="card-head">
          <view>
            <text class="card-title">变化拆解</text>
            <text class="card-sub">选择相邻年度，仅使用相同周期的已记录收入与笔数</text>
          </view>
        </view>
        <view v-if="pairOptions.length" class="pair-row">
          <view v-for="pair in pairOptions" :key="pair.join('-')" class="pair-chip"
            :class="{ 'pair-chip--on': activePair && pair[0] === activePair[0] && pair[1] === activePair[1] }"
            role="button" @tap="$emit('select-pair', pair[0], pair[1])">{{ pairLabel(pair) }}</view>
        </view>
        <view v-if="!hasDecomposition" class="empty-inline">{{ decomposition?.reason || '暂无可拆解的相邻年度' }}</view>
        <template v-else>
          <view class="bridge-metrics">
            <view class="bridge-metric">
              <text class="metric-label">营业额变化</text>
              <text class="metric-value" :class="{ 'cell-negative': decomposition.delta < 0 }">{{ formatSignedMoneyCents(decomposition.delta) }}</text>
              <text class="metric-note">{{ formatMoneyCents(decomposition.baselineR) }} → {{ formatMoneyCents(decomposition.currentR) }}</text>
            </view>
            <view class="bridge-metric">
              <text class="metric-label">收款笔数</text>
              <text class="metric-value">{{ countText(decomposition.baselineN) }} → {{ countText(decomposition.currentN) }}</text>
              <text class="metric-note">笔数影响 {{ formatSignedMoneyCents(decomposition.countEffect) }}</text>
            </view>
            <view class="bridge-metric">
              <text class="metric-label">客单价</text>
              <text class="metric-value">{{ formatMoneyCents(decomposition.baselineTicket) }} → {{ formatMoneyCents(decomposition.currentTicket) }}</text>
              <text class="metric-note">客单价影响 {{ formatSignedMoneyCents(decomposition.ticketEffect) }}</text>
            </view>
          </view>
          <revenue-waterfall-chart :baseline-cents="decomposition.baselineR"
            :count-effect-cents="decomposition.countEffect" :ticket-effect-cents="decomposition.ticketEffect"
            :current-cents="decomposition.currentR" />
          <text class="formula-note">笔数影响 =（本期笔数 − 上期笔数）× 上期客单价；客单价影响 = 收入差额 − 笔数影响。两项之和等于收入差额，估算收入未参与。</text>
        </template>
      </view>

      <view v-if="!availableYears.length && !loading" class="panel empty-panel">
        <text class="empty-title">暂无年度数据</text>
        <text class="empty-sub">录入收款后即可查看年度收益对比。</text>
      </view>
    </template>
  </view>
</template>

<style scoped lang="scss">
.analysis-section { padding: 0 24rpx 28rpx; }
.section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16rpx; padding: 24rpx 2rpx 18rpx; }
.section-kicker { display: block; color: var(--app-text-muted); font-size: 24rpx; letter-spacing: 1rpx; }
.section-title { display: block; margin-top: 4rpx; color: var(--app-text); font-size: 42rpx; font-weight: 800; }
.section-badge { flex-shrink: 0; padding: 8rpx 18rpx; border-radius: 999rpx; background: var(--app-brand-bg); color: var(--app-brand-strong); font-size: 24rpx; font-weight: 700; }
.state-panel { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 14rpx; margin-top: 20rpx; padding: 44rpx 24rpx; border-radius: 22rpx; background: var(--app-card); color: var(--app-text-muted); font-size: 28rpx; }
.state-panel--error { color: var(--app-danger); }
.retry-link { color: var(--app-link); font-weight: 700; }
.year-panel, .mode-card, .panel { margin-top: 16rpx; padding: 24rpx; border: 1rpx solid var(--app-border); border-radius: 24rpx; background: var(--app-card); }
.year-panel-head, .mode-head, .card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16rpx; }
.card-title { display: block; color: var(--app-text); font-size: 32rpx; font-weight: 700; }
.card-sub { display: block; margin-top: 6rpx; color: var(--app-text-muted); font-size: 23rpx; line-height: 1.4; }
.year-scroll { width: 100%; margin-top: 16rpx; white-space: nowrap; }
.year-chips { display: inline-flex; gap: 10rpx; }
.year-chip { padding: 12rpx 22rpx; border: 1rpx solid var(--app-border); border-radius: 999rpx; background: var(--app-surface); color: var(--app-text-2); font-size: 27rpx; font-weight: 600; }
.year-chip--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); }
.year-check { margin-right: 6rpx; font-size: 22rpx; }
.mode-row { display: flex; gap: 10rpx; margin-top: 16rpx; }
.mode-chip { flex: 1; padding: 14rpx 0; border-radius: 14rpx; background: var(--app-surface-2); color: var(--app-text-2); text-align: center; font-size: 27rpx; font-weight: 600; }
.mode-chip--on { background: var(--app-brand-bg); color: var(--app-brand-strong); box-shadow: inset 0 0 0 1rpx var(--app-brand-border); }
.mode-label { color: var(--app-text); font-size: 27rpx; font-weight: 700; }
.mode-hint { color: var(--app-text-muted); font-size: 23rpx; line-height: 1.4; text-align: right; }
.forecast-note { margin-top: 14rpx; padding: 14rpx 16rpx; border-radius: 12rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: 24rpx; line-height: 1.45; }
.chart-note { margin-top: 8rpx; color: var(--app-warn-text); font-size: 23rpx; line-height: 1.45; }
.table-scroll { width: 100%; margin-top: 18rpx; }
.annual-table { min-width: 1120rpx; }
.table-row { display: flex; align-items: center; min-height: 72rpx; border-bottom: 1rpx solid var(--app-border-light); color: var(--app-text); font-size: 25rpx; }
.table-head { min-height: 60rpx; color: var(--app-text-muted); font-size: 23rpx; }
.cell { box-sizing: border-box; flex-shrink: 0; padding: 8rpx 10rpx; text-align: right; font-variant-numeric: tabular-nums; }
.cell-year { display: flex; align-items: center; gap: 8rpx; width: 150rpx; text-align: left; font-weight: 700; }
.cell-money { width: 172rpx; }
.cell-rate { width: 120rpx; }
.year-cell { color: var(--app-text); }
.forecast-tag { padding: 2rpx 8rpx; border-radius: 6rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: 20rpx; }
.forecast-tag--cum { background: var(--app-surface-2); color: var(--app-text-muted); }
.cell-negative { color: var(--app-danger); }
.cell-warn { color: var(--app-warn-text); }
.table-note { margin-top: 14rpx; color: var(--app-warn-text); font-size: 23rpx; line-height: 1.45; }
.pair-row { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 18rpx; }
.pair-chip { padding: 10rpx 18rpx; border: 1rpx solid var(--app-border); border-radius: 12rpx; background: var(--app-surface); color: var(--app-text-2); font-size: 25rpx; }
.pair-chip--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); font-weight: 700; }
.empty-inline { padding: 34rpx 0 8rpx; color: var(--app-text-muted); font-size: 26rpx; text-align: center; line-height: 1.5; }
.bridge-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12rpx; margin-top: 18rpx; }
.bridge-metric { display: flex; flex-direction: column; gap: 6rpx; min-width: 0; padding: 16rpx; border-radius: 16rpx; background: var(--app-surface); }
.metric-label { color: var(--app-text-muted); font-size: 23rpx; }
.metric-value { color: var(--app-text); font-size: 27rpx; line-height: 1.35; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.metric-note { color: var(--app-text-muted); font-size: 21rpx; line-height: 1.4; overflow-wrap: anywhere; }
.formula-note { display: block; margin-top: 10rpx; color: var(--app-text-muted); font-size: 22rpx; line-height: 1.5; }
.empty-panel { text-align: center; }
.empty-title { display: block; color: var(--app-text); font-size: 30rpx; font-weight: 700; }
.empty-sub { display: block; margin-top: 8rpx; color: var(--app-text-muted); font-size: 25rpx; }
@media (max-width: 360px) {
  .bridge-metrics { grid-template-columns: 1fr; }
}
</style>
