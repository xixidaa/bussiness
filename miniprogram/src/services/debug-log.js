// 网络诊断日志：环形缓冲 + 本地持久化，仅记录失败与关键节点，避免泄露业务数据。
const LOG_KEY = 'receipt-debug-logs';
const MAX_LOGS = 200;

function read() {
  try {
    const value = uni.getStorageSync(LOG_KEY);
    return Array.isArray(value) ? value : [];
  } catch (error) {
    return [];
  }
}

function write(logs) {
  try {
    uni.setStorageSync(LOG_KEY, logs.slice(-MAX_LOGS));
  } catch (error) {
    console.error('保存诊断日志失败', error);
  }
}

export function appendLog(level, event, detail = {}) {
  const entry = {
    at: new Date().toISOString(),
    level,
    event,
    ...detail
  };
  const logs = read();
  logs.push(entry);
  write(logs);
}

export function getLogs() {
  return read().slice().reverse();
}

export function clearLogs() {
  try {
    uni.removeStorageSync(LOG_KEY);
  } catch (error) {
    console.error('清理诊断日志失败', error);
  }
}

// 表头连续点按三次进入日志页，避免误触暴露入口。
export function createTripleTap(handler) {
  let count = 0;
  let timer = null;
  return () => {
    count += 1;
    if (timer) clearTimeout(timer);
    if (count >= 3) {
      count = 0;
      timer = null;
      handler();
      return;
    }
    timer = setTimeout(() => { count = 0; timer = null; }, 600);
  };
}

export function openDebugLog() {
  uni.navigateTo({ url: '/pages/debug-log/index' });
}
