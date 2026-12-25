<script setup>
import { computed, reactive, watch } from 'vue';
import {
  formatPercentBps, parsePercentInput
} from '../../services/business-analysis/money.js';
import { naturalDays, resolveSettings } from '../../services/business-analysis/settings.js';

const props = defineProps({
  visible: Boolean,
  month: { type: String, required: true },
  settings: { type: Array, default: () => [] },
  saveSettings: { type: Function, required: true }
});
const emit = defineEmits(['update:visible']);
const state = reactive({
  scope: 'month', ratioText: '', fallbackText: '', daysText: '', includeOwnerCost: false,
  error: '', saving: false
});
const scopeOptions = [
  { value: 'month', label: '本月覆盖' },
  { value: 'global', label: '全局默认' }
];
const effective = computed(() => resolveSettings(props.settings, props.month));
const existing = computed(() => props.settings.find((row) =>
  row.scope === state.scope && (state.scope === 'global' ? row.periodKey === '*' : row.periodKey === props.month)) || null);

function percentText(bps) {
  return bps == null ? '' : (Number(bps) / 100).toFixed(2);
}
function loadScope(scope) {
  const row = props.settings.find((item) =>
    item.scope === scope && (scope === 'global' ? item.periodKey === '*' : item.periodKey === props.month));
  state.ratioText = percentText(row?.missingRevenueRatioBps);
  state.fallbackText = percentText(row?.fallbackMarginBps);
  state.daysText = row?.businessDays == null ? '' : String(row.businessDays);
  state.includeOwnerCost = row
    ? Boolean(row.includeOwnerCost)
    : scope === 'global'
      ? Boolean(props.settings.find((item) => item.scope === 'global')?.includeOwnerCost)
      : effective.value.includeOwnerCost;
  state.error = '';
}

watch(() => [props.visible, props.month], ([visible]) => {
  if (!visible) return;
  state.scope = 'month';
  state.saving = false;
  loadScope('month');
});

function setScope(scope) {
  if (scope === state.scope || state.saving) return;
  state.scope = scope;
  loadScope(scope);
}

async function save() {
  if (state.saving) return;
  state.error = '';
  let ratio = null;
  let fallback = null;
  let days = null;
  if (state.ratioText.trim()) {
    ratio = parsePercentInput(state.ratioText);
    if (ratio == null || ratio >= 10000) {
      state.error = '未记录收入比例需为 0%–99.99%，最多两位小数';
      return;
    }
  }
  if (state.fallbackText.trim()) {
    fallback = parsePercentInput(state.fallbackText);
    if (fallback == null) {
      state.error = '参考毛利率需为 0%–100%，最多两位小数';
      return;
    }
  }
  if (state.daysText.trim()) {
    if (!/^\d{1,2}$/.test(state.daysText.trim())) {
      state.error = '计划营业天数需为 1–31 的整数';
      return;
    }
    days = Number(state.daysText.trim());
    if (days < 1 || days > 31) {
      state.error = '计划营业天数需为 1–31 的整数';
      return;
    }
  }
  state.saving = true;
  try {
    const result = await props.saveSettings({
      action: 'save',
      scope: state.scope,
      periodKey: state.scope === 'global' ? '*' : props.month,
      missingRevenueRatioBps: ratio,
      fallbackMarginBps: fallback,
      businessDays: days,
      includeOwnerCost: state.includeOwnerCost,
      expectedVersion: existing.value?.version || 0
    });
    if (result?.error) {
      state.error = result.error;
      return;
    }
    emit('update:visible', false);
    uni.showToast({ title: '分析口径已保存', icon: 'none' });
  } catch (failure) {
    state.error = '保存失败，请重试';
  } finally {
    state.saving = false;
  }
}

async function clearOverride() {
  if (state.saving || state.scope !== 'month' || !existing.value) return;
  state.saving = true;
  state.error = '';
  try {
    const result = await props.saveSettings({
      action: 'clear', scope: 'month', periodKey: props.month, expectedVersion: existing.value.version
    });
    if (result?.error) {
      state.error = result.error;
      return;
    }
    emit('update:visible', false);
    uni.showToast({ title: '已恢复继承全局设置', icon: 'none' });
  } catch (failure) {
    state.error = '保存失败，请重试';
  } finally {
    state.saving = false;
  }
}
</script>

<template>
  <wd-popup :model-value="visible" position="bottom" root-portal round safe-area-inset-bottom :z-index="980"
    @update:model-value="$emit('update:visible', $event)">
    <view class="analysis-settings-sheet">
      <view class="settings-head">
        <text class="settings-title">分析口径设置</text>
        <text class="settings-close" role="button" @tap="$emit('update:visible', false)">关闭</text>
      </view>
      <view class="settings-scope-row">
        <view v-for="option in scopeOptions" :key="option.value" class="settings-scope-chip"
          :class="{ 'settings-scope-chip--on': state.scope === option.value }" role="button"
          @tap="setScope(option.value)">{{ option.label }}</view>
      </view>
      <text class="settings-tip">月份覆盖优先于全局默认。留空表示继承上一级；填写 0 表示明确为 0。</text>
      <text v-if="state.scope === 'month' && existing" class="settings-clear" role="button" @tap="clearOverride">恢复继承全局设置</text>
      <view class="settings-field">
        <view class="settings-label-row">
          <text class="settings-label">未记录收入比例</text>
          <text class="settings-inherit">当前生效 {{ formatPercentBps(effective.missingRevenueRatioBps) }}</text>
        </view>
        <view class="settings-input-row">
          <input v-model="state.ratioText" class="settings-input" type="digit" placeholder="未设置，按 0%" />
          <text class="settings-unit">%</text>
          <text class="settings-suggest" role="button" @tap="state.ratioText = '10.00'">采用 10%</text>
        </view>
      </view>
      <view class="settings-field">
        <view class="settings-label-row">
          <text class="settings-label">兜底参考毛利率</text>
          <text class="settings-inherit">当前生效 {{ effective.fallbackMarginBps == null ? '待配置' : formatPercentBps(effective.fallbackMarginBps) }}</text>
        </view>
        <view class="settings-input-row">
          <input v-model="state.fallbackText" class="settings-input" type="digit" placeholder="留空表示待配置" />
          <text class="settings-unit">%</text>
        </view>
      </view>
      <view class="settings-field">
        <view class="settings-label-row">
          <text class="settings-label">计划营业天数</text>
          <text class="settings-inherit">当前生效 {{ effective.plannedDays }} 天（默认自然日）</text>
        </view>
        <view class="settings-input-row">
          <input v-model="state.daysText" class="settings-input" type="number" :placeholder="`自然日 ${naturalDays(month)} 天`" />
          <text class="settings-unit">天</text>
        </view>
      </view>
      <view class="settings-owner-row">
        <view>
          <text class="settings-label">老板人工计入机会成本</text>
          <text class="settings-tip settings-tip--inline">仅影响收益测算，不作为现金支出。</text>
        </view>
        <view class="settings-owner-switch" :class="{ 'settings-owner-switch--on': state.includeOwnerCost }" role="button"
          @tap="state.includeOwnerCost = !state.includeOwnerCost">{{ state.includeOwnerCost ? '已计入' : '未计入' }}</view>
      </view>
      <text v-if="state.error" class="settings-error">{{ state.error }}</text>
      <view class="settings-actions">
        <view class="settings-btn settings-btn--ghost" role="button" @tap="$emit('update:visible', false)">取消</view>
        <view class="settings-btn settings-btn--primary" role="button" @tap="save">{{ state.saving ? '保存中…' : '保存口径' }}</view>
      </view>
    </view>
  </wd-popup>
</template>

<style scoped lang="scss">
.analysis-settings-sheet { box-sizing: border-box; max-height: 86vh; overflow-y: auto; padding: 30rpx 28rpx calc(30rpx + env(safe-area-inset-bottom)); background: var(--app-card); }
.settings-head { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.settings-title { color: var(--app-text); font-size: 36rpx; font-weight: 800; }
.settings-close { color: var(--app-link); font-size: 27rpx; font-weight: 600; }
.settings-scope-row { display: flex; gap: 10rpx; margin-top: 20rpx; }
.settings-scope-chip { flex: 1; padding: 12rpx 0; border: 1rpx solid var(--app-border); border-radius: 14rpx; background: var(--app-surface); color: var(--app-text-2); text-align: center; font-size: 26rpx; }
.settings-scope-chip--on { border-color: var(--app-brand-border-3); background: var(--app-brand-bg); color: var(--app-brand-strong); font-weight: 700; }
.settings-tip { display: block; margin-top: 14rpx; color: var(--app-text-muted); font-size: 23rpx; line-height: 1.5; }
.settings-tip--inline { margin-top: 4rpx; }
.settings-clear { display: block; margin-top: 10rpx; color: var(--app-link); font-size: 24rpx; font-weight: 600; }
.settings-field { margin-top: 20rpx; }
.settings-label-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12rpx; }
.settings-label { color: var(--app-label); font-size: 26rpx; font-weight: 600; }
.settings-inherit { color: var(--app-text-muted); font-size: 22rpx; }
.settings-input-row { display: flex; align-items: center; gap: 10rpx; margin-top: 8rpx; }
.settings-input { box-sizing: border-box; flex: 1; min-width: 0; min-height: 74rpx; padding: 0 16rpx; border: 1rpx solid var(--app-border-input); border-radius: 14rpx; background: var(--app-surface); color: var(--app-text); font-size: 29rpx; }
.settings-unit { color: var(--app-text-muted); font-size: 26rpx; }
.settings-suggest { flex-shrink: 0; padding: 12rpx 14rpx; border-radius: 10rpx; background: var(--app-brand-bg); color: var(--app-brand-strong); font-size: 23rpx; font-weight: 600; }
.settings-owner-row { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin-top: 22rpx; padding-top: 20rpx; border-top: 1rpx solid var(--app-border-light); }
.settings-owner-switch { flex-shrink: 0; padding: 10rpx 16rpx; border-radius: 999rpx; background: var(--app-surface-2); color: var(--app-text-muted); font-size: 24rpx; font-weight: 700; }
.settings-owner-switch--on { background: var(--app-brand-bg); color: var(--app-brand-strong); }
.settings-error { display: block; margin-top: 16rpx; color: var(--app-danger); font-size: 25rpx; line-height: 1.45; }
.settings-actions { display: grid; grid-template-columns: 1fr 1.6fr; gap: 14rpx; margin-top: 26rpx; }
.settings-btn { display: flex; align-items: center; justify-content: center; min-height: 82rpx; border-radius: 16rpx; font-size: 28rpx; font-weight: 700; }
.settings-btn--ghost { background: var(--app-surface-2); color: var(--app-text-2); }
.settings-btn--primary { background: var(--app-brand-btn); color: #fff; }
</style>
