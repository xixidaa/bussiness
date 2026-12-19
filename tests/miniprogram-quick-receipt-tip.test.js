import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, nextTick, reactive, ref, shallowRef, watch } from '../miniprogram/node_modules/vue/index.mjs';
import { channels, channelLabel, formatMoney } from '../miniprogram/src/services/period.js';
import { parseProfitCents, profitRate } from '../miniprogram/src/services/receipt-profit.js';

const page = await readFile(new URL('../miniprogram/src/components/QuickReceipt.vue', import.meta.url), 'utf8');
const script = page.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '');

function createQuickReceipt(t, write = async ({ channel, amount }) => ({
  data: { channel, amountCents: Math.round(Number(amount) * 100) }
})) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { today: '2026-12-16', events: [] };
  const saved = new Map();
  const sessionUser = shallowRef({ id: 'admin' });
  const props = reactive({ pageActive: true });
  const dependencies = {
    computed, reactive, ref, shallowRef, watch, nextTick, channels, channelLabel, formatMoney, parseProfitCents, profitRate,
    useKeyboardSheet: () => ({ keyboardHeight: ref(0), scrollStyle: ref('') }),
    defineExpose: () => {},
    onUnmounted: (callback) => { state.unmount = callback; },
    defineProps: () => props,
    defineEmits: () => (event) => state.events.push(event),
    createReceiptRequestId: () => 'request-id',
    receiptItemsApi: { write },
    sessionUser,
    storage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => { saved.set(key, value); return true; },
      removeItem: (key) => { saved.delete(key); }
    },
    todayPeriod: () => state.today
  };
  const execute = new Function(...Object.keys(dependencies), `${script}
    return { start, close, open, form, save, tip, error, rate, channelOptions, selectChannel };`);
  return { ...execute(...Object.values(dependencies)), state, saved, sessionUser, props };
}

test('支付方式每天仅在首次打开记一笔时提醒，3 秒自动消失', (t) => {
  const receipt = createQuickReceipt(t);
  receipt.start();
  assert.equal(receipt.open.value, true);
  assert.match(receipt.tip.value, /请注意修改支付方式/);
  assert.equal(receipt.saved.get('quick-receipt-tip-date:admin'), '2026-12-16');
  t.mock.timers.tick(2999);
  assert.match(receipt.tip.value, /请注意修改支付方式/);
  t.mock.timers.tick(1);
  assert.equal(receipt.tip.value, '');

  receipt.close();
  receipt.start();
  assert.equal(receipt.tip.value, '');
  receipt.close();
  receipt.state.today = '2026-12-17';
  receipt.start();
  assert.match(receipt.tip.value, /请注意修改支付方式/);
  assert.equal(receipt.saved.get('quick-receipt-tip-date:admin'), '2026-12-17');
  receipt.close();
  assert.equal(receipt.tip.value, '');
});

test('连续记账替换提示并重置 3 秒计时，成功提示不含撤销入口', async (t) => {
  const receipt = createQuickReceipt(t);
  receipt.start();
  Object.assign(receipt.form, { channel: 'wechat', amount: '4.5' });
  await receipt.save();
  assert.equal(receipt.open.value, false);
  assert.equal(receipt.tip.value, '✓ 已记微信 ¥4.50');

  t.mock.timers.tick(2000);
  receipt.start();
  assert.equal(receipt.tip.value, '');
  receipt.form.amount = '1200';
  await receipt.save();
  assert.equal(receipt.tip.value, '✓ 已记现金 ¥1,200.00');
  t.mock.timers.tick(2999);
  assert.equal(receipt.tip.value, '✓ 已记现金 ¥1,200.00');
  t.mock.timers.tick(1);
  assert.equal(receipt.tip.value, '');
  assert.equal(receipt.state.events.filter((event) => event === 'changed').length, 2);
  assert.doesNotMatch(page, /撤销|receiptItemsApi\.undo/);
});

test('账号切换清空成功提示，并独立记录每天的支付方式提醒', async (t) => {
  const receipt = createQuickReceipt(t);
  receipt.start();
  receipt.form.amount = '10';
  await receipt.save();
  receipt.sessionUser.value = { id: 'staff' };
  await nextTick();
  assert.equal(receipt.tip.value, '');
  receipt.start();
  assert.match(receipt.tip.value, /请注意修改支付方式/);
  assert.equal(receipt.saved.get('quick-receipt-tip-date:staff'), '2026-12-16');
});

test('切页和卸载清理提示，延迟到达的成功响应只刷新数据', async (t) => {
  let finish;
  const receipt = createQuickReceipt(t, () => new Promise(resolve => { finish = resolve; }));
  receipt.start();
  receipt.form.amount = '10';
  const saving = receipt.save();
  receipt.props.pageActive = false;
  await nextTick();
  assert.equal(receipt.tip.value, '');
  receipt.props.pageActive = true;
  await nextTick();
  finish({ data: { amountCents: 1000, channel: 'cash' } });
  await saving;
  assert.equal(receipt.tip.value, '');
  assert.ok(receipt.state.events.includes('changed'));

  receipt.start();
  receipt.form.amount = '20';
  const second = receipt.save();
  finish({ data: { amountCents: 2000, channel: 'cash' } });
  await second;
  assert.equal(receipt.tip.value, '✓ 已记现金 ¥20.00');
  receipt.state.unmount();
  assert.equal(receipt.tip.value, '');
});

test('记一笔按金额卡片、横排渠道与双列输入排布，毛利率实时计算', (t) => {
  const receipt = createQuickReceipt(t);
  assert.deepEqual(receipt.channelOptions.map(({ label }) => label), ['现金', '微信', '支付宝', '其他']);
  receipt.form.amount = '26';
  receipt.form.profit = '3.10';
  assert.equal(receipt.rate.value, '11.92%');
  receipt.form.profit = '-2.20';
  receipt.form.amount = '10.10';
  assert.equal(receipt.rate.value, '-21.78%');
  receipt.form.profit = '';
  assert.equal(receipt.rate.value, '—');
  receipt.selectChannel('wechat');
  assert.equal(receipt.form.channel, 'wechat');

  const order = ['quick-amount-card', 'quick-channels', 'quick-grid', 'quick-actions'].map((name) => page.indexOf(name));
  assert.ok(order.every((index) => index > -1));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(page, /id="field-profit"[\s\S]*id="field-product"/);
});

test('保存失败不显示成功提示，待确认重试沿用原提交', async (t) => {
  const writes = [];
  const receipt = createQuickReceipt(t, async (payload) => {
    writes.push(payload);
    return writes.length === 1
      ? { error: '网络请求失败', status: 0 }
      : { data: { amountCents: 1000, channel: 'cash' } };
  });
  receipt.start();
  receipt.form.amount = '10';
  await receipt.save();
  assert.equal(receipt.open.value, true);
  assert.equal(receipt.error.value, '网络请求失败');
  assert.doesNotMatch(receipt.tip.value, /已记/);
  receipt.close();
  receipt.start();
  await receipt.save();
  assert.deepEqual(writes[1], writes[0]);
  assert.equal(receipt.tip.value, '✓ 已记现金 ¥10.00');
  assert.equal(receipt.saved.has('quick-receipt-pending:admin'), false);
});
