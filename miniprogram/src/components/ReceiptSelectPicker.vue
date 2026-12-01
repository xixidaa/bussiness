<script setup>
import { computed, ref } from 'vue';

const props = defineProps({
  modelValue: { type: [String, Array], required: true },
  options: { type: Array, required: true },
  title: { type: String, required: true },
  displayValue: String,
  disabled: Boolean
});
const emit = defineEmits(['update:modelValue']);
const visible = ref(false);
const multiple = computed(() => Array.isArray(props.modelValue));
const label = computed(() => multiple.value ? props.displayValue
  : props.options.find((option) => option.value === props.modelValue).label);

function open() {
  if (!props.disabled) visible.value = true;
}

function confirm({ value }) {
  if (!props.disabled && (multiple.value ? value.length : value !== props.modelValue)) emit('update:modelValue', value);
}
</script>

<template>
  <view class="picker-field">
    <wd-cell :value="label" value-align="left" is-link center ellipsis :arrow-direction="visible ? 'up' : 'down'"
      :aria-expanded="visible" :aria-disabled="disabled" :custom-class="disabled ? 'picker-trigger picker-trigger-disabled' : 'picker-trigger'" @click="open" />
    <wd-select-picker v-model:visible="visible" :model-value="modelValue" :columns="options"
      :title="title" :type="multiple ? 'checkbox' : 'radio'" :min="multiple ? 1 : 0"
      confirm-button-text="确定" root-portal @confirm="confirm" />
  </view>
</template>
