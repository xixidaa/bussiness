<script setup>
import { computed, ref } from 'vue';
import { formatLocalPeriod, periodTimestamp } from '../services/period.js';

const props = defineProps({
  modelValue: { type: String, required: true },
  precision: { type: String, required: true },
  today: { type: String, required: true },
  earliest: { type: String, default: '2020-01-01' },
  displayValue: String,
  title: { type: String, default: '选择日期' },
  trigger: { type: Boolean, default: true },
  zIndex: { type: Number, default: 15 },
  disabled: Boolean
});
const emit = defineEmits(['update:modelValue']);
const visible = ref(false);
defineExpose({ open });
const pickerTypes = { day: 'date', month: 'year-month', year: 'year' };
const periodUnits = { year: '年', month: '月', date: '日' };
const minDate = computed(() => periodTimestamp(props.earliest));
const maxDate = computed(() => new Date(periodTimestamp(props.today)).setHours(23, 59, 59, 999));
const selected = computed(() => periodTimestamp(props.modelValue || props.today));

function formatOption(type, value) {
  return `${value}${periodUnits[type]}`;
}

function open() {
  if (!props.disabled) visible.value = true;
}

function confirm({ value }) {
  if (props.disabled) return;
  const period = formatLocalPeriod(new Date(value), props.precision);
  if (period !== props.modelValue) emit('update:modelValue', period);
}
</script>

<template>
  <view class="picker-field">
    <wd-cell v-if="trigger" :value="displayValue || modelValue" placeholder="请选择日期" value-align="left" is-link center ellipsis
      :arrow-direction="visible ? 'up' : 'down'" :aria-expanded="visible" :aria-disabled="disabled"
      :custom-class="disabled ? 'picker-trigger picker-trigger-disabled' : 'picker-trigger'" @click="open" />
    <wd-datetime-picker v-model:visible="visible" :model-value="selected" :type="pickerTypes[precision]"
      :title="title" :min-date="minDate" :max-date="maxDate" :formatter="formatOption"
      confirm-button-text="确定" :z-index="zIndex" root-portal @confirm="confirm" />
  </view>
</template>
