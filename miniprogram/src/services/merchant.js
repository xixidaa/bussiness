import { shallowRef } from 'vue';
import { createReceiptApi, createUserApi } from '../../../shared/receipt-api.js';

const SESSION_KEY = 'merchant-receipt-session';
const origin = import.meta.env.VITE_RECEIPT_API_ORIGIN;
export const sessionUser = shallowRef(null);
let sessionCheck;
// 写操作计数：看板据此判断是否因录入/编辑变化而需要重新拉取（tab 缓存失效用）
let mutationCount = 0;
export function getMutationCount() {
  return mutationCount;
}

export const storage = {
  getItem(key) {
    try {
      const value = uni.getStorageSync(key);
      return value === '' ? null : value;
    } catch (error) {
      console.error('读取本地存储失败', error);
      return null;
    }
  },
  setItem(key, value) {
    try {
      uni.setStorageSync(key, value);
      return true;
    } catch (error) {
      console.error('保存本地存储失败', error);
      return false;
    }
  },
  removeItem(key) {
    try {
      uni.removeStorageSync(key);
    } catch (error) {
      console.error('清理本地存储失败', error);
    }
  }
};

function clearSession() {
  storage.removeItem(SESSION_KEY);
  sessionUser.value = null;
}

function send(method, path, data) {
  if (!origin) return Promise.resolve({ error: '尚未配置台账接口地址', status: 0 });
  const token = storage.getItem(SESSION_KEY);

  const attempt = () => new Promise((resolve) => {
    uni.request({
      url: `${origin.replace(/\/$/, '')}/api${path}`,
      method,
      data,
      timeout: 10000,
      header: token ? { Authorization: `Bearer ${token}` } : {},
      success({ data: body, statusCode: status }) {
        if (status === 401 && token && token === storage.getItem(SESSION_KEY)) {
          clearSession();
          if (path !== '/users/me') uni.reLaunch({ url: '/pages/login/index' });
        }
        if (status >= 200 && status < 300 && body?.code === 0) {
          // /receipts/trends 虽是 POST，但属读操作，不使看板缓存失效。
          if (method !== 'GET' && path !== '/receipts/trends') mutationCount += 1;
          resolve({ data: body.data, status });
          return;
        }
        const error = body?.message || `接口请求失败（${status}）`;
        if (status >= 500) console.error('台账接口请求失败', method, path, status);
        resolve({ error, status });
      },
      fail(error) {
        console.error('台账网络请求失败', method, path, error);
        resolve({ error: '网络请求失败，请检查连接后重试', status: 0 });
      }
    });
  });
  return attempt().then(async (result) => {
    const readOnly = method === 'GET' || (method === 'POST' && path === '/receipts/trends');
    if (!readOnly || !result.error || (result.status !== 0 && result.status < 500)
      || token !== storage.getItem(SESSION_KEY)) return result;
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (token !== storage.getItem(SESSION_KEY)) return result;
    return attempt();
  });
}

export const receiptApi = createReceiptApi(send);
const userApi = createUserApi(send);

export async function signIn(account, password) {
  const result = await userApi.login({ account, password });
  if (result.error) return result;
  const { token, id, name, role, storeName } = result.data;
  if (!storage.setItem(SESSION_KEY, token)) {
    return { error: '无法保存登录状态，请重试' };
  }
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
    if (!result.error) sessionUser.value = result.data;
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
