<script setup>
import { computed, ref } from 'vue';
import ReceiptPeriodPicker from '../ReceiptPeriodPicker.vue';
import MarginSliderInput from './MarginSliderInput.vue';
import {
  formatMoneyCents, formatPercentBps, formatPercentValue, formatSignedMoneyCents, parseMoneyInput
} from '../../services/business-analysis/money.js';
import { naturalDays } from '../../services/business-analysis/settings.js';

const props = defineProps({
  view: { type: Object, default: null },
  filters: { type: Object, required: true },
  today: { type: String, required: true },
  currentMonth: { type: String, required: true },
  currentYear: { type: Number, required: true },
  loading: Boolean,
  error: { type: String, default: '' },
  setPeriod: { type: Function, required: true },
  setMarginBps: { type: Function, required: true }
});
const emit = defineEmits(['retry']);
const marginPickerRef = ref(null);
const monthPickerRef = ref(null);
// 编辑时保留原始字符串（包括末尾的小数点），只在结束编辑后格式化。
function useMoneyField(key, emptyValue) {
  const draft = ref(null);
  const text = computed(() => {
    if (draft.value !== null) return draft.value;
    const cents = props.filters[key];
    return cents == null || cents === emptyValue ? '' : (cents / 100).toFixed(2);
  });
  function input(event) {
    const value = event.detail.value;
    draft.value = value;
    if (value === '') {
      props.setPeriod('simulation', key, emptyValue);
      return;
    }
    const cents = parseMoneyInput(value.replace(/\.$/, ''));
    if (cents != null) props.setPeriod('simulation', key, cents);
  }
  function blur() {
    draft.value = null;
  }
  return { text, input, blur };
}
const { text: targetText, input: onTargetInput, blur: blurTarget } = useMoneyField('targetProfitCents', 0);
const { text: ticketText, input: onTicketInput, blur: blurTicket } = useMoneyField('manualTicketCents', null);

const simulationHelp = {
  margin: {
    title: '能赚多少？',
    content: '经营收益 = 营业额 × 毛利率 − 经营成本。可按月或按年试算，下面两项也会沿用这个毛利率。\n\n例如毛利率 20%，每月卖 3 万元，扣掉 4,000 元成本，能赚 2,000 元。'
  },
  target: {
    title: '想赚这么多，要卖多少？',
    content: '目标月营业额 =（月成本 + 目标月收益）÷ 模拟毛利率。按所选月份的营业天数和客单价，还能算出每天需要收多少笔。\n\n例如毛利率 20%，月成本 4,000 元。想赚 2,000 元，每月要卖 3 万元。'
  },
  balance: {
    title: '卖多少能保本？',
    content: '把目标月收益设为 0，就是盈亏平衡。月保本营业额 = 月成本 ÷ 模拟毛利率。月份和毛利率与「目标收益」一致。\n\n例如毛利率 20%，月成本 4,000 元。每月卖 2 万元就能保本。'
  }
};

function showHelp(key) {
  uni.showModal({ ...simulationHelp[key], showCancel: false, confirmText: '知道了' });
}

const periodOptions = [
  { value: 'month', label: '按月测算' },
  { value: 'year', label: '按年测算' }
];
const ticketModes = [
  { value: 'recorded', label: '沿用已记录客单价' },
  { value: 'manual', label: '手动输入' }
];
const periodType = computed(() => props.view?.periodType || props.filters.periodType);
const marginPickerValue = computed(() => periodType.value === 'year' ? props.filters.year : props.filters.month);
const marginPrecision = computed(() => periodType.value === 'year' ? 'year' : 'month');
const marginTitle = computed(() => periodType.value === 'year' ? '选择测算年份' : '选择测算月份');
const basisLabel = computed(() => {
  if (!props.view?.marginBase) return '';
  const current = props.view.periodType === 'month' ? props.view.monthIsCurrent : Number(props.filters.year) === props.currentYear;
  if (props.view.periodType === 'year') return current ? '基于全年预测营业额与成本' : '基于完整年度营业额与成本';
  return current ? '基于当前月全月预测营业额与成本' : '基于完整月份营业额与成本';
});
const defaultMarginNote = computed(() => {
  if (props.view?.defaultMarginBps != null) return `参考毛利率 ${formatPercentBps(props.view.defaultMarginBps)}（同周期已录入样本优先）`;
  return '参考毛利率待配置；当前模拟按 0% 起算，可拖动滑块或输入模拟值';
});
const costIncomplete = computed(() => props.view?.monthSummary?.costComplete === false
  || props.view?.marginBase?.costComplete === false);

function setMarginPeriod(value) {
  props.setPeriod('simulation', 'periodType', periodType.value);
  if (periodType.value === 'year') props.setPeriod('simulation', 'year', value);
  else {
    props.setPeriod('simulation', 'month', value);
    props.setPeriod('simulation', 'year', value.slice(0, 4));
  }
}
function setMarginType(value) {
  if (value === periodType.value) return;
  props.setPeriod('simulation', 'periodType', value);
}
function openMarginPicker() {
  marginPickerRef.value?.open();
}
function openMonthPicker() {
  monthPickerRef.value?.open();
}
function setMonth(value) {
  props.setPeriod('simulation', 'month', value);
  if (periodType.value === 'month') props.setPeriod('simulation', 'year', value.slice(0, 4));
}
function setTicketMode(value) {
  props.setPeriod('simulation', 'ticketMode', value);
  if (value === 'manual' && props.filters.manualTicketCents == null && props.view?.recordedTicket != null) {
    props.setPeriod('simulation', 'manualTicketCents', props.view.recordedTicket);
  }
}
function selectPreset(bps) {
  props.setMarginBps(bps);
}
const differenceText = computed(() => {
  const difference = props.view?.targetResult?.differenceCents;
  if (difference == null) return '—';
  if (difference === 0) return '已达到目标营业额';
  return difference > 0
    ? `距目标还差 ${formatMoneyCents(difference)}`
    : `当前已高于目标 ${formatMoneyCents(Math.abs(difference))}`;
});
const completionText = computed(() => {
  const rate = props.view?.breakEvenResult?.completionRate;
  return rate == null ? '—' : formatPercentValue(rate, 1);
});
const targetTicketText = computed(() => {
  const cents = props.view?.averageTicketCents;
  return cents == null ? '—' : formatMoneyCents(cents);
});
</script>

<template>
  <view class="analysis-section simulation-section">
    <view class="simulation-banner">仅模拟测算，不写入正式配置或订单毛利</view>

    <view v-if="loading && !view" class="state-panel"><wd-loading size="16" /><text>正在加载测算基准…</text></view>
    <view v-else-if="error" class="state-panel state-panel--error">
      <text class="error">{{ error }}</text><text class="retry-link" role="button" @tap="$emit('retry')">重试</text>
    </view>
    <template v-else-if="view">
      <view v-if="costIncomplete" class="inline-warn">当前期间成本未完整配置，模拟结果仅按已知成本测算，可能高估收益。</view>

      <view class="panel simulator-panel">
        <view class="card-head">
          <view>
            <view class="card-title" role="button" aria-label="毛利率测算说明" @tap="showHelp('margin')">
              <text>毛利率测算</text><text class="help-icon" aria-hidden="true">i</text>
            </view>
            <text class="card-sub">{{ basisLabel }} · 拖动滑块或输入数字，0–100%，最多两位小数</text>
          </view>
        </view>
        <view class="period-mode-row">
          <view v-for="option in periodOptions" :key="option.value" class="mode-chip"
            :class="{ 'mode-chip--on': periodType === option.value }" role="button" @tap="setMarginType(option.value)">{{ option.label }}</view>
        </view>
        <view class="period-row">
          <view class="period-label" role="button" @tap="openMarginPicker">{{ marginPickerValue }} ▾</view>
        </view>
        <receipt-period-picker ref="marginPickerRef" :model-value="marginPickerValue" :today="today"
          :precision="marginPrecision" :earliest="'2020-01-01'" :title="marginTitle" :trigger="false"
          @update:model-value="setMarginPeriod" />
        <view v-if="view.marginBase.U > 0" class="inline-warn">测算营业额含未记录收入估算 {{ formatMoneyCents(view.marginBase.U) }}</view>
        <view class="margin-area">
          <margin-slider-input :model-value="view.effectiveMarginBps" @update:model-value="setMarginBps" />
          <text class="margin-default-note">{{ defaultMarginNote }}</text>
        </view>
        <view class="preset-row">
          <view v-for="bps in [1372, 1800, 2000, 2500]" :key="bps" class="preset-chip"
            :class="{ 'preset-chip--on': view.effectiveMarginBps === bps }" role="button"
            @tap="selectPreset(bps)">{{ formatPercentBps(bps) }}</view>
          <view class="preset-chip preset-chip--custom" :class="{ 'preset-chip--on': !view.scenarios.some((row) => row.preset && row.marginBps === view.effectiveMarginBps) }">
            自定义 {{ formatPercentBps(view.effectiveMarginBps) }}
          </view>
        </view>
        <text class="scroll-tip">左右滑动查看全部测算结果</text>
        <scroll-view scroll-x class="scenario-scroll">
        <view class="scenario-list">
          <view class="scenario-row scenario-head">
            <text class="scenario-cell scenario-margin">毛利率</text>
            <text class="scenario-cell">商品毛利</text>
            <text class="scenario-cell">经营收益</text>
            <text class="scenario-cell">月均收益</text>
            <text class="scenario-cell">收益率</text>
          </view>
          <view v-for="row in view.scenarios" :key="row.marginBps" class="scenario-row"
            :class="{ 'scenario-row--on': row.marginBps === view.effectiveMarginBps }">
            <text class="scenario-cell scenario-margin">{{ formatPercentBps(row.marginBps) }}</text>
            <text class="scenario-cell">{{ formatMoneyCents(row.goodsProfitCents) }}</text>
            <text class="scenario-cell" :class="{ 'cell-negative': row.profitCents < 0 }">{{ formatMoneyCents(row.profitCents) }}</text>
            <text class="scenario-cell" :class="{ 'cell-negative': row.monthlyAverageProfitCents < 0 }">{{ formatMoneyCents(row.monthlyAverageProfitCents) }}</text>
            <text class="scenario-cell" :class="{ 'cell-negative': row.profitRate < 0 }">{{ formatPercentValue(row.profitRate) }}</text>
          </view>
        </view>
        </scroll-view>
        <text class="panel-note">月均收益在按年测算时为年收益 ÷ 12；按月测算时等于当月模拟收益。模拟值不覆盖正式配置或订单毛利。</text>
      </view>

      <view class="panel simulator-panel">
        <view class="card-head">
          <view>
            <view class="card-title" role="button" aria-label="目标收益说明" @tap="showHelp('target')">
              <text>目标收益</text><text class="help-icon" aria-hidden="true">i</text>
            </view>
            <text class="card-sub">按月反推目标营业额、日均营业额与所需日均笔数</text>
          </view>
        </view>
        <view class="period-row target-month-row">
          <view class="period-label" role="button" @tap="openMonthPicker">测算月份 {{ filters.month }} ▾</view>
        </view>
        <receipt-period-picker ref="monthPickerRef" :model-value="filters.month" :today="today" :precision="'month'"
          :earliest="'2020-01-01'" title="选择目标月份" :trigger="false" @update:model-value="setMonth" />
        <view class="field-row">
          <text class="field-label">目标月收益（元）</text>
          <input class="sim-input" type="digit" :value="targetText" placeholder="0.00" @input="onTargetInput" @blur="blurTarget" />
        </view>
        <view class="field-row">
          <text class="field-label">模拟毛利率</text>
          <view class="readonly-value">{{ formatPercentBps(view.effectiveMarginBps) }} <text class="readonly-hint">沿用上方设置</text></view>
        </view>
        <view class="field-row">
          <text class="field-label">客单价</text>
          <view class="ticket-mode-row">
            <view v-for="option in ticketModes" :key="option.value" class="ticket-mode-chip"
              :class="{ 'ticket-mode-chip--on': filters.ticketMode === option.value }" role="button"
              @tap="setTicketMode(option.value)">{{ option.label }}</view>
          </view>
        </view>
        <view v-if="filters.ticketMode === 'recorded'" class="field-hint">已记录客单价 {{ targetTicketText }}</view>
        <view v-else class="field-row">
          <text class="field-label">手动客单价（元）</text>
          <input class="sim-input" type="digit" :value="ticketText" @input="onTicketInput" @blur="blurTicket" placeholder="请输入客单价" />
        </view>
        <view v-if="!view.targetResult.available" class="result-unavailable">{{ view.targetResult.reason }}</view>
        <view v-else class="result-grid">
          <view class="result-item result-item--wide">
            <text class="result-label">目标月营业额（估算）</text>
            <text class="result-value">{{ formatMoneyCents(view.targetResult.targetRevenueCents) }}</text>
            <text class="result-diff" :class="{ 'result-diff--ok': view.targetResult.differenceCents <= 0 }">{{ differenceText }}</text>
          </view>
          <view class="result-item">
            <text class="result-label">目标日均营业额</text>
            <text class="result-value result-value--small">{{ formatMoneyCents(view.targetResult.dailyRevenueCents) }}</text>
          </view>
          <view class="result-item">
            <text class="result-label">所需日均笔数</text>
            <text class="result-value result-value--small">{{ view.targetResult.dailyTransactions == null ? '—' : view.targetResult.dailyTransactions + ' 笔' }}</text>
          </view>
        </view>
        <text class="panel-note">计划营业天数 {{ view.monthSummary.businessDays }} 天（未配置时默认自然日）；目标结果均为估算，不构成实际承诺。</text>
      </view>

      <view class="panel simulator-panel">
        <view class="card-head">
          <view>
            <view class="card-title" role="button" aria-label="盈亏平衡说明" @tap="showHelp('balance')">
              <text>盈亏平衡</text><text class="help-icon" aria-hidden="true">i</text>
            </view>
            <text class="card-sub">按当前月份成本与模拟毛利率测算</text>
          </view>
        </view>
        <view v-if="!view.breakEvenResult.available" class="result-unavailable">{{ view.breakEvenResult.reason }}</view>
        <view v-else class="result-grid">
          <view class="result-item result-item--wide">
            <text class="result-label">月保本营业额（估算）</text>
            <text class="result-value">{{ formatMoneyCents(view.breakEvenResult.monthlyRevenueCents) }}</text>
            <text class="result-diff">保本完成率 {{ completionText }}</text>
          </view>
          <view class="result-item">
            <text class="result-label">日保本营业额</text>
            <text class="result-value result-value--small">{{ formatMoneyCents(view.breakEvenResult.dailyRevenueCents) }}</text>
          </view>
          <view class="result-item">
            <text class="result-label">所需日均笔数</text>
            <text class="result-value result-value--small">{{ view.breakEvenResult.dailyTransactions == null ? '—' : view.breakEvenResult.dailyTransactions + ' 笔' }}</text>
          </view>
        </view>
        <text class="panel-note">月保本营业额 = 月成本 ÷ 模拟毛利率；日均指标使用所选月份计划营业天数（默认 {{ naturalDays(filters.month) }} 天）。</text>
      </view>
    </template>
  </view>
</template>

<style scoped lang="scss">
.analysis-section { padding: var(--ui-gap-sm) var(--ui-gutter) var(--ui-gap); }
.simulation-banner { margin-bottom: 16rpx; padding: 16rpx 20rpx; border-radius: 14rpx; background: var(--app-warn-bg); color: var(--ui-warning); font-size: var(--analysis-body); font-weight: 600; line-height: 1.45; }
.state-panel { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 14rpx; margin-top: 20rpx; padding: 44rpx 24rpx; border-radius: 22rpx; background: var(--app-card); color: var(--app-text-muted); font-size: var(--analysis-label); }
.state-panel--error { color: var(--app-danger); }
.retry-link { color: var(--app-link); font-weight: 700; }
.inline-warn { margin-top: 14rpx; padding: 16rpx 20rpx; border-radius: 14rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-body); line-height: 1.5; }
.panel { margin-top: 16rpx; padding: var(--receipt-panel-padding); border: 1rpx solid var(--app-border); border-radius: var(--ui-radius); background: var(--app-card); }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16rpx; }
.help-icon { display: inline-flex; align-items: center; justify-content: center; width: 19px; height: 19px; border-radius: 50%; border: 2rpx solid var(--app-border-soft-2); color: var(--app-text-muted); font-size: 15px; line-height: 1; }
.card-title { display: inline-flex; align-items: center; gap: 10rpx; min-height: 56rpx; color: var(--app-text); font-size: var(--analysis-heading); font-weight: 700; }
.card-sub { display: block; margin-top: 6rpx; color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.4; }
.period-mode-row { display: flex; gap: 10rpx; margin-top: 16rpx; }
.mode-chip { flex: 1; padding: 14rpx 0; border-radius: 14rpx; background: var(--app-surface-2); color: var(--app-text-2); text-align: center; font-size: var(--analysis-body); font-weight: 600; }
.mode-chip--on { background: var(--app-brand-bg); color: var(--app-brand-strong); box-shadow: inset 0 0 0 1rpx var(--app-brand-border); }
.period-row { display: flex; align-items: center; gap: 12rpx; min-height: 72rpx; margin-top: 14rpx; padding: 8rpx 12rpx; border: 1rpx solid var(--app-border); border-radius: 20rpx; background: var(--app-surface); }
.period-label { flex: 1; min-width: 0; text-align: center; color: var(--app-text); font-size: var(--analysis-label); font-weight: 700; }
.margin-area { margin-top: 18rpx; }
.margin-default-note { display: block; margin-top: 10rpx; color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.45; }
.preset-row { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 16rpx; }
.preset-chip { padding: 10rpx 18rpx; border: 1rpx solid var(--app-border); border-radius: 999rpx; background: var(--app-surface); color: var(--app-text-2); font-size: var(--analysis-body); font-weight: 600; }
.preset-chip--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); }
.preset-chip--custom { border-style: dashed; }
.scroll-tip { display: block; margin-top: 18rpx; font-size: var(--analysis-note); color: var(--ui-explain); }
.scenario-scroll { width: 100%; margin-top: 8rpx; white-space: nowrap; }
.scenario-list { display: inline-table; border-collapse: collapse; min-width: 100%; vertical-align: top; }
.scenario-row { display: table-row; height: 36px; border-bottom: 1rpx solid var(--app-border-light); color: var(--app-text); font-size: var(--analysis-body); font-variant-numeric: tabular-nums; }
.scenario-head { height: 34px; color: var(--app-text-muted); font-size: var(--analysis-note); }
.scenario-row--on { background: var(--app-brand-bg); }
.scenario-cell { display: table-cell; vertical-align: middle; padding: 4px 7px; text-align: right; white-space: nowrap; }
.scenario-margin { padding-left: 0; text-align: left; font-weight: 600; }
.cell-negative { color: var(--app-danger); }
.panel-note { display: block; margin-top: 14rpx; color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.5; }
.target-month-row { margin-top: 16rpx; }
.field-row { margin-top: 18rpx; }
.field-label { display: block; margin-bottom: 8rpx; color: var(--app-label); font-size: var(--analysis-body); font-weight: 600; }
.sim-input { box-sizing: border-box; width: 100%; min-height: 76rpx; padding: 0 18rpx; border: 1rpx solid var(--app-border-input); border-radius: 14rpx; background: var(--app-surface); color: var(--app-text); font-size: 17px; }
.readonly-value { color: var(--app-text); font-size: var(--analysis-label); font-weight: 700; }
.readonly-hint { margin-left: 8rpx; color: var(--ui-explain); font-size: var(--analysis-body); font-weight: 400; }
.ticket-mode-row { display: flex; gap: 10rpx; }
.ticket-mode-chip { flex: 1; padding: 12rpx 0; border-radius: 12rpx; background: var(--app-surface-2); color: var(--app-text-2); text-align: center; font-size: var(--analysis-body); }
.ticket-mode-chip--on { background: var(--app-brand-bg); color: var(--app-brand-strong); font-weight: 700; }
.field-hint { margin-top: 10rpx; color: var(--ui-explain); font-size: var(--analysis-body); }
.result-unavailable { margin-top: 18rpx; padding: 24rpx; border-radius: 16rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-body); line-height: 1.5; }
.result-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12rpx; margin-top: 18rpx; }
.result-item { display: flex; flex-direction: column; gap: 6rpx; min-width: 0; padding: 18rpx; border-radius: 16rpx; background: var(--app-surface); }
.result-item--wide { grid-column: 1 / -1; background: var(--app-profit-bg); }
.result-label { color: var(--app-text-muted); font-size: var(--analysis-body); line-height: 1.35; }
.result-value { color: var(--app-text); font-size: var(--analysis-amount); font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.result-value--small { font-size: var(--analysis-title); }
.result-diff { color: var(--app-text-muted); font-size: var(--analysis-body); line-height: 1.45; }
.result-diff--ok { color: var(--app-success-strong); }
@media (max-width: 360px) {
  .result-grid { grid-template-columns: 1fr; }
  .result-item--wide { grid-column: auto; }
}
</style>
