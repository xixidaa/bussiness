<script setup>
import { preferredView, switchViewMode } from '../../../shared/web-view.js';
const manual = Boolean(preferredView());
</script>

<template>
  <div class="view-links">
    <button type="button" @click="switchViewMode('mobile')">切换手机版</button>
    <button v-if="manual" type="button" @click="switchViewMode('auto')">恢复自动识别</button>
  </div>
</template>

<style scoped>
.view-links { display: flex; gap: 14px; margin-top: 6px; }
.view-links button { border: 0; background: none; padding: 4px 0; color: #087668; cursor: pointer; font-size: 13px; }
.view-links button:hover { text-decoration: underline; }
</style>
