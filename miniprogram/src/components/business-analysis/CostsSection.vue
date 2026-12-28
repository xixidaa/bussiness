<script setup>
import { computed, ref } from 'vue';
import ReceiptChart from '../ReceiptChart.vue';
import ReceiptPeriodPicker from '../ReceiptPeriodPicker.vue';
import CostEditorSheet from './CostEditorSheet.vue';
import {
  formatMoneyCents, formatPercentValue
} from '../../services/business-analysis/money.js';
import { shiftMonth, shiftYear } from '../../services/business-analysis/settings.js';

const props = defineProps({
  initialCategory: String,
  view: { type: Object, default: null },
  filters: { type: Object, required: true },
  today: { type: String, required: true },
  currentMonth: { type: String, required: true },
  currentYear: { type: Number, required: true },
  budgets: { type: Array, default: () => [] },
  actuals: { type: Array, default: () => [] },
  loading: Boolean,
  error: { type: String, default: '' },
  configError: { type: String, default: '' },
  saveCost: { type: Function, required: true },
  setOwnerCost: { type: Function, required: true },
  setPeriod: { type: Function, required: true }
});
const emit = defineEmits(['retry']);
const pickerRef = ref(null);
const editorVisible = ref(Boolean(props.initialCategory));
const editorCategory = ref(props.initialCategory || 'rent');
const ownerSaving = ref(false);

const periodOptions = [
  { value: 'month', label: '按月' },
  { value: 'year', label: '按年' }
];
const sourceLabels = {
  partial: '部分付款 · 估算', global: '全局默认', year: '年度分摊', month: '月度覆盖', actual: '实际支出', mixed: '按月汇总', missing: '未配置'
};
const periodType = computed(() => props.view?.periodType || 'month');
const pickerValue = computed(() => periodType.value === 'year' ? (props.view?.year || props.filters.year) : (props.view?.month || props.filters.month));
const periodPrecision = computed(() => periodType.value === 'year' ? 'year' : 'month');
const hasAnyConfig = computed(() => Boolean(props.view?.rows.some((row) => row.cash && row.source !== 'missing')));
const totalText = computed(() => {
  if (!props.view) return '—';
  return !hasAnyConfig.value && !props.view.costComplete ? '—' : formatMoneyCents(props.view.totalCostCents);
});
const ratioText = computed(() => props.view?.costRatio == null ? '—' : formatPercentValue(props.view.costRatio, 1));
const slices = computed(() => (props.view?.breakdown || []).map((row) => ({
  label: row.label, value: row.amountCents, color: row.color
})));
const periodTotalText = computed(() => props.view?.basisLabel || '');

function setMode(value) {
  if (value === periodType.value) return;
  props.setPeriod('costs', 'periodType', value);
  if (value === 'year' && props.view?.month) {
    props.setPeriod('costs', 'year', props.view.month.slice(0, 4));
  }
}
function openPicker() {
  pickerRef.value?.open();
}
function changePeriod(value) {
  if (periodType.value === 'year') {
    props.setPeriod('costs', 'year', value);
  } else {
    props.setPeriod('costs', 'month', value);
    props.setPeriod('costs', 'year', value.slice(0, 4));
  }
}
function previousPeriod() {
  if (!props.view) return;
  if (periodType.value === 'year') changePeriod(shiftYear(props.view.year, -1));
  else changePeriod(shiftMonth(props.view.month, -1));
}
function nextPeriod() {
  if (!props.view) return;
  if (periodType.value === 'year') {
    if (Number(props.view.year) < props.currentYear) changePeriod(shiftYear(props.view.year, 1));
  } else if (props.view.month < props.currentMonth) {
    changePeriod(shiftMonth(props.view.month, 1));
  }
}
function canPrev() {
  if (!props.view) return false;
  return periodType.value === 'year' ? Number(props.view.year) > 2020 : props.view.month > '2020-01';
}
function canNext() {
  if (!props.view) return false;
  return periodType.value === 'year' ? Number(props.view.year) < props.currentYear : props.view.month < props.currentMonth;
}
function openEditor(category) {
  editorCategory.value = category;
  editorVisible.value = true;
}
function openMonth(month) {
  props.setPeriod('costs', 'periodType', 'month');
  props.setPeriod('costs', 'month', month);
  props.setPeriod('costs', 'year', month.slice(0, 4));
}
async function toggleOwner() {
  if (!props.view || props.view.periodType !== 'month' || ownerSaving.value) return;
  ownerSaving.value = true;
  const result = await props.setOwnerCost(props.view.month, !props.view.includeOwnerCost);
  ownerSaving.value = false;
  if (result?.error) uni.showToast({ title: result.error, icon: 'none' });
}
function rowAmount(row) {
  if (row.category === 'ownerSalary' && !row.included) return row.amountCents > 0 ? `${formatMoneyCents(row.amountCents)}（未计入）` : '未计入';
  return row.source === 'missing' ? '未配置' : formatMoneyCents(row.amountCents);
}
function rowNote(row) {
  if (row.category === 'ownerSalary' && !row.included) return '老板人工默认不计入现金支出，可作为机会成本';
  return sourceLabels[row.source] || '—';
}
</script>

<template>
  <view class="analysis-section costs-section">
    <view class="period-mode-row">
      <view v-for="option in periodOptions" :key="option.value" class="mode-chip"
        :class="{ 'mode-chip--on': periodType === option.value }" role="button"
        @tap="setMode(option.value)">{{ option.label }}</view>
    </view>
    <view class="period-row">
      <view class="period-btn" :class="{ 'period-btn--disabled': !canPrev() }" role="button" aria-label="上一期" @tap="previousPeriod">‹</view>
      <view class="period-label" role="button" @tap="openPicker">{{ pickerValue }} ▾</view>
      <view class="period-btn" :class="{ 'period-btn--disabled': !canNext() }" role="button" aria-label="下一期" @tap="nextPeriod">›</view>
    </view>
    <receipt-period-picker ref="pickerRef" :model-value="pickerValue" :today="today" :precision="periodPrecision"
      :earliest="periodType === 'year' ? '2020-01-01' : '2020-01-01'" :title="periodType === 'year' ? '选择年份' : '选择月份'"
      :trigger="false" @update:model-value="changePeriod" />

    <view v-if="configError" class="inline-warn"><text>{{ configError }}</text></view>
    <view v-if="loading && !view" class="state-panel"><wd-loading size="16" /><text>正在加载成本数据…</text></view>
    <view v-else-if="error" class="state-panel state-panel--error">
      <text class="error">{{ error }}</text><text class="retry-link" role="button" @tap="$emit('retry')">重试</text>
    </view>
    <template v-else-if="view">
      <view class="cost-summary">
        <view class="cost-summary-head">
          <text class="cost-summary-label">{{ view.basisLabel }}</text>
          <text class="cost-complete" :class="{ 'cost-complete--warn': !view.costComplete }">{{ view.costComplete ? '成本已完整配置' : '成本未完整配置' }}</text>
        </view>
        <view class="cost-total">{{ totalText }}</view>
        <view class="cost-summary-meta">
          <text>{{ view.revenueLabel }} {{ formatMoneyCents(view.revenueCents) }}</text>
          <text>占营业额 {{ ratioText }}</text>
        </view>
        <view v-if="view.summary.U > 0" class="cost-warning">营业额含未记录收入估算 {{ formatMoneyCents(view.summary.U) }}</view>
        <view v-if="!view.costComplete" class="cost-warning">缺少部分费用配置，收益仅为部分成本测算；已知成本仍按当前口径计入。</view>
      </view>

      <view v-if="view.breakdown.length" class="panel breakdown-panel">
        <view class="card-head">
          <view>
            <text class="card-title">成本构成</text>
            <text class="card-sub">各费用占总成本比例</text>
          </view>
        </view>
        <view class="donut-wrap">
          <view class="donut-chart">
            <receipt-chart mode="share" :slices="slices" :selectable="false" />
          </view>
          <view class="donut-legend">
            <view v-for="row in view.breakdown" :key="row.category" class="donut-legend-row">
              <text class="legend-dot" :style="{ backgroundColor: row.color }" />
              <text class="donut-legend-label">{{ row.label }}</text>
              <text class="donut-legend-share">{{ formatPercentValue(view.totalCostCents ? row.amountCents / view.totalCostCents : null, 1) }}</text>
            </view>
          </view>
        </view>
      </view>
      <view v-else-if="view.totalCostCents === 0 && view.costComplete" class="panel empty-cost">
        <text class="empty-title">总成本为 0</text>
        <text class="empty-sub">当前期间各项费用均为明确配置的 0。</text>
      </view>
      <view v-else-if="!view.breakdown.length" class="panel empty-cost">
        <text class="empty-title">尚未配置成本</text>
        <text class="empty-sub">点击下方费用项录入金额，收益才能按完整成本测算。</text>
      </view>

      <view v-if="periodType === 'month'" class="owner-row">
        <view>
          <text class="owner-title">老板人工计入机会成本</text>
          <text class="owner-sub">默认不计入现金支出；开启后仅作为可选机会成本加入本期成本。</text>
        </view>
        <view class="owner-switch" :class="{ 'owner-switch--on': view.includeOwnerCost }" role="button" @tap="toggleOwner">
          {{ view.includeOwnerCost ? '已计入' : '未计入' }}
        </view>
      </view>
      <view v-else class="owner-year-note">老板人工按各月配置汇总；年度视图可在对应月份中切换是否计入机会成本。</view>

      <view class="panel category-panel">
        <view class="card-head">
          <view>
            <text class="card-title">费用明细</text>
            <text class="card-sub">点击费用项编辑金额、适用期间与备注</text>
          </view>
        </view>
        <view v-for="row in view.rows" :key="row.category" class="category-row" role="button" @tap="openEditor(row.category)">
          <view class="category-main">
            <view class="category-name"><text class="category-dot" :style="{ backgroundColor: row.color }" />{{ row.label }}</view>
            <text class="category-note">{{ rowNote(row) }}</text>
          </view>
          <view class="category-side">
            <text class="category-amount" :class="{ 'category-amount--muted': row.source === 'missing' }">{{ rowAmount(row) }}</text>
            <text v-if="view.totalCostCents > 0 && row.included && row.amountCents > 0" class="category-share">{{ formatPercentValue(row.amountCents / view.totalCostCents, 1) }}</text>
            <text class="category-edit">编辑 ›</text>
          </view>
        </view>
      </view>

      <view v-if="periodType === 'year' && view.months.length" class="panel months-panel">
        <view class="card-head">
          <view>
            <text class="card-title">各月成本</text>
            <text class="card-sub">点击月份进入月度配置</text>
          </view>
        </view>
        <view class="months-grid">
          <view v-for="item in view.months" :key="item.month" class="month-cost" role="button" @tap="openMonth(item.month)">
            <text class="month-cost-name">{{ Number(item.month.slice(5)) }} 月</text>
            <text class="month-cost-value">{{ formatMoneyCents(item.totalCostCents) }}</text>
            <text class="month-cost-status" :class="{ 'month-cost-status--warn': !item.costComplete }">{{ item.costComplete ? '完整' : '待补全' }}</text>
          </view>
        </view>
      </view>
    </template>

    <cost-editor-sheet v-model:visible="editorVisible" :category="editorCategory" :month="view?.month || (view?.year === String(currentYear) ? currentMonth : filters.year + '-01')"
      :year="view?.year || filters.year" :period-type="view?.periodType || 'month'" :budgets="budgets"
      :actuals="actuals" :today="today" :current-month="currentMonth" :current-year="currentYear"
      :save-cost="saveCost" />
  </view>
</template>

<style scoped lang="scss">
.analysis-section { padding: var(--ui-gap-sm) var(--ui-gutter) var(--ui-gap); }
.period-mode-row { display: flex; gap: 10rpx; margin-bottom: 14rpx; }
.mode-chip { flex: 1; padding: 14rpx 0; border-radius: 14rpx; background: var(--app-surface-2); color: var(--app-text-2); text-align: center; font-size: var(--analysis-body); font-weight: 600; }
.mode-chip--on { background: var(--app-brand-bg); color: var(--app-brand-strong); box-shadow: inset 0 0 0 1rpx var(--app-brand-border); }
.period-row { display: flex; align-items: center; gap: 12rpx; min-height: 72rpx; padding: 8rpx 12rpx; border: 1rpx solid var(--app-border); border-radius: 20rpx; background: var(--app-card); }
.period-btn { display: flex; align-items: center; justify-content: center; flex: 0 0 56rpx; height: 56rpx; border-radius: 14rpx; background: var(--app-surface-2); color: var(--app-text); font-size: 19px; line-height: 1; }
.period-btn--disabled { opacity: .35; }
.period-label { flex: 1; min-width: 0; text-align: center; color: var(--app-text); font-size: var(--analysis-title); font-weight: 700; }
.inline-warn { margin-top: 14rpx; padding: 16rpx 20rpx; border-radius: 14rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-body); line-height: 1.5; }
.state-panel { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 14rpx; margin-top: 20rpx; padding: 44rpx 24rpx; border-radius: 22rpx; background: var(--app-card); color: var(--app-text-muted); font-size: var(--analysis-label); }
.state-panel--error { color: var(--app-danger); }
.retry-link { color: var(--app-link); font-weight: 700; }
.cost-summary { margin-top: 18rpx; padding: 28rpx 26rpx 22rpx; border-radius: 28rpx; background: var(--app-profit-bg); border: 1rpx solid var(--app-border-soft); }
.cost-summary-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.cost-summary-label { color: var(--app-text-2); font-size: var(--analysis-body); font-weight: 600; }
.cost-complete { color: var(--app-success-strong); font-size: var(--analysis-body); font-weight: 600; }
.cost-complete--warn { color: var(--app-warn-text); }
.cost-total { margin-top: 8rpx; color: var(--app-text); font-size: var(--analysis-total); line-height: 1.2; font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.cost-summary-meta { display: flex; flex-wrap: wrap; gap: 8rpx 18rpx; margin-top: 12rpx; color: var(--app-text-muted); font-size: var(--analysis-body); line-height: 1.45; }
.cost-warning { margin-top: 14rpx; padding: 12rpx 16rpx; border-radius: 12rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: var(--analysis-body); line-height: 1.5; }
.panel { margin-top: 16rpx; padding: var(--receipt-panel-padding); border: 1rpx solid var(--app-border); border-radius: var(--ui-radius); background: var(--app-card); }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16rpx; }
.card-title { display: block; color: var(--app-text); font-size: var(--analysis-heading); font-weight: 700; }
.card-sub { display: block; margin-top: 6rpx; color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.4; }
.donut-wrap { display: flex; align-items: center; gap: 14rpx; margin-top: 16rpx; }
.donut-chart { flex: 0 0 240rpx; width: 240rpx; height: 240rpx; }
.donut-legend { flex: 1; min-width: 0; }
.donut-legend-row { display: flex; align-items: center; gap: 8rpx; padding: 6rpx 0; color: var(--app-text); font-size: var(--analysis-body); }
.legend-dot { width: 12rpx; height: 12rpx; border-radius: 50%; flex-shrink: 0; }
.donut-legend-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.donut-legend-share { color: var(--app-text-muted); font-variant-numeric: tabular-nums; }
.empty-cost { text-align: center; }
.empty-title { display: block; color: var(--app-text); font-size: var(--analysis-title); font-weight: 700; }
.empty-sub { display: block; margin-top: 8rpx; color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.5; }
.owner-row { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin-top: 16rpx; padding: 20rpx 22rpx; border: 1rpx solid var(--app-border); border-radius: 20rpx; background: var(--app-card); }
.owner-title { display: block; color: var(--app-text); font-size: var(--analysis-body); font-weight: 700; }
.owner-sub { display: block; margin-top: 6rpx; color: var(--ui-explain); font-size: var(--analysis-note); line-height: 1.45; }
.owner-switch { flex-shrink: 0; padding: 10rpx 16rpx; border-radius: 999rpx; background: var(--app-surface-2); color: var(--app-text-muted); font-size: var(--analysis-body); font-weight: 700; }
.owner-switch--on { background: var(--app-brand-bg); color: var(--app-brand-strong); }
.owner-year-note { margin-top: 16rpx; padding: 18rpx 22rpx; border: 1rpx solid var(--app-border); border-radius: 20rpx; background: var(--app-card); color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.5; }
.category-row { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; padding: 20rpx 0; border-bottom: 1rpx solid var(--app-border-light); }
.category-row:last-child { border-bottom: 0; }
.category-main { flex: 1; min-width: 0; }
.category-name { display: flex; align-items: center; gap: 10rpx; color: var(--app-text); font-size: var(--analysis-label); font-weight: 600; }
.category-dot { width: 14rpx; height: 14rpx; border-radius: 50%; }
.category-note { display: block; margin-top: 6rpx; color: var(--ui-explain); font-size: var(--analysis-body); line-height: 1.4; }
.category-side { display: flex; flex-wrap:wrap; max-width: 60%; justify-content:flex-end; align-items:center; gap:10rpx; }
.category-amount { white-space:nowrap; max-width:100%; overflow-x:auto; color: var(--app-text); font-size: var(--analysis-body); font-weight: 700; font-variant-numeric: tabular-nums; text-align: right; }
.category-amount--muted { color: var(--app-text-muted); font-weight: 400; }
.category-share { color: var(--app-text-muted); font-size: var(--analysis-note); font-variant-numeric: tabular-nums; }
.category-edit { color: var(--app-link); font-size: var(--analysis-body); font-weight: 600; }
.months-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10rpx; margin-top: 16rpx; }
.month-cost { display: flex; flex-direction: column; gap: 4rpx; min-width: 0; padding: 14rpx 10rpx; border-radius: 14rpx; background: var(--app-surface); }
.month-cost-name { color: var(--app-text-muted); font-size: var(--analysis-body); }
.month-cost-value { color: var(--app-text); font-size: var(--analysis-body); font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.month-cost-status { color: var(--app-success-strong); font-size: var(--analysis-note); }
.month-cost-status--warn { color: var(--app-warn-text); }
@media (max-width: 360px) {
  .donut-wrap { gap: 8rpx; }
  .donut-chart { flex-basis: 200rpx; width: 200rpx; height: 200rpx; }
  .category-side { gap: 6rpx; }
  .category-edit { display: none; }
}
</style>
