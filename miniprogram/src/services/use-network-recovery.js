import { computed, watch } from 'vue';
import { onHide, onShow, onUnload } from '@dcloudio/uni-app';
import { networkRecovery, networkState, startNetworkMonitor } from './network.js';

export function useNetworkRecovery(refresh) {
  let stop;
  function unsubscribe() {
    if (stop) stop();
    stop = null;
  }
  onShow(() => {
    startNetworkMonitor();
    unsubscribe();
    stop = watch(networkRecovery, async () => {
      try { await refresh(); }
      catch (error) { console.error('网络恢复后刷新页面失败', error); }
    });
  });
  onHide(unsubscribe);
  onUnload(unsubscribe);
  return computed(() => !networkState.value.connected ? '网络已断开，请检查连接'
    : networkState.value.switching ? '正在切换网络，连接恢复后自动刷新' : '');
}
