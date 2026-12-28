<script setup>
import { ref, watch } from 'vue';
import { parsePercentInput } from '../../services/business-analysis/money.js';

const props = defineProps({
  modelValue: { type: Number, default: 0 }
});
const emit = defineEmits(['update:modelValue']);
const text = ref((props.modelValue / 100).toFixed(2));
let focused = false;

function display(bps) {
  return (Number(bps || 0) / 100).toFixed(2);
}

watch(() => props.modelValue, (value) => {
  if (!focused) text.value = display(value);
});

function fromSlider(event) {
  const bps = Number(event?.detail?.value);
  if (Number.isFinite(bps)) emit('update:modelValue', bps);
}

function fromInput(event) {
  const value = event?.detail?.value ?? event?.target?.value ?? '';
  text.value = value;
  const bps = parsePercentInput(value);
  if (bps != null) emit('update:modelValue', bps);
}

function focus() {
  focused = true;
}

function blur() {
  focused = false;
  text.value = display(props.modelValue);
}
</script>

<template>
  <view class="margin-input">
    <view class="margin-input-row">
      <slider class="margin-slider" :value="modelValue" :min="0" :max="10000" :step="1"
        active-color="#0f766e" background-color="var(--app-surface-3)" block-size="20"
        @changing="fromSlider" @change="fromSlider" />
      <view class="margin-number">
        <input class="margin-number-input" type="digit" :value="text" aria-label="模拟毛利率"
          @input="fromInput" @focus="focus" @blur="blur" />
        <text class="margin-number-unit">%</text>
      </view>
    </view>
    <view class="margin-scale"><text>0%</text><text>50%</text><text>100%</text></view>
  </view>
</template>

<style scoped>
.margin-input { width: 100%; }
.margin-input-row { display: flex; align-items: center; gap: 18rpx; }
.margin-slider { flex: 1; min-width: 0; margin: 0; }
.margin-number { display: flex; align-items: center; flex: 0 0 90px; height: 72rpx; padding: 0 14rpx; border: 1rpx solid var(--app-border-input); border-radius: 14rpx; background: var(--app-surface); }
.margin-number-input { flex: 1; min-width: 0; height: 64rpx; color: var(--app-text); font-size: 18px; font-weight: 700; text-align: right; font-variant-numeric: tabular-nums; }
.margin-number-unit { color: var(--app-text-muted); font-size: var(--analysis-body); margin-left: 4rpx; }
.margin-scale { display: flex; justify-content: space-between; margin: 4rpx 110px 0 12rpx; color: var(--app-text-muted); font-size: var(--analysis-note); }
</style>
