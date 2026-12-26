<script setup>
import { preferredView, switchViewMode } from '../../../shared/web-view.js';
defineProps({ login: Boolean });
const manual = Boolean(preferredView());
</script>

<template>
  <view class="web-links">
    <a v-if="login" href="/#register">注册账号</a>
    <text role="button" @tap="switchViewMode('desktop')">切换电脑版</text>
    <text v-if="manual" role="button" @tap="switchViewMode('auto')">恢复自动识别</text>
  </view>
</template>

<style scoped>
.web-links { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 18px; padding: 15px 0 8px; font-size: 13px; color: var(--app-text-green); }
.web-links a { color: inherit; text-decoration: none; }
.web-links text { cursor: pointer; }
</style>
