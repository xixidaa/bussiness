// 网络诊断日志：环形缓冲 + 本地持久化，仅记录失败与关键节点，避免泄露业务数据。
let scope = '';
let logs = [];
export function setLogAccount(account) {
  const next = account || '';
  if (next !== scope) logs = [];
  scope = next;
}
function logKey() { return 'receipt-debug-logs:' + scope; }
const MAX_LOGS = 200;

function read() {
  if (!scope) return logs.slice();
  try {
    const value = uni.getStorageSync(logKey());
    return Array.isArray(value) ? value : [];
  } catch (error) {
    return [];
  }
}

function write(entries) {
  if (!scope) { logs = entries.slice(-MAX_LOGS); return; }
  try {
    uni.setStorageSync(logKey(), entries.slice(-MAX_LOGS));
  } catch (error) {
    console.error('保存诊断日志失败', error);
  }
}

export function appendLog(level, event, detail = {}) {
  const entry = {
    at: new Date().toISOString(),
    level,
    event,
    ...detail,
    path: detail.path?.replace(/(\/receipts\/)[^/?]+$/, '$1…')
  };
  const logs = read();
  logs.push(entry);
  write(logs);
}

export function getLogs() {
  return read().slice().reverse();
}

export function clearLogs() {
  logs = [];
  try {
    uni.removeStorageSync(logKey());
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
