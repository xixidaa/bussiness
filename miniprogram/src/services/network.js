import { shallowRef } from 'vue';
import { appendLog } from './debug-log.js';

export const networkState = shallowRef({
  connected: true, type: 'unknown', switching: false, changedAt: null, version: 0
});
export const networkRecovery = shallowRef(0);
let started = false;
let recoveryTimer;

export function startNetworkMonitor() {
  if (started) return;
  started = true;
  uni.onNetworkStatusChange(updateNetwork);
  const version = networkState.value.version;
  uni.getNetworkType({
    success({ networkType }) {
      // 异步初始快照不能覆盖更新的切网事件。
      if (version !== networkState.value.version) return;
      networkState.value = { ...networkState.value, connected: networkType !== 'none', type: networkType };
      appendLog('info', '初始网络状态', { networkType });
    },
    fail(error) { console.error('获取网络状态失败', error); }
  });
}

function updateNetwork({ isConnected, networkType }) {
  const previous = networkState.value;
  if (previous.connected === isConnected && previous.type === networkType) return;
  clearTimeout(recoveryTimer);
  networkState.value = {
    connected: isConnected, type: networkType, switching: isConnected,
    changedAt: new Date().toISOString(), version: previous.version + 1
  };
  appendLog('info', '网络状态变化', {
    previousNetworkType: previous.type, networkType, isConnected,
    networkChangedAt: networkState.value.changedAt, networkVersion: networkState.value.version
  });
  if (!isConnected) return;
  // 连续的断网、Wi-Fi、蜂窝网络事件合并为一次恢复通知。
  recoveryTimer = setTimeout(() => {
    networkState.value = { ...networkState.value, switching: false };
    appendLog('info', '网络恢复，刷新当前页面', { networkType: networkState.value.type });
    networkRecovery.value += 1;
  }, 1200);
}
