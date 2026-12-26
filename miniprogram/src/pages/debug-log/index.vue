<script setup>
import { onShow } from '@dcloudio/uni-app';
import { ref } from 'vue';
import { clearLogs, getLogs } from '../../services/debug-log.js';

const logs = ref([]);
const buildVersion = __RECEIPT_BUILD_VERSION__;
const showDetail = ref('');
const copyFallback = ref('');

function load() {
  copyFallback.value = '';
  logs.value = getLogs();
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function summary(entry) {
  const parts = [entry.method, entry.path, entry.status !== undefined ? `HTTP ${entry.status}` : ''];
  return parts.filter(Boolean).join(' · ');
}

function detail(entry) {
  const lines = [`时间：${entry.at}`, `事件：${entry.event}`, `级别：${entry.level}`];
  if (entry.method) lines.push(`方法：${entry.method}`);
  if (entry.path) lines.push(`路径：${entry.path}`);
  if (entry.status !== undefined) lines.push(`状态：${entry.status}`);
  if (entry.message) lines.push(`信息：${entry.message}`);
  if (entry.networkType !== undefined) lines.push(`发起网络：${entry.networkType}`);
  if (entry.currentNetworkType !== undefined) lines.push(`当前网络：${entry.currentNetworkType}`);
  if (entry.previousNetworkType !== undefined) lines.push(`原网络：${entry.previousNetworkType}`);
  if (entry.isConnected !== undefined) lines.push(`已连接：${entry.isConnected}`);
  if (entry.networkChangedAt) lines.push(`最近切网：${entry.networkChangedAt}`);
  if (entry.networkVersion !== undefined) lines.push(`网络版本：${entry.networkVersion}`);
  if (entry.requestId !== undefined) lines.push(`请求编号：${entry.requestId}`);
  if (entry.attempt !== undefined) lines.push(`尝试次数：${entry.attempt}`);
  if (entry.durationMs !== undefined) lines.push(`请求耗时：${entry.durationMs}ms`);
  if (entry.retryDelayMs !== undefined) lines.push(`重试间隔：${entry.retryDelayMs}ms`);
  return lines.join('\n');
}

function toggle(index) {
  const key = logs.value[index].at + logs.value[index].event;
  showDetail.value = showDetail.value === key ? '' : key;
}

function clear() {
  uni.showModal({
    title: '清空日志',
    content: '确定清空全部诊断日志？',
    success({ confirm }) {
      if (!confirm) return;
      clearLogs();
      load();
    }
  });
}

function copyAll() {
  const text = logs.value.map(detail).join('\n---\n');
  if (!text) return;
  uni.setClipboardData({
    data: `当前包版本：v${buildVersion}\n---\n${text}`,
    success: () => uni.showToast({ title: '已复制', icon: 'success' }),
    fail: () => {
      copyFallback.value = text;
      uni.showToast({ title: '请长按选择并复制日志', icon: 'none' });
    }
  });
}

onShow(load);
</script>

<template>
  <view class="screen debug-screen">
    <textarea v-if="copyFallback" :value="copyFallback" aria-label="手动复制日志" />
    <wd-card custom-class="wot-panel" custom-content-class="wot-panel-content">
      <view class="debug-heading">
        <text class="title">诊断日志</text>
        <text class="muted">{{ logs.length }} 条</text>
      </view>
      <text class="muted">当前包版本 v{{ buildVersion }}</text>
      <view class="debug-actions">
        <wd-button size="small" :round="false" variant="soft" :disabled="!logs.length" @click="copyAll">复制全部</wd-button>
        <wd-button size="small" :round="false" variant="soft" :disabled="!logs.length" @click="clear">清空</wd-button>
      </view>
    </wd-card>

    <view v-if="!logs.length" class="panel muted">暂无日志</view>
    <view v-for="(entry, index) in logs" :key="index" class="panel log-item" @click="toggle(index)">
      <view class="log-row">
        <text class="log-level" :class="`level-${entry.level}`">{{ entry.level }}</text>
        <text class="log-time muted">{{ formatTime(entry.at) }}</text>
      </view>
      <text class="log-event">{{ entry.event }}</text>
      <text class="log-summary muted">{{ summary(entry) }}</text>
      <text v-if="entry.message" class="log-message">{{ entry.message }}</text>
      <text v-if="showDetail === entry.at + entry.event" class="log-detail muted">{{ detail(entry) }}</text>
    </view>
  </view>
</template>

<style scoped>
.debug-heading { display: flex; justify-content: space-between; align-items: baseline; }
.debug-actions { display: flex; gap: 16rpx; margin-top: 20rpx; }
.log-item { padding: 18rpx; }
.log-row { display: flex; justify-content: space-between; align-items: center; gap: 12rpx; }
.log-level { padding: 2rpx 12rpx; border-radius: 8rpx; font-size: 22rpx; background: var(--app-surface-2); color: var(--app-text-green); }
.log-level.level-error { background: var(--app-log-error-bg); color: var(--app-log-error-text); }
.log-level.level-warn { background: var(--app-log-warn-bg); color: var(--app-log-warn-text); }
.log-time { font-size: 22rpx; }
.log-event { display: block; margin-top: 10rpx; font-size: 28rpx; font-weight: 600; }
.log-summary { display: block; margin-top: 6rpx; font-size: 23rpx; }
.log-message { display: block; margin-top: 8rpx; font-size: 23rpx; overflow-wrap: anywhere; }
.log-detail { display: block; margin-top: 12rpx; padding-top: 12rpx; border-top: 1rpx solid var(--app-border); font-size: 22rpx; white-space: pre-wrap; }
</style>
