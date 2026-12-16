import test from 'node:test';
import assert from 'node:assert/strict';
import { nextTick, reactive, ref, shallowRef, watch } from '../miniprogram/node_modules/vue/index.mjs';

const page = await import('node:fs/promises').then(({ readFile }) =>
  readFile(new URL('../miniprogram/src/components/QuickReceipt.vue', import.meta.url), 'utf8'));
const script = page.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '');

function createQuickReceipt() {
  const state = { today: '2026-12-16', toasts: [] };
  const saved = new Map();
  const sessionUser = shallowRef({ id: 'admin' });
  const dependencies = {
    reactive, ref, shallowRef, watch,
    defineEmits: () => () => {},
    createReceiptRequestId: () => 'request-id',
    receiptItemsApi: {},
    sessionUser,
    storage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => { saved.set(key, value); return true; },
      removeItem: (key) => { saved.delete(key); }
    },
    channelLabel: { cash: '现金' },
    formatMoney: (value) => `¥${Number(value).toFixed(2)}`,
    todayPeriod: () => state.today
  };
  const execute = new Function(...Object.keys(dependencies), `${script}
    return { start, open, form };`);
  return {
    ...execute(...Object.values(dependencies)),
    state, saved, sessionUser,
    uni: { showToast: (payload) => state.toasts.push(payload) }
  };
}

async function startWith(instance) {
  globalThis.uni = instance.uni;
  instance.start();
  await nextTick();
}

test('点击记一笔每天只提示一次支付方式，3 秒自动消失', async () => {
  const instance = createQuickReceipt();
  await startWith(instance);
  assert.equal(instance.open.value, true);
  assert.deepEqual(instance.state.toasts, [{
    title: '提示：请注意修改支付方式，每天只提醒一次',
    icon: 'none',
    duration: 3000
  }]);
  assert.equal(instance.saved.get('quick-receipt-tip-date:admin'), '2026-12-16');

  instance.open.value = false;
  await startWith(instance);
  assert.equal(instance.state.toasts.length, 1);

  instance.open.value = false;
  instance.state.today = '2026-12-17';
  await startWith(instance);
  assert.equal(instance.state.toasts.length, 2);
  assert.equal(instance.saved.get('quick-receipt-tip-date:admin'), '2026-12-17');
});

test('不同账号分别记录每天的提示状态', async () => {
  const instance = createQuickReceipt();
  await startWith(instance);
  assert.equal(instance.state.toasts.length, 1);

  instance.sessionUser.value = { id: 'staff' };
  await nextTick();
  await startWith(instance);
  assert.equal(instance.state.toasts.length, 2);
  assert.equal(instance.saved.get('quick-receipt-tip-date:staff'), '2026-12-16');
});
