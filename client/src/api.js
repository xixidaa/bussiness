import axios from 'axios';
import { createReceiptApi, createUserApi } from '../../shared/receipt-api.js';

const SESSION_KEY = 'merchant-receipt-session';
const request = axios.create({ baseURL: '/api', timeout: 10000 });
let sessionToken = sessionStorage.getItem(SESSION_KEY);
let sessionExpired;

export function setSessionToken(token) {
  sessionToken = token;
  if (token) sessionStorage.setItem(SESSION_KEY, token);
  else sessionStorage.removeItem(SESSION_KEY);
}

export function hasSessionToken() {
  return Boolean(sessionToken);
}

export function onSessionExpired(handler) {
  sessionExpired = handler;
}

request.interceptors.request.use((config) => {
  if (sessionToken) config.headers.Authorization = `Bearer ${sessionToken}`;
  return config;
});

request.interceptors.response.use(
  (response) => {
    const body = response.data;
    if (body.code !== 0) return Promise.reject(new Error(body.message || '接口请求失败'));
    return body.data;
  },
  (error) => {
    const status = error.response?.status;
    const config = error.config;
    if (config?.method?.toUpperCase() === 'GET' && !config.receiptRetried
      && (!status || status >= 500) && config.headers.Authorization === `Bearer ${sessionToken}`) {
      config.receiptRetried = true;
      return new Promise((resolve) => setTimeout(resolve, 300)).then(() => {
        if (config.headers.Authorization === `Bearer ${sessionToken}`) return request(config);
        return Promise.reject(error);
      });
    }
    if (status === 401 && sessionToken && error.config?.headers.Authorization === `Bearer ${sessionToken}`) {
      setSessionToken(null);
      sessionExpired?.();
    }
    const message = error.response?.data?.message || error.message || '网络异常';
    const failure = new Error(message);
    failure.status = status || 0;
    return Promise.reject(failure);
  }
);

function send(method, url, data) {
  return request({ method, url, ...(method === 'GET' ? { params: data } : { data }) });
}

export const receiptApi = createReceiptApi(send);
export const userApi = createUserApi(send);
