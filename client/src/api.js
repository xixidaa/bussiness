import axios from 'axios';
import { createReceiptApi, createUserApi } from '../../shared/receipt-api.js';
import { browserHeaders, browserSessionId, rememberBrowserSession } from '../../shared/browser-account.js';

const request = axios.create({ baseURL: '/api', timeout: 10000 });
let sessionExpired;
export const hasSessionToken = () => Boolean(browserSessionId());
export function onSessionExpired(handler) { sessionExpired = handler; }

async function send(method, url, data) {
  const session = browserSessionId();
  const config = { method, url, headers: browserHeaders(session), ...(method === 'GET' ? { params: data } : { data }) };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (session !== browserSessionId()) throw new Error('账号已切换');
    let body;
    try {
      body = (await request(config)).data;
    } catch (error) {
      const status = error.response?.status || 0;
      if (method === 'GET' && !attempt && (!status || status >= 500)) {
        await new Promise(resolve => setTimeout(resolve, 300));
        continue;
      }
      if (status === 401 && session && session === browserSessionId()) {
        rememberBrowserSession(null);
        sessionExpired?.();
      }
      const failure = new Error(error.response?.data?.message || error.message || '网络异常');
      failure.status = status;
      throw failure;
    }
    if (session !== browserSessionId()) throw new Error('账号已切换');
    if (body.code !== 0) throw new Error(body.message || '接口请求失败');
    if (url === '/users/login' && (!body.data.sessionId || !rememberBrowserSession(body.data.sessionId))) {
      throw new Error('无法保存登录状态，请检查浏览器存储权限');
    }
    if (url === '/users/logout') rememberBrowserSession(null);
    return body.data;
  }
}

export const receiptApi = createReceiptApi(send);
export const userApi = createUserApi(send);
