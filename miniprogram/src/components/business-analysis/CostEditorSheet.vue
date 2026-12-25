<script setup>
import { computed, reactive, ref, watch } from 'vue';
import {
  formatMoneyCents, parseMoneyInput
} from '../../services/business-analysis/money.js';
import { COST_LABELS } from '../../services/business-analysis/costs.js';

const props = defineProps({
  visible: Boolean,
  category: { type: String, default: '' },
  month: { type: String, required: true },
  year: { type: String, required: true },
  periodType: { type: String, default: 'month' },
  budgets: { type: Array, default: () => [] },
  actuals: { type: Array, default: () => [] },
  today: { type: String, required: true },
  currentMonth: { type: String, required: true },
  currentYear: { type: Number, required: true },
  saveCost: { type: Function, required: true }
});
const emit = defineEmits(['update:visible', 'saved']);

const state = reactive({
  mode: 'month', amountText: '', note: '', occurredOn: '', editingId: '',
  error: '', saving: false
});

const scopeOptions = computed(() => {
  const options = [];
  if (props.periodType === 'month') options.push({ value: 'month', label: '本月' });
  options.push({ value: 'year', label: '本年度' });
  options.push({ value: 'global', label: '全局默认' });
  options.push({ value: 'actual', label: '实际支出' });
  return options;
});
const periodKeyFor = (mode) => mode === 'month' ? props.month : mode === 'year' ? props.year : '*';
const existingBudget = computed(() => state.mode === 'actual' ? null : props.budgets.find((row) =>
  row.category === props.category && row.scope === state.mode && row.periodKey === periodKeyFor(state.mode)) || null);
const monthActuals = computed(() => props.actuals.filter((row) =>
  row.category === props.category && String(row.occurredOn).startsWith(props.month)));
const editingActual = computed(() => state.editingId ? props.actuals.find((row) => row.id === state.editingId) : null);
const categoryLabel = computed(() => COST_LABELS[props.category] || '费用');
const title = computed(() => `${categoryLabel.value}配置`);
const isActualMode = computed(() => state.mode === 'actual');

function moneyText(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
}

function loadBudget(mode) {
  const row = props.budgets.find((item) => item.category === props.category
    && item.scope === mode && item.periodKey === periodKeyFor(mode));
  state.amountText = row ? moneyText(row.amountCents) : '';
  state.note = row?.note || '';
}

function reset() {
  state.error = '';
  state.saving = false;
  state.editingId = '';
  state.occurredOn = props.today;
  state.mode = props.periodType === 'month' ? 'month' : 'year';
  loadBudget(state.mode);
}

watch(() => [props.visible, props.category, props.periodType], ([visible]) => {
  if (visible) reset();
});

function setMode(mode) {
  if (state.saving || mode === state.mode) return;
  state.mode = mode;
  state.error = '';
  state.editingId = '';
  if (mode === 'actual') {
    state.occurredOn = props.today;
  } else {
    loadBudget(mode);
  }
}

function editActual(row) {
  state.mode = 'actual';
  state.editingId = row.id;
  state.amountText = moneyText(row.amountCents);
  state.note = row.note || '';
  state.occurredOn = row.occurredOn;
  state.error = '';
}

function onDate(event) {
  state.occurredOn = event?.detail?.value || state.occurredOn;
}

function impactMessage() {
  if (state.mode === 'global') return '将影响所有未设置年度/月度覆盖的月份（包括历史月份）。';
  if (state.mode === 'year') {
    const year = Number(props.year);
    return year < props.currentYear
      ? `将影响 ${props.year} 年全年历史统计。`
      : `将影响 ${props.year} 年未设置月度覆盖的月份（含已结束月份）。`;
  }
  if (state.mode === 'month') {
    return props.month < props.currentMonth ? `将影响 ${props.month} 的历史统计。` : '';
  }
  return state.occurredOn.slice(0, 7) < props.currentMonth ? `将影响 ${state.occurredOn.slice(0, 7)} 的历史统计。` : '';
}

function confirmImpact() {
  const message = impactMessage();
  if (!message) return Promise.resolve(true);
  return new Promise((resolve) => {
    uni.showModal({
      title: '确认影响范围',
      content: message,
      confirmText: '继续保存',
      cancelText: '取消',
      success: ({ confirm }) => resolve(Boolean(confirm)),
      fail: () => resolve(false)
    });
  });
}

async function save() {
  if (state.saving) return;
  state.error = '';
  if (isActualMode.value) {
    const amountCents = parseMoneyInput(state.amountText);
    if (amountCents == null) {
      state.error = '请输入非负金额，最多两位小数';
      return;
    }
    if (!state.occurredOn) {
      state.error = '请选择实际发生日期';
      return;
    }
    if (!(await confirmImpact())) return;
    state.saving = true;
    try {
      const result = await props.saveCost({
        action: 'saveActual',
        ...(state.editingId ? { id: state.editingId, expectedVersion: editingActual.value?.version || 0 } : { expectedVersion: 0 }),
        category: props.category,
        occurredOn: state.occurredOn,
        amountCents,
        note: state.note
      });
      if (result?.error) {
        state.error = result.error;
        return;
      }
      emit('update:visible', false);
      emit('saved');
      uni.showToast({ title: '实际支出已保存', icon: 'none' });
    } catch (failure) {
      state.error = '保存失败，请重试';
    } finally {
      state.saving = false;
    }
    return;
  }

  const existing = existingBudget.value;
  if (state.amountText.trim() === '') {
    if (!existing) {
      state.error = '请输入金额；未配置时留空不会保存';
      return;
    }
    if (!(await confirmImpact())) return;
    state.saving = true;
    try {
      const result = await props.saveCost({
        action: 'clearBudget',
        category: props.category,
        scope: state.mode,
        periodKey: periodKeyFor(state.mode),
        expectedVersion: existing.version
      });
      if (result?.error) {
        state.error = result.error;
        return;
      }
      emit('update:visible', false);
      emit('saved');
      uni.showToast({ title: '已恢复上一级配置', icon: 'none' });
    } catch (failure) {
      state.error = '保存失败，请重试';
    } finally {
      state.saving = false;
    }
    return;
  }
  const amountCents = parseMoneyInput(state.amountText);
  if (amountCents == null) {
    state.error = '请输入非负金额，最多两位小数';
    return;
  }
  if (!(await confirmImpact())) return;
  state.saving = true;
  try {
    const result = await props.saveCost({
      action: 'saveBudget',
      category: props.category,
      scope: state.mode,
      periodKey: periodKeyFor(state.mode),
      amountCents,
      note: state.note,
      expectedVersion: existing?.version || 0
    });
    if (result?.error) {
      state.error = result.error;
      return;
    }
    emit('update:visible', false);
    emit('saved');
    uni.showToast({ title: '成本预算已保存', icon: 'none' });
  } catch (failure) {
    state.error = '保存失败，请重试';
  } finally {
    state.saving = false;
  }
}

async function deleteActual(row) {
  if (state.saving) return;
  const confirmed = await new Promise((resolve) => {
    uni.showModal({
      title: '删除实际支出？',
      content: `${row.occurredOn} ${formatMoneyCents(row.amountCents)} 将从当月成本中移除。`,
      confirmText: '删除',
      cancelText: '取消',
      success: ({ confirm }) => resolve(Boolean(confirm)),
      fail: () => resolve(false)
    });
  });
  if (!confirmed) return;
  state.saving = true;
  state.error = '';
  try {
    const result = await props.saveCost({
      action: 'deleteActual', id: row.id, expectedVersion: row.version
    });
    if (result?.error) {
      state.error = result.error;
      return;
    }
    if (state.editingId === row.id) {
      state.editingId = '';
      state.amountText = '';
      state.note = '';
    }
    emit('saved');
    uni.showToast({ title: '实际支出已删除', icon: 'none' });
  } finally {
    state.saving = false;
  }
}
</script>

<template>
  <wd-popup :model-value="visible" position="bottom" root-portal round safe-area-inset-bottom :z-index="970"
    @update:model-value="$emit('update:visible', $event)">
    <view class="cost-editor-sheet">
      <view class="cost-editor-head">
        <text class="cost-editor-title">{{ title }}</text>
        <text class="cost-editor-close" role="button" @tap="$emit('update:visible', false)">关闭</text>
      </view>
      <view class="cost-scope-row">
        <view v-for="option in scopeOptions" :key="option.value" class="cost-scope-chip"
          :class="{ 'cost-scope-chip--on': state.mode === option.value }" role="button"
          @tap="setMode(option.value)">{{ option.label }}</view>
      </view>
      <view v-if="state.mode !== 'actual' && existingBudget" class="cost-current">
        当前配置：{{ formatMoneyCents(existingBudget.amountCents) }}（{{ existingBudget.scope === 'month' ? '月度覆盖' : existingBudget.scope === 'year' ? '年度覆盖' : '全局默认' }}）
      </view>
      <view v-if="state.mode !== 'actual'" class="cost-field">
        <text class="cost-field-label">金额（元）</text>
        <input v-model="state.amountText" class="cost-input" type="digit" placeholder="留空保存表示恢复上一级 / 未配置" />
        <text class="cost-field-hint">填写 0 表示明确配置为 0，与未配置不同。</text>
      </view>
      <view v-if="state.mode === 'actual'" class="cost-field">
        <text class="cost-field-label">实际发生日期</text>
        <picker mode="date" :value="state.occurredOn" :end="today" @change="onDate">
          <view class="cost-date">{{ state.occurredOn }} ▾</view>
        </picker>
        <text class="cost-field-label cost-field-label--gap">金额（元）</text>
        <input v-model="state.amountText" class="cost-input" type="digit" placeholder="请输入实际支出金额" />
        <text class="cost-field-hint">同一类别当月有实际支出时，该月只按实际支出计入，不再叠加预算。</text>
      </view>
      <view class="cost-field">
        <text class="cost-field-label">备注（选填）</text>
        <input v-model="state.note" class="cost-input" maxlength="200" placeholder="如：12 月门店房租、电费账单" />
      </view>

      <view v-if="isActualMode && monthActuals.length" class="cost-actual-list">
        <text class="cost-field-label">本月实际支出</text>
        <view v-for="row in monthActuals" :key="row.id" class="cost-actual-row"
          :class="{ 'cost-actual-row--on': state.editingId === row.id }" role="button" @tap="editActual(row)">
          <view class="cost-actual-main">
            <text class="cost-actual-date">{{ row.occurredOn }}</text>
            <text class="cost-actual-amount">{{ formatMoneyCents(row.amountCents) }}</text>
            <text v-if="row.note" class="cost-actual-note">{{ row.note }}</text>
          </view>
          <text class="cost-actual-delete" role="button" @tap.stop="deleteActual(row)">删除</text>
        </view>
      </view>

      <text v-if="state.error" class="cost-error">{{ state.error }}</text>
      <view class="cost-actions">
        <view class="cost-btn cost-btn--ghost" role="button" @tap="$emit('update:visible', false)">取消</view>
        <view class="cost-btn cost-btn--primary" :class="{ 'cost-btn--disabled': state.saving }" role="button" @tap="save">
          {{ state.saving ? '保存中…' : state.mode === 'actual' ? '保存实际支出' : '保存配置' }}
        </view>
      </view>
    </view>
  </wd-popup>
</template>

<style scoped lang="scss">
.cost-editor-sheet { box-sizing: border-box; max-height: 86vh; overflow-y: auto; padding: 30rpx 28rpx calc(30rpx + env(safe-area-inset-bottom)); background: var(--app-card); }
.cost-editor-head { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.cost-editor-title { color: var(--app-text); font-size: 36rpx; font-weight: 800; }
.cost-editor-close { color: var(--app-link); font-size: 27rpx; font-weight: 600; }
.cost-scope-row { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 20rpx; }
.cost-scope-chip { padding: 12rpx 20rpx; border: 1rpx solid var(--app-border); border-radius: 14rpx; background: var(--app-surface); color: var(--app-text-2); font-size: 26rpx; }
.cost-scope-chip--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); font-weight: 700; }
.cost-current { margin-top: 16rpx; padding: 14rpx 18rpx; border-radius: 12rpx; background: var(--app-surface); color: var(--app-text-muted); font-size: 25rpx; line-height: 1.45; }
.cost-field { margin-top: 20rpx; }
.cost-field-label { display: block; margin-bottom: 8rpx; color: var(--app-label); font-size: 26rpx; font-weight: 600; }
.cost-field-label--gap { margin-top: 18rpx; }
.cost-input { box-sizing: border-box; width: 100%; min-height: 76rpx; padding: 0 18rpx; border: 1rpx solid var(--app-border-input); border-radius: 14rpx; background: var(--app-surface); color: var(--app-text); font-size: 29rpx; }
.cost-field-hint { display: block; margin-top: 8rpx; color: var(--app-text-muted); font-size: 23rpx; line-height: 1.45; }
.cost-date { box-sizing: border-box; min-height: 76rpx; padding: 20rpx 18rpx; border: 1rpx solid var(--app-border-input); border-radius: 14rpx; background: var(--app-surface); color: var(--app-text); font-size: 29rpx; }
.cost-actual-list { margin-top: 22rpx; }
.cost-actual-row { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; margin-top: 10rpx; padding: 16rpx 18rpx; border: 1rpx solid var(--app-border); border-radius: 14rpx; background: var(--app-surface); }
.cost-actual-row--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); }
.cost-actual-main { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx 14rpx; min-width: 0; flex: 1; }
.cost-actual-date { color: var(--app-text); font-size: 26rpx; font-weight: 600; }
.cost-actual-amount { color: var(--app-text); font-size: 27rpx; font-weight: 700; font-variant-numeric: tabular-nums; }
.cost-actual-note { color: var(--app-text-muted); font-size: 23rpx; }
.cost-actual-delete { flex-shrink: 0; color: var(--app-danger); font-size: 25rpx; font-weight: 600; }
.cost-error { display: block; margin-top: 18rpx; color: var(--app-danger); font-size: 26rpx; line-height: 1.45; }
.cost-actions { display: grid; grid-template-columns: 1fr 1.6fr; gap: 14rpx; margin-top: 26rpx; }
.cost-btn { display: flex; align-items: center; justify-content: center; min-height: 82rpx; border-radius: 16rpx; font-size: 28rpx; font-weight: 700; }
.cost-btn--ghost { background: var(--app-surface-2); color: var(--app-text-2); }
.cost-btn--primary { background: var(--app-brand-btn); color: #fff; }
.cost-btn--disabled { opacity: .6; }
</style>
