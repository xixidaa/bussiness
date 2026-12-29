<script setup>
import { computed } from 'vue';
import { categoryIconSrc, normalizeCategoryIconKey } from '../../../shared/product-categories.js';

const props = defineProps({
  iconKey: { type: String, default: 'other' },
  size: { type: String, default: '44rpx' }
});

const base = import.meta.env?.BASE_URL || '/';
const iconBase = `${base.endsWith('/') ? base : base + '/'}static/category-icons`;
const src = computed(() => categoryIconSrc(normalizeCategoryIconKey(props.iconKey), iconBase));
</script>

<template>
  <image class="category-icon" :src="src" mode="aspectFit" :style="{ width: size, height: size }" />
</template>

<style scoped>
.category-icon { display: block; flex: none; }
</style>
