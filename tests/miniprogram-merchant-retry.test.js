import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { shallowRef } from '../miniprogram/node_modules/vue/index.mjs';
import { createReceiptApi, createUserApi } from '../shared/receipt-api.js';

const source = (await readFile(new URL('../miniprogram/src/services/merchant.js', import.meta.url), 'utf8'))
  .replace(/^import .+;\s*$/gm, '')
  .replace('import.meta.env?.VITE_RECEIPT_API_ORIGIN || globalThis.__RECEIPT_API_ORIGIN__', "'https://test.local'")
  .replace(/^export /gm, '');

function createMerchant(responses, onDelay = () => {}) {
  const requests = [];
  const storage = new Map([['merchant-receipt-session', 'token-admin']]);
  const networkState = shallowRef({ connected: true, type: 'wifi', version: 0, changedAt: null, switching: false });
  const logs = [];
  const uni = {
    getStorageSync: (key) => storage.get(key) ?? '',
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key),
    reLaunch() {},
    request(options) {
      requests.push(options);
      const response = responses.shift();
      if (typeof response === 'function') response(options, networkState);
      else if (response.failure) options.fail({ errMsg: '模拟网络错误' });
      else options.success(response);
    }
  };
  const timer = (resolve, delay) => { onDelay(storage, networkState, delay); resolve(); };
  const appendLog = (level, event, detail) => logs.push({ level, event, ...detail });
  const execute = new Function('shallowRef', 'createReceiptApi', 'createUserApi', 'uni', 'setTimeout', 'console', 'appendLog', 'setLogAccount', 'networkState', 'startNetworkMonitor',
    `${source}\nreturn { receiptApi, getMutationCount, restoreSession, signIn, hasSessionToken, sessionUser };`);
  return { ...execute(shallowRef, createReceiptApi, createUserApi, uni, timer, { error() {} }, appendLog, () => {}, networkState, () => {}), requests, storage, logs, networkState };
}

test('批量趋势读取失败后重试一次，成功后不视为台账写入', async () => {
  const merchant = createMerchant([
    { statusCode: 503, data: { message: '暂时不可用' } },
    { statusCode: 200, data: { code: 0, data: [[]] } }
  ]);
  assert.deepEqual((await merchant.receiptApi.trends([{ dimension: 'month' }])).data, [[]]);
  assert.equal(merchant.requests.length, 2);
  assert.equal(merchant.getMutationCount(), 0);
});

test('写入失败不自动重试，账号变化后旧读取请求不重试', async () => {
  const write = createMerchant([{ failure: true }]);
  assert.equal((await write.receiptApi.create({})).status, 0);
  assert.equal(write.requests.length, 1);

  const read = createMerchant([{ statusCode: 503, data: { message: '暂时不可用' } }],
    (storage) => storage.set('merchant-receipt-session', 'token-other'));
  assert.equal((await read.receiptApi.trends([{ dimension: 'month' }])).status, 503);
  assert.equal(read.requests.length, 1);
});

test('读取连接重置按 1 秒和 2.5 秒退避，最多三次，日志含耗时且不含凭据', async () => {
  const delays = [];
  const m = createMerchant([{ failure: true }, { failure: true }, { failure: true }],
    (_, __, delay) => delays.push(delay));
  assert.equal((await m.restoreSession()).status, 0);
  assert.deepEqual(delays, [1000, 2500]);
  assert.equal(m.requests.length, 3);
  assert.ok(m.hasSessionToken());
  const failures = m.logs.filter((entry) => entry.event === '网络请求失败');
  assert.deepEqual(failures.map((entry) => entry.attempt), [1, 2, 3]);
  assert.ok(failures.every((entry) => entry.networkType === 'wifi' && entry.durationMs >= 0));
  assert.ok(!JSON.stringify(m.logs).includes('token-admin'));
});

test('已知断网不发起请求，重试等待中断网则停止', async () => {
  const m = createMerchant([]);
  m.networkState.value = { ...m.networkState.value, connected: false };
  assert.equal((await m.receiptApi.list({})).status, 0);
  assert.equal(m.requests.length, 0);
  const n = createMerchant([{ failure: true }], (_, state) => {
    state.value = { ...state.value, connected: false };
  });
  await n.receiptApi.list({});
  assert.equal(n.requests.length, 1);
});

test('切网前的 401 不注销，稳定网络上的真实 401 才清除会话', async () => {
  const user = { id: 'admin' };
  const m = createMerchant([
    (options, state) => {
      state.value = { ...state.value, type: '4g', version: 1 };
      options.success({ statusCode: 401, data: { message: '旧网络返回' } });
    },
    { statusCode: 200, data: { code: 0, data: user } }
  ]);
  assert.deepEqual((await m.restoreSession()).data, user);
  assert.ok(m.hasSessionToken());
  const n = createMerchant([{ statusCode: 401, data: { message: '会话已过期' } }]);
  assert.equal((await n.restoreSession()).status, 401);
  assert.equal(n.hasSessionToken(), false);
  assert.equal(n.requests.length, 1);
});

test('登录连接失败保持单次提交，不自动重发密码且日志不记录密码', async () => {
  const m = createMerchant([{ failure: true }]);
  assert.equal((await m.signIn('admin', 'private-password')).status, 0);
  assert.equal(m.requests.length, 1);
  assert.ok(!JSON.stringify(m.logs).includes('private-password'));
});
