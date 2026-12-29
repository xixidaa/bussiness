import { browserSessionId, rememberBrowserSession, browserHeaders } from '../../../shared/browser-account.js';
import { shallowRef } from 'vue';
import { createReceiptApi, createUserApi } from '../../../shared/receipt-api.js';
import { appendLog, setLogAccount } from './debug-log.js';
import { networkState, startNetworkMonitor } from './network.js';

const SESSION_KEY = 'merchant-receipt-session';
// 小程序构建由 Vite 注入接口域名；Node 集成测试通过全局变量提供隔离地址。
let browser = false;
let origin;
// #ifdef H5
if (typeof window !== 'undefined') {
  browser = true;
  origin = window.location.origin;
}
// #endif
// #ifndef H5
origin = import.meta.env?.VITE_RECEIPT_API_ORIGIN || globalThis.__RECEIPT_API_ORIGIN__;
// #endif
export const sessionUser = shallowRef(null);
let sessionCheck;
let requestSequence = 0;
// 写操作计数：看板据此判断是否因录入/编辑变化而需要重新拉取（tab 缓存失效用）
const mutationCount = shallowRef(0);
export function getMutationCount() {
  return mutationCount.value;
}

export const storage = {
  getItem(key) {
    if (browser && key === SESSION_KEY) return browserSessionId();
    try {
      const value = uni.getStorageSync(key);
      return value === '' ? null : value;
    } catch (error) {
      console.error('读取本地存储失败', error);
      return null;
    }
  },
  setItem(key, value) {
    if (browser && key === SESSION_KEY) return rememberBrowserSession(value);
    try {
      uni.setStorageSync(key, value);
      return true;
    } catch (error) {
      console.error('保存本地存储失败', error);
      return false;
    }
  },
  removeItem(key) {
    if (browser && key === SESSION_KEY) return rememberBrowserSession(null);
    try {
      uni.removeStorageSync(key);
    } catch (error) {
      console.error('清理本地存储失败', error);
    }
  }
};

function clearSession() {
  storage.removeItem(SESSION_KEY);
  setLogAccount('');
  sessionUser.value = null;
}

async function send(method, path, data) {
  if (!origin) {
    appendLog('error', '未配置接口地址', { method, path });
    return Promise.resolve({ error: '尚未配置台账接口地址', status: 0 });
  }
  const token = storage.getItem(SESSION_KEY);
  startNetworkMonitor();
  const requestId = ++requestSequence;
  const readOnly = method === 'GET' || (method === 'POST' && path === '/receipts/trends');
  const delays = [1000, 2500];
  let attemptNumber = 0;

  const attempt = () => new Promise((resolve) => {
    const startedAt = Date.now();
    const network = networkState.value;
    attemptNumber += 1;
    const detail = () => ({
      method, path, requestId, attempt: attemptNumber, durationMs: Date.now() - startedAt,
      networkType: network.type, currentNetworkType: networkState.value.type,
      networkChangedAt: networkState.value.changedAt, networkVersion: network.version
    });
    if (token !== storage.getItem(SESSION_KEY)) {
      resolve({ error: '登录状态已变化，请重试', status: 0 });
      return;
    }
    if (!network.connected || network.switching) {
      const error = network.connected ? '正在切换网络，请稍后重试' : '网络已断开，请检查连接';
      appendLog('info', '网络未就绪，暂缓请求', detail());
      resolve({ error, status: 0 });
      return;
    }
    uni.request({
      url: `${origin.replace(/\/$/, '')}/api${path}`,
      method,
      data,
      timeout: 10000,
      header: browser ? browserHeaders(token) : token ? { Authorization: `Bearer ${token}` } : {},
      success({ data: body, statusCode: status }) {
        if (token !== storage.getItem(SESSION_KEY)) {
          resolve({ error: '登录状态已变化，请重试', status: 0 });
          return;
        }
        // 旧网络上的读取结果与 401 不影响新网络下的页面或登录状态。
        if (network.version !== networkState.value.version && (readOnly || status === 401)) {
          appendLog('info', '忽略切网前的响应', { ...detail(), status });
          resolve({ error: '网络已变化，请重试', status: 0 });
          return;
        }
        if (status === 401 && token && token === storage.getItem(SESSION_KEY)) {
          appendLog('warn', '会话过期', { ...detail(), status });
          clearSession();
          if (path !== '/users/me') uni.reLaunch({ url: '/pages/login/index' });
        }
        if (status >= 200 && status < 300 && body?.code === 0) {
          // /receipts/trends 虽是 POST，但属读操作，不使看板缓存失效。
          if (method !== 'GET' && path !== '/receipts/trends') mutationCount.value += 1;
          appendLog('info', '请求成功', { ...detail(), status });
          resolve({ data: body.data, status });
          return;
        }
        const error = body?.message || `接口请求失败（${status}）`;
        appendLog('error', '接口返回失败', { ...detail(), status, message: error });
        if (status >= 500) console.error('台账接口请求失败', method, path, status);
        resolve({ error, status });
      },
      fail(error) {
        appendLog('error', '网络请求失败', {
          ...detail(),
          message: String(error?.errMsg || error?.message || error || '')
        });
        console.error('台账网络请求失败', method, path, error);
        resolve({ error: '网络请求失败，请检查连接后重试', status: 0 });
      }
    });
  });
  if (networkState.value.switching) await new Promise((resolve) => setTimeout(resolve, 1200));
  let result = await attempt();
  for (const delay of delays) {
    if (!readOnly || !result.error || (result.status !== 0 && result.status < 500)
      || !networkState.value.connected || token !== storage.getItem(SESSION_KEY)) return result;
    appendLog('info', '准备重试请求', {
      method, path, requestId, attempt: attemptNumber + 1, status: result.status,
      retryDelayMs: delay, networkType: networkState.value.type
    });
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (token !== storage.getItem(SESSION_KEY) || !networkState.value.connected) return result;
    result = await attempt();
  }
  return result;
}

export const receiptApi = createReceiptApi(send);
export const receiptItemsApi = {
  read: (query) => send('GET', '/receipt-items', query),
  write: (payload) => send('POST', '/receipt-items', payload),
  undo: (id) => send('POST', '/receipt-items', { action: 'undo', id, requestId: 'undo-' + id })
};
export const productCategoriesApi = {
  read: () => send('GET', '/product-categories'),
  write: (payload) => send('POST', '/product-categories', payload)
};
export const dailyProfitApi = {
  read: (period) => send('GET', '/daily-profits', { period }),
  write: (payload) => send('POST', '/daily-profits', payload)
};
export const businessAnalysisApi = {
  backfill: (payload) => send('POST', '/analysis/backfill', payload),
  costs: () => send('GET', '/analysis/costs'),
  saveCost: (payload) => send('POST', '/analysis/costs', payload),
  settings: () => send('GET', '/analysis/settings'),
  saveSettings: (payload) => send('POST', '/analysis/settings', payload)
};
const userApi = createUserApi(send);

export async function signIn(account, password) {
  const result = await userApi.login({ account, password });
  if (result.error) return result;
  const { id, name, role, storeName } = result.data;
  const token = browser ? result.data.sessionId : result.data.token;
  if (!token || !storage.setItem(SESSION_KEY, token)) {
    return { error: '无法保存登录状态，请重试' };
  }
  setLogAccount(id);
  sessionUser.value = { id, name, role, storeName };
  return result;
}

export async function signOut() {
  const result = await userApi.logout();
  if (!result.error) clearSession();
  return result;
}

export function hasSessionToken() {
  return Boolean(storage.getItem(SESSION_KEY));
}

export function getSessionToken() {
  return storage.getItem(SESSION_KEY);
}

export function restoreSession({ refreshProfile = false } = {}) {
  if (sessionUser.value && !refreshProfile) return Promise.resolve({ data: sessionUser.value });
  const token = storage.getItem(SESSION_KEY);
  if (!token) return Promise.resolve({ status: 401 });
  if (sessionCheck?.token === token) return sessionCheck.promise;

  const check = { token, promise: userApi.me().then((result) => {
    if (sessionCheck === check) sessionCheck = null;
    if (token !== storage.getItem(SESSION_KEY)) {
      return sessionUser.value ? { data: sessionUser.value } : { status: 401 };
    }
    if (!result.error) {
      setLogAccount(result.data.id);
      sessionUser.value = result.data;
    }
    return result.error && result.status !== 401 && sessionUser.value
      ? { data: sessionUser.value }
      : result;
  }) };
  sessionCheck = check;
  return check.promise;
}

export async function requireUser(options) {
  const result = await restoreSession(options);
  if (result.status === 401) uni.reLaunch({ url: '/pages/login/index' });
  return result;
}
