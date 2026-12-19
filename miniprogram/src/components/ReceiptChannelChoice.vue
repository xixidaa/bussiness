<script setup>
import { channels } from '../services/period.js';

defineProps({ modelValue: String, disabled: Boolean });
const emit = defineEmits(['update:modelValue']);
const options = ['cash', 'wechat', 'alipay', 'other'].map((key) => channels.find(({ value }) => value === key));
</script>

<template>
  <wd-radio-group type="button" direction="horizontal" checked-color="var(--app-brand)"
    custom-style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" :model-value="modelValue" :disabled="disabled"
    @update:model-value="emit('update:modelValue', $event)">
    <wd-radio v-for="option in options" :key="option.value" :value="option.value"
      custom-style="margin:0;min-width:0;max-width:none;min-height:44px;box-sizing:border-box;display:flex;align-items:center;justify-content:center">{{ option.label }}</wd-radio>
  </wd-radio-group>
</template>
