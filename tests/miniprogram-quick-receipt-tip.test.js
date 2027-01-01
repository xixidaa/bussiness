import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, nextTick, reactive, ref, shallowRef, watch } from '../miniprogram/node_modules/vue/index.mjs';
import { channelLabel, formatMoney } from '../miniprogram/src/services/period.js';
import { profitRateText } from '../miniprogram/src/services/receipt-profit.js';

const page = await readFile(new URL('../miniprogram/src/components/QuickReceipt.vue', import.meta.url), 'utf8');
const script = page.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '');

function createQuickReceipt(t, write = async ({ channel, amount }) => ({
  data: { channel, amountCents: Math.round(Number(amount) * 100) }
})) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { today: '2026-12-16', events: [], remembered: [] };
  const saved = new Map();
  const sessionUser = shallowRef({ id: 'admin' });
  const props = reactive({ pageActive: true });
  const dependencies = {
    computed, reactive, ref, shallowRef, watch, nextTick, channelLabel, formatMoney, profitRateText,
    useKeyboardSheet: () => {
      state.keyboardHeight ??= ref(0);
      state.cover ??= ref(0);
      return { keyboardHeight: state.keyboardHeight, cover: state.cover, scrollStyle: ref('') };
    },
    defineExpose: () => {},
    onUnmounted: (callback) => { state.unmount = callback; },
    onMounted: () => {},
    defineProps: () => props,
    defineEmits: () => (event) => state.events.push(event),
    createReceiptRequestId: () => 'request-id',
    receiptItemsApi: { write },
    loadProductCategories: () => {},
    rememberRecentCategory: (id) => state.remembered.push(id),
    sessionUser,
    storage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => { saved.set(key, value); return true; },
      removeItem: (key) => { saved.delete(key); }
    },
    todayPeriod: () => state.today
  };
  const execute = new Function(...Object.keys(dependencies), `${script}
    return { start, close, open, form, save, tip, error, drawerStyle, scrollStyle, windowHeight, rateText };`);
  return { ...execute(...Object.values(dependencies)), state, saved, sessionUser, props };
}

test('支付方式提示常驻固定横幅，不受时间与保存结果影响且不写按天缓存', async (t) => {
  const receipt = createQuickReceipt(t);
  assert.match(page, /class="payment-tip-banner/);
  assert.match(page, /请注意核对收款方式/);
  assert.doesNotMatch(page, /showDailyTip|quick-receipt-tip-date|v-if="tip && open"/);
  assert.ok(page.indexOf('payment-tip-banner') < page.indexOf('<scroll-view'), '提示横幅位于滚动区上方固定位置');

  receipt.start();
  assert.equal(receipt.open.value, true);
  assert.equal(receipt.tip.value, '', '常驻提示不占结果浮层 tip');
  assert.equal(receipt.saved.has('quick-receipt-tip-date:admin'), false);
  t.mock.timers.tick(10_000);
  assert.equal(receipt.tip.value, '');

  receipt.close();
  receipt.start();
  assert.equal(receipt.open.value, true);
  t.mock.timers.tick(5_000);
  assert.equal(receipt.tip.value, '');
});

test('保存成功结果浮层 3 秒自动消失，与顶部常驻提示互不干扰', async (t) => {
  const receipt = createQuickReceipt(t);
  receipt.start();
  Object.assign(receipt.form, { channel: 'wechat', amount: '4.5' });
  await receipt.save();
  assert.equal(receipt.open.value, false);
  assert.equal(receipt.tip.value, '✓ 已记微信 ¥4.50');
  assert.match(page, /请注意核对收款方式/);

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

test('账号切换清空成功提示，切换后打开弹窗不写按天提醒缓存', async (t) => {
  const receipt = createQuickReceipt(t);
  receipt.start();
  receipt.form.amount = '10';
  await receipt.save();
  receipt.sessionUser.value = { id: 'staff' };
  await nextTick();
  assert.equal(receipt.tip.value, '');
  receipt.start();
  assert.equal(receipt.open.value, true);
  assert.equal(receipt.saved.has('quick-receipt-tip-date:staff'), false);
  assert.match(page, /请注意核对收款方式/);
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

test('记一笔复用共享表单组件并传入保存与重试文案', () => {
  assert.match(page, /<receipt-item-fields/);
  assert.match(page, /v-model:channel="form\.channel"/);
  assert.match(page, /:amount-focus="focus"/);
  assert.match(page, /hide-actions/);
  assert.doesNotMatch(page, /class="quick-amount-card"/);
  assert.doesNotMatch(page, /class="quick-channels"/);
  assert.doesNotMatch(page, /class="quick-grid"/);
});

test('记一笔使用全屏抽屉且保存按钮固定在滚动区外、键盘弹出时贴键盘上方', (t) => {
  assert.match(page, /class="quick-drawer" :style="drawerStyle"/);
  const scrollIndex = page.indexOf('<scroll-view');
  const scrollEnd = page.indexOf('</scroll-view>', scrollIndex);
  const footerIndex = page.indexOf('class="quick-footer"');
  assert.ok(scrollIndex > 0 && footerIndex > scrollEnd, '保存栏位于滚动区之外、固定在抽屉底部');
  assert.match(page, /class="quick-footer"[\s\S]*?:loading="busy"[^>]*@click="save">\{\{ pending \? '重试确认' : '保存收款' \}\}/);

  const receipt = createQuickReceipt(t);
  receipt.start();
  receipt.windowHeight.value = 700;
  receipt.state.cover.value = 0;
  assert.deepEqual(JSON.parse(JSON.stringify(receipt.drawerStyle.value)), { height: '700px', marginBottom: '0px' }, '无键盘时为全屏高度');
  receipt.state.cover.value = 300;
  assert.deepEqual(JSON.parse(JSON.stringify(receipt.drawerStyle.value)), { height: '400px', marginBottom: '300px' },
    '键盘弹出时抽屉高度收缩为键盘上方空间、底部抬高到键盘顶边');
  assert.match(receipt.scrollStyle.value, /height:\d+px/);
  receipt.form.amount = '100';
  receipt.form.profit = '20';
  assert.equal(receipt.rateText.value, '20.00%');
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
  receipt.form.categoryId = 'snacks';
  await receipt.save();
  assert.deepEqual(receipt.state.remembered, [], '保存未确认时不更新最近使用');
  assert.equal(receipt.open.value, true);
  assert.equal(receipt.error.value, '网络请求失败');
  assert.doesNotMatch(receipt.tip.value, /已记/);
  receipt.close();
  receipt.start();
  await receipt.save();
  assert.deepEqual(writes[1], writes[0]);
  assert.deepEqual(receipt.state.remembered, ['snacks'], '重试成功后只记录一次');
  assert.equal(receipt.tip.value, '✓ 已记现金 ¥10.00');
  assert.equal(receipt.saved.has('quick-receipt-pending:admin'), false);
});
