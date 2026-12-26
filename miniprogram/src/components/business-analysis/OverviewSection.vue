<script setup>
import { computed, ref, watch } from 'vue';
import ReceiptChart from '../ReceiptChart.vue';
import ReceiptPeriodPicker from '../ReceiptPeriodPicker.vue';
import AnalysisSettingsSheet from './AnalysisSettingsSheet.vue';
import { formatMoneyCents, formatPercentBps, formatPercentValue, formatSignedMoneyCents, roundDiv } from '../../services/business-analysis/money.js';
import { rateChangeText, valueChangeText } from '../../services/business-analysis/comparison.js';
import { metricDetails, revenueLabel } from '../../services/business-analysis/metric-details.js';
import { COST_LABELS } from '../../services/business-analysis/costs.js';
import { naturalDays, shiftMonth } from '../../services/business-analysis/settings.js';

const props = defineProps({
  data: { type: Object, default: null },
  today: { type: String, required: true },
  loading: Boolean,
  error: { type: String, default: '' },
  monthLoading: Boolean,
  monthError: { type: String, default: '' },
  filters: { type: Object, required: true },
  currentMonth: { type: String, required: true },
  earliestMonth: { type: String, default: '2020-01' },
  missingChannels: { type: Array, default: () => [] },
  settings: { type: Array, default: () => [] },
  saveSettings: { type: Function, required: true }
});
const emit = defineEmits(['backfill', 'costs', 'update-month', 'update-mode', 'retry', 'retry-month']);
const pickerRef = ref(null);
const selectedIndex = ref(-1);
const caliberVisible = ref(false);
const settingsVisible = ref(false);

const modeOptions = [
  { value: 'cumulative', label: '累计测算' },
  { value: 'forecast', label: '全月预测' }
];
const summary = computed(() => props.data?.summary || null);
const fullCost = computed(() => summary.value?.cost.rows.reduce((sum, row) =>
  sum + (row.included ? row.fullAmountCents : 0), 0));
const comparison = computed(() => props.data?.comparison || null);
const isHistorical = computed(() => Boolean(props.data && !props.data.isCurrent));
const canPrev = computed(() => Boolean(props.data) && props.data.month > props.earliestMonth);
const canNext = computed(() => Boolean(props.data) && props.data.month < props.currentMonth);
const daysInPeriod = computed(() => {
  if (!props.data) return 1;
  return props.data.mode === 'cumulative' ? Number(props.today.slice(8)) : naturalDays(props.data.month);
});

function previousMonth() {
  if (canPrev.value) emit('update-month', shiftMonth(props.data.month, -1));
}
function nextMonth() {
  if (canNext.value) emit('update-month', shiftMonth(props.data.month, 1));
}
function openPicker() {
  pickerRef.value?.open();
}
function returnCurrent() {
  emit('update-month', props.currentMonth);
  emit('update-mode', 'cumulative');
}
function setMode(mode) {
  if (props.data?.isCurrent) emit('update-mode', mode);
}
const focusMetric = ref('');
const threeMetrics = computed(() => {
  if (!summary.value) return [];
  const s = summary.value;
  const reference = s.referenceMargin;
  const referenceText = !reference ? '参考毛利率待配置'
    : reference.type === 'recorded' ? '已录入加权毛利率' : '兜底毛利率';
  return [
    {
      key: 'revenue', label: revenueLabel(s), value: formatMoneyCents(s.S),
      note: s.U > 0 ? `含未记录收入估算 ${formatMoneyCents(s.U)}` : s.isForecast ? '按预计收款计算' : '按已记录收款计算'
    },
    {
      key: 'profit', label: '商品毛利估算', value: s.G == null ? '待配置' : formatMoneyCents(s.G),
      note: s.G == null ? '参考毛利率待配置' : referenceText
    },
    {
      key: 'cost', label: '经营成本', value: formatMoneyCents(s.C),
      note: s.costComplete ? '已完整配置' : '部分成本 · 待补全'
    }
  ];
});

const coreMetrics = computed(() => {
  if (!summary.value) return [];
  const s = summary.value;
  const c = props.data.comparison;
  const ticket = s.N > 0 ? roundDiv(s.R, s.N) : null;
  const daily = s.S == null ? null : roundDiv(s.S, daysInPeriod.value);
  const countChange = c.people.delta == null ? '—'
    : c.people.delta === 0 ? '持平'
      : `${c.people.delta > 0 ? '+' : '−'}${Math.abs(c.people.delta)} 笔${c.people.percent == null ? '' : `（${c.people.percent > 0 ? '+' : '−'}${Math.abs(c.people.percent).toFixed(1)}%）`}`;
  return [
    { key: 'people', label: s.isForecast ? '预计收款笔数' : '收款笔数', value: `${s.N} 笔`, change: countChange },
    { key: 'ticket', label: s.isForecast ? '预计客单价' : '客单价', value: formatMoneyCents(ticket), change: valueChangeText(c.ticket) },
    { key: 'margin', label: '综合毛利率', value: formatPercentValue(s.grossMarginRate), change: rateChangeText(s.grossMarginRate, props.data.baseline.grossMarginRate) },
    { key: 'daily', label: '日均营业额', value: formatMoneyCents(daily), change: valueChangeText(c.daily) }
  ];
});

const profitChange = computed(() => props.data?.comparison.profit || null);
const profitChangeText = computed(() => {
  const change = profitChange.value;
  if (!change || change.delta == null) return '暂无可比';
  if (change.text === '持平') return '持平';
  return `${change.text}（${formatSignedMoneyCents(change.delta)}）`;
});
const profitTone = computed(() => {
  if (!summary.value || summary.value.P == null) return 'warn';
  return summary.value.P < 0 ? 'bad' : 'good';
});

const trendSeries = computed(() => {
  const trend = props.data?.trend;
  if (!trend) return [];
  return [
    { key: 'revenue', label: '已记录收款', color: '#0f766e', points: trend.revenuePoints },
    { key: 'profit', label: '商品毛利估算', color: '#b45309', points: trend.profitPoints }
  ];
});
const trendHasData = computed(() => Boolean(props.data?.trend?.days.some((day) => day.hasData)));
const selectedDay = computed(() => selectedIndex.value >= 0 ? props.data?.trend?.days[selectedIndex.value] : null);
const trendDetail = computed(() => {
  const day = selectedDay.value;
  if (!day) return '';
  if (!day.hasData) return `${day.label}暂无日明细`;
  return `${day.label}：已记录 ${formatMoneyCents(day.R)}，${revenueLabel(day)} ${formatMoneyCents(day.S)}，商品毛利 ${formatMoneyCents(day.G)}`;
});
watch(() => [props.data?.month, props.data?.mode], () => { selectedIndex.value = -1; });

const detail = computed(() => {
  const s = summary.value;
  if (!s) return null;
  const key = focusMetric.value;
  const metric = key === 'net'
    ? { label: s.isForecast ? '预计经营收益' : '经营收益（估算）', value: s.P == null ? '待配置' : formatMoneyCents(s.P) }
    : [...threeMetrics.value, ...coreMetrics.value].find((item) => item.key === key);
  const { formula, rows } = metricDetails(key, s, daysInPeriod.value);
  const period = s.isForecast ? s.month + ' 全月预测' : s.cutoffDate ? '截至 ' + s.cutoffDate : s.month + ' 整月';
  return {
    title: metric?.label || '计算口径',
    value: metric?.value,
    formula,
    rows: [['统计期间', period], ...rows].map(([label, value]) => ({ label, value }))
  };
});

function openMetric(key) {
  focusMetric.value = key;
  caliberVisible.value = true;
}
function openSettings() {
  caliberVisible.value = false;
  settingsVisible.value = true;
}
</script>

<template>
  <view class="analysis-section overview-section">
    <view class="period-row">
      <view class="period-btn" :class="{ 'period-btn--disabled': !canPrev }" role="button" aria-label="上一个月" @tap="previousMonth">‹</view>
      <view class="period-label" role="button" @tap="openPicker">
        {{ data?.month || filters.month }} ▾
      </view>
      <view class="period-btn" :class="{ 'period-btn--disabled': !canNext }" role="button" aria-label="下一个月" @tap="nextMonth">›</view>
      <text v-if="isHistorical" class="period-reset" role="button" @tap="returnCurrent">返回当前月</text>
    </view>
    <receipt-period-picker ref="pickerRef" :model-value="filters.month" :today="today" :earliest="earliestMonth"
      precision="month" title="选择月份" :trigger="false" @update:model-value="$emit('update-month', $event)" />

    <view v-if="data?.isCurrent" class="mode-row">
      <view v-for="option in modeOptions" :key="option.value" class="mode-chip"
        :class="{ 'mode-chip--on': filters.mode === option.value }" role="button"
        @tap="setMode(option.value)">{{ option.label }}</view>
    </view>

    <view v-if="loading && !data" class="state-panel"><wd-loading size="16" /><text>正在加载经营概览…</text></view>
    <view v-else-if="error" class="state-panel state-panel--error">
      <text class="error">{{ error }}</text><text class="retry-link" role="button" @tap="$emit('retry')">重试</text>
    </view>
    <view v-else-if="!data" class="state-panel">
      <wd-loading size="16" /><text>{{ monthError || '正在加载该月日明细…' }}</text>
      <text v-if="monthError" class="retry-link" role="button" @tap="$emit('retry-month')">重试</text>
    </view>
    <template v-else>
      <view v-if="monthError" class="inline-error">
        <text>{{ monthError }}</text><text class="retry-link" role="button" @tap="$emit('retry-month')">重试</text>
      </view>
      <view class="shortcut-row">
        <view class="shortcut-button" role="button" @tap="openSettings">
          <text>分析设置</text><text aria-hidden="true">›</text>
        </view>
        <view class="shortcut-button" role="button" @tap="$emit('costs', '')">
          <text>费用配置</text><text aria-hidden="true">›</text>
        </view>
      </view>
      <view class="profit-card" :class="'profit-card--' + profitTone">
        <view class="profit-card-head">
          <text class="profit-card-label" role="button" @tap="openMetric('net')">{{ summary.isForecast ? '预计经营收益' : '经营收益（估算）' }} ⓘ</text>
          <text v-if="summary.isForecast" class="estimate-badge">预测</text>
          <text v-else-if="summary.U > 0" class="estimate-badge">估算</text>
        </view>
        <view class="profit-value" :class="{ 'profit-value--negative': summary.P < 0 }">
          {{ summary.P == null ? '待配置' : formatMoneyCents(summary.P) }}
        </view>
        <view class="profit-sub">
          <text>收益率 {{ formatPercentValue(summary.profitRate) }}</text>
          <text class="profit-compare" :class="'tone--' + (profitChange?.direction || 'none')">{{ comparison.label }} {{ profitChangeText }}</text>
        </view>
        <view class="profit-meta">
          <text>统计截止 {{ summary.cutoffDate || '完整月份' }}</text>
          <text>{{ summary.costComplete ? '已覆盖已配置成本' : '仅按已配置成本测算，可能高估' }}</text>
        </view>
        <view class="sample-detail" role="button" @tap="openMetric('profit')">
          <text>已填毛利 {{ summary.coverage.coveredCount }}/{{ summary.coverage.totalCount }} 笔 · 销售额覆盖 {{ formatPercentValue(summary.coverage.sales, 1) }} ›</text>
          <text v-if="summary.referenceMarginBps != null">参考毛利率 {{ formatPercentBps(summary.referenceMarginBps) }} · {{ summary.referenceMargin?.type === 'recorded' ? '已录入样本加权' : '采用兜底设置' }}</text>
          <text v-if="summary.U > 0" class="sample-alert" @tap.stop="openMetric('revenue')">含未记录收入估算 {{ formatMoneyCents(summary.U) }}（{{ formatPercentBps(summary.rBps) }}），未计入收款 ›</text>
          <text v-if="summary.referenceMarginBps != null && summary.coverage.sales != null && summary.coverage.sales < 1" class="sample-alert">未填毛利部分按参考毛利率估算</text>
        </view>
        <view v-if="data.isCurrent && !summary.isForecast" class="profit-meta" @tap="$emit('costs', '')">整月预计成本 {{ formatMoneyCents(fullCost) }} ›</view>
        <view v-if="!summary.costComplete" class="profit-reasons">
          <text v-for="key in summary.cost.missingCategories" :key="key" class="reason-chip" role="button" @tap="$emit('costs', key)">补充{{ COST_LABELS[key] }} ›</text>
        </view>
        <text v-if="summary.G == null" class="link-btn" role="button" @tap="openSettings">设置兜底毛利率 ›</text>
        <view v-if="summary.reasons.length" class="profit-reasons">
          <text v-for="reason in summary.reasons" :key="reason" class="reason-chip">{{ reason }}</text>
        </view>
      </view>

      <view v-for="channel in missingChannels" :key="channel" class="inline-warn" role="button"
        @tap="$emit('backfill', { month: filters.month, channel })">{{ channel }}仅有月汇总 · 补录日明细 ›</view>
      <view class="metric-three">
        <view v-for="metric in threeMetrics" :key="metric.key" class="metric-three-item" role="button" @tap="openMetric(metric.key)">
          <text class="metric-label">{{ metric.label }} ⓘ</text>
          <text class="metric-value">{{ metric.value }}</text>
          <text class="metric-note">{{ metric.note }}</text>
        </view>
      </view>

      <view class="metric-four">
        <view v-for="metric in coreMetrics" :key="metric.key" class="metric-four-item" role="button" @tap="openMetric(metric.key)">
          <text class="metric-label">{{ metric.label }} ⓘ</text>
          <text class="metric-value metric-value--small">{{ metric.value }}</text>
          <text class="metric-change">{{ metric.change }}</text>
        </view>
      </view>

      <view class="panel trend-panel">
        <view class="card-head">
          <view>
            <text class="card-title">经营走势</text>
            <text class="card-sub">按日展示已记录收款与商品毛利估算</text>
          </view>
          <text class="link-btn" role="button" @tap="openMetric('')">计算口径 ›</text>
        </view>
        <view class="trend-legend">
          <text><text class="legend-dot legend-revenue" />已记录收款</text>
          <text><text class="legend-dot legend-profit" />商品毛利估算</text>
        </view>
        <template v-if="trendHasData">
          <receipt-chart :labels="data.trend.labels" :series="trendSeries" :selected-index="selectedIndex"
            :area="false" :selectable="true" @select="selectedIndex = $event" />
          <view v-if="trendDetail" class="trend-detail">{{ trendDetail }}</view>
          <view v-else class="trend-hint">点击数据点查看当日数值</view>
          <view v-if="data.trend.incomplete" class="inline-warn">部分渠道仅有月汇总（{{ data.trend.monthlyOnlyChannels.join('、') }}），未计入日曲线。</view>
        </template>
        <view v-else class="empty-inline">所选月份暂无日明细，无法绘制日曲线。</view>
      </view>

      <view class="panel channel-panel">
        <view class="card-head">
          <view>
            <text class="card-title">渠道结构</text>
            <text class="card-sub">按{{ revenueLabel(summary) }}计算占比</text>
          </view>
        </view>
        <view v-for="row in data.channelRows" :key="row.key" class="channel-row">
          <view class="channel-head">
            <view class="channel-name">
              <text class="channel-dot" :style="{ backgroundColor: row.color }" />
              <text>{{ row.label }}</text>
            </view>
            <view class="channel-values">
              <text class="channel-amount">{{ formatMoneyCents(row.cents) }}</text>
              <text class="channel-share">{{ formatPercentValue(row.share, 1) }}</text>
            </view>
          </view>
          <view class="channel-bar">
            <view v-if="row.share > 0" class="channel-bar-fill" :style="{ width: (row.share * 100).toFixed(2) + '%', backgroundColor: row.color }" />
          </view>
        </view>
        <view v-if="summary.revenueEstimationStopped" class="channel-note" role="button" @tap="openSettings">
          已从 {{ summary.missingRevenueStopMonth }} 起停止估算未记录收入。查看设置 ›
        </view>
      </view>

      <view class="panel insight-panel">
        <view class="card-head">
          <text class="card-title">经营结论</text>
          <text class="card-sub">规则化提示，不代表确定原因</text>
        </view>
        <view v-for="(insight, index) in data.insights" :key="index" class="insight-row" :class="'insight-row--' + insight.tone">
          <text class="insight-index">{{ index + 1 }}</text>
          <text class="insight-text">{{ insight.text }}</text>
        </view>
      </view>
    </template>

    <wd-popup v-model="caliberVisible" position="bottom" root-portal round safe-area-inset-bottom :z-index="950">
      <view v-if="detail" class="caliber-sheet">
        <view class="sheet-head">
          <text class="sheet-title">{{ detail.title }}</text>
          <view class="sheet-head-actions">
            <text v-if="!focusMetric || focusMetric === 'profit' || focusMetric === 'revenue'" class="sheet-action" role="button" @tap="openSettings">编辑口径</text>
            <text v-if="focusMetric === 'cost'" class="sheet-action" role="button" @tap="caliberVisible = false; $emit('costs', '')">费用配置</text>
            <text class="sheet-close" role="button" @tap="caliberVisible = false">关闭</text>
          </view>
        </view>
        <text v-if="detail.value" class="detail-result">{{ detail.value }}</text>
        <view class="detail-formula">{{ detail.formula }}</view>
        <view v-for="row in detail.rows" :key="row.label" class="caliber-row">
          <text class="caliber-label">{{ row.label }}</text>
          <text class="caliber-value">{{ row.value }}</text>
        </view>
      </view>
    </wd-popup>
    <analysis-settings-sheet v-model:visible="settingsVisible" :month="data?.month || filters.month" :settings="settings"
      :save-settings="saveSettings" />
  </view>
</template>

<style scoped lang="scss">
.analysis-section { padding: 16rpx 24rpx 28rpx; }
.period-row { display: flex; align-items: center; gap: 12rpx; min-height: 72rpx; padding: 8rpx 12rpx; border: 1rpx solid var(--app-border); border-radius: 20rpx; background: var(--app-card); }
.period-btn { display: flex; align-items: center; justify-content: center; flex: 0 0 56rpx; height: 56rpx; border-radius: 14rpx; background: var(--app-surface-2); color: var(--app-text); font-size: 34rpx; line-height: 1; }
.period-btn--disabled { opacity: .35; }
.period-label { flex: 1; min-width: 0; text-align: center; color: var(--app-text); font-size: 30rpx; font-weight: 700; }
.period-reset { flex-shrink: 0; padding: 0 8rpx; color: var(--app-link); font-size: 25rpx; font-weight: 600; }
.mode-row { display: flex; gap: 10rpx; margin-top: 14rpx; }
.mode-chip { flex: 1; padding: 14rpx 0; border-radius: 14rpx; background: var(--app-surface-2); color: var(--app-text-2); text-align: center; font-size: 27rpx; font-weight: 600; }
.mode-chip--on { background: var(--app-brand-bg); color: var(--app-brand-strong); box-shadow: inset 0 0 0 1rpx var(--app-brand-border); }
.state-panel { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 14rpx; margin-top: 20rpx; padding: 44rpx 24rpx; border-radius: 22rpx; background: var(--app-card); color: var(--app-text-muted); font-size: 28rpx; }
.state-panel--error { color: var(--app-danger); }
.retry-link { color: var(--app-link); font-weight: 700; }
.inline-error, .inline-warn { display: flex; justify-content: space-between; gap: 12rpx; margin-top: 14rpx; padding: 16rpx 20rpx; border-radius: 14rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: 25rpx; line-height: 1.5; }
.profit-card { margin-top: 18rpx; padding: 28rpx 26rpx 22rpx; border-radius: 28rpx; background: var(--app-profit-bg); border: 1rpx solid var(--app-border-soft); }
.profit-card--bad { background: var(--app-bad-bg); border-color: var(--app-danger-border); }
.profit-card--warn { background: var(--app-warn-bg); border-color: var(--app-warn-border); }
.profit-card-head { display: flex; align-items: center; gap: 10rpx; }
.profit-card-label { color: var(--app-text-2); font-size: 27rpx; font-weight: 600; }
.estimate-badge { padding: 3rpx 10rpx; border-radius: 8rpx; background: var(--app-warn-bg-2); color: var(--app-warn-text); font-size: 22rpx; font-weight: 700; }
.profit-value { margin-top: 8rpx; color: var(--app-brand-strong); font-size: 68rpx; line-height: 1.2; font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.profit-value--negative { color: var(--app-danger); }
.profit-sub { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx 20rpx; margin-top: 12rpx; color: var(--app-text); font-size: 27rpx; font-weight: 600; }
.profit-compare { padding: 4rpx 12rpx; border-radius: 10rpx; background: var(--app-card); font-size: 24rpx; }
.tone--up { color: var(--app-danger); }
.tone--down { color: var(--app-success); }
.tone--flat, .tone--none { color: var(--app-text-muted); }
.profit-meta { display: flex; flex-wrap: wrap; gap: 8rpx 18rpx; margin-top: 14rpx; color: var(--app-text-muted); font-size: 24rpx; line-height: 1.45; }
.profit-reasons { display: flex; flex-wrap: wrap; gap: 8rpx; margin-top: 12rpx; }
.reason-chip { padding: 4rpx 10rpx; border-radius: 8rpx; background: var(--app-card); color: var(--app-warn-text); font-size: 22rpx; }
.metric-three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14rpx; margin-top: 16rpx; }
.metric-three-item { display: flex; flex-direction: column; gap: 6rpx; min-width: 0; padding: 20rpx 16rpx; border: 1rpx solid var(--app-border-soft); border-radius: 20rpx; background: var(--app-card); }
.metric-label { color: var(--app-text-muted); font-size: 24rpx; line-height: 1.35; }
.metric-value { color: var(--app-text); font-size: 34rpx; line-height: 1.25; font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.metric-value--small { font-size: 30rpx; }
.metric-note { color: var(--app-text-muted); font-size: 22rpx; line-height: 1.35; }
.metric-four { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10rpx; margin-top: 14rpx; }
.metric-four-item { display: flex; flex-direction: column; gap: 6rpx; min-width: 0; padding: 16rpx 10rpx; border-radius: 16rpx; background: var(--app-surface); }
.metric-change { color: var(--app-text-muted); font-size: 21rpx; line-height: 1.3; overflow-wrap: anywhere; }
.panel { margin-top: 16rpx; }
.trend-panel, .channel-panel, .insight-panel { padding: 24rpx; }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16rpx; }
.card-title { display: block; color: var(--app-text); font-size: 32rpx; font-weight: 700; }
.card-sub { display: block; margin-top: 6rpx; color: var(--app-text-muted); font-size: 23rpx; line-height: 1.4; }
.link-btn { flex-shrink: 0; color: var(--app-link); font-size: 25rpx; font-weight: 600; }
.trend-legend { display: flex; flex-wrap: wrap; gap: 16rpx; margin: 18rpx 0 6rpx; color: var(--app-text-muted); font-size: 23rpx; }
.legend-dot { display: inline-block; width: 14rpx; height: 14rpx; margin-right: 6rpx; border-radius: 50%; }
.legend-revenue { background: #0f766e; }
.legend-profit { background: #b45309; }
.trend-detail { margin-top: 10rpx; padding: 14rpx 18rpx; border-radius: 12rpx; background: var(--app-surface); color: var(--app-text); font-size: 25rpx; line-height: 1.5; }
.trend-hint { margin-top: 10rpx; color: var(--app-text-muted); font-size: 24rpx; text-align: center; }
.empty-inline { padding: 44rpx 0 24rpx; color: var(--app-text-muted); font-size: 27rpx; text-align: center; }
.channel-row { margin-top: 22rpx; font-size: 26rpx; color: var(--app-text); }
.channel-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6rpx 16rpx; }
.channel-name { display: flex; align-items: center; gap: 8rpx; min-width: 0; overflow-wrap: anywhere; }
.channel-dot { flex: 0 0 12rpx; height: 12rpx; border-radius: 50%; }
.channel-values {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
  min-width: 0;
  margin-left: auto;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.channel-amount { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.channel-share { flex-shrink: 0; min-width: 6ch; color: var(--app-text-muted); white-space: nowrap; }
.channel-bar { margin-top: 9rpx; height: 10rpx; border-radius: 999rpx; background: var(--app-surface-2); overflow: hidden; }
.channel-bar-fill { height: 100%; min-width: 2rpx; border-radius: 999rpx; }
.channel-note { margin-top: 18rpx; color: var(--app-text-muted); font-size: 23rpx; line-height: 1.45; }
.insight-row { display: flex; align-items: flex-start; gap: 12rpx; margin-top: 16rpx; padding: 16rpx 18rpx; border-radius: 14rpx; background: var(--app-surface); }
.insight-row--bad { background: var(--app-bad-bg); }
.insight-row--warn { background: var(--app-warn-bg); }
.insight-row--good { background: var(--app-good-bg); }
.insight-index { flex: 0 0 34rpx; width: 34rpx; height: 34rpx; line-height: 34rpx; border-radius: 50%; background: var(--app-card); color: var(--app-text-2); font-size: 22rpx; font-weight: 700; text-align: center; }
.insight-text { flex: 1; color: var(--app-text); font-size: 26rpx; line-height: 1.55; }
.caliber-sheet { box-sizing: border-box; max-height: 78vh; overflow-y: auto; padding: 30rpx 28rpx calc(30rpx + env(safe-area-inset-bottom)); background: var(--app-card); }
.sheet-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18rpx; }
.sheet-title { color: var(--app-text); font-size: 36rpx; font-weight: 800; }
.sheet-head-actions { display: flex; align-items: center; gap: 18rpx; }
.sheet-action { color: var(--app-link); font-size: 25rpx; font-weight: 600; }
.sheet-close { color: var(--app-link); font-size: 27rpx; font-weight: 600; }
.caliber-row { display: flex; justify-content: space-between; gap: 18rpx; padding: 15rpx 0; border-bottom: 1rpx solid var(--app-border-light); font-size: 26rpx; line-height: 1.45; }
.caliber-label { flex: 0 0 45%; color: var(--app-text-muted); }
.caliber-value { flex: 1; color: var(--app-text); text-align: right; font-weight: 600; overflow-wrap: anywhere; }
.detail-result { display: block; font-size: 44rpx; font-weight: 800; color: var(--app-brand-strong); overflow-wrap: anywhere; }
.detail-formula { margin: 16rpx 0; padding: 16rpx 20rpx; border-radius: 14rpx; background: var(--app-surface); color: var(--app-text); font-size: 26rpx; line-height: 1.55; }
@media (max-width: 360px) {
  .metric-four { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .metric-three { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8rpx; }
  .metric-three-item { padding: 16rpx 10rpx; }
  .metric-value { font-size: 30rpx; }
}
.shortcut-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12rpx; margin-top: 14rpx; }
.shortcut-button { display: flex; align-items: center; justify-content: space-between; gap: 10rpx; min-height: 80rpx; padding: 0 20rpx; border: 1rpx solid var(--app-border); border-radius: 16rpx; background: var(--app-card); color: var(--app-brand-strong); font-size: 27rpx; font-weight: 700; }
.shortcut-button:active { background: var(--app-brand-bg); }
.sample-detail { display:flex; flex-direction:column; border-top:1rpx solid var(--app-border); margin-top:16rpx; padding-top:14rpx; gap:6rpx; font-size:24rpx; line-height:1.5; color:var(--app-text-2); }
.sample-alert,.reason-chip { color:#8a5a00; background:#fff4d6; border-radius:10rpx; padding:6rpx 10rpx; }
.overview-section .metric-three { grid-template-columns:repeat(2,minmax(0,1fr)); }
.metric-three-item:first-child { grid-column:1 / -1; }
.overview-section .metric-four { grid-template-columns:repeat(2,minmax(0,1fr)); }
.metric-value,.profit-value { white-space:nowrap; overflow-x:auto; }
.trend-hint,.channel-note { color:var(--app-warn-text); }
.caliber-sheet { max-height:78vh; overflow-y:auto; }
</style>
