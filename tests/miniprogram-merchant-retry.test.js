import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { shallowRef } from '../miniprogram/node_modules/vue/index.mjs';
import { createReceiptApi, createUserApi } from '../shared/receipt-api.js';

const source = (await readFile(new URL('../miniprogram/src/services/merchant.js', import.meta.url), 'utf8'))
  .replace(/^import .+;\s*$/gm, '')
  .replace('import.meta.env.VITE_RECEIPT_API_ORIGIN', "'https://test.local'")
  .replace(/^export /gm, '');

function createMerchant(responses, onDelay = () => {}) {
  const requests = [];
  const storage = new Map([['merchant-receipt-session', 'token-admin']]);
  const uni = {
    getStorageSync: (key) => storage.get(key) ?? '',
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key),
    request(options) {
      requests.push(options);
      const response = responses.shift();
      if (response.failure) options.fail({ errMsg: '模拟网络错误' });
      else options.success(response);
    }
  };
  const timer = (resolve) => { onDelay(storage); resolve(); };
  const execute = new Function('shallowRef', 'createReceiptApi', 'createUserApi', 'uni', 'setTimeout', 'console',
    `${source}\nreturn { receiptApi, getMutationCount };`);
  return { ...execute(shallowRef, createReceiptApi, createUserApi, uni, timer, { error() {} }), requests };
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
