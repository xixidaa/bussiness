import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, reactive, ref, shallowRef, watch } from '../miniprogram/node_modules/vue/index.mjs';
import { channels, channelLabel, formatMoney, money } from '../miniprogram/src/services/period.js';
import { useReceiptItemPages } from '../miniprogram/src/services/use-receipt-item-pages.js';
import { parseProfitCents, profitRate, profitRateText } from '../miniprogram/src/services/receipt-profit.js';

const editorFile = await readFile(new URL('../miniprogram/src/components/ReceiptItemEditor.vue', import.meta.url), 'utf8');
const fieldsFile = await readFile(new URL('../miniprogram/src/components/ReceiptItemFields.vue', import.meta.url), 'utf8');
const itemsFile = await readFile(new URL('../miniprogram/src/components/LedgerReceiptItems.vue', import.meta.url), 'utf8');

function scriptOf(file) {
  return file.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '');
}

const row = (overrides = {}) => ({
  id: 'receipt-1', channel: 'wechat', period: '2026-12-15', amount: 20, people: 1,
  updatedAt: '2026-12-15T01:00:00.000Z', ...overrides
});
const item = (overrides = {}) => ({
  id: 'item-1', productName: '牛奶', amountCents: 2000, profitCents: 320, createdAt: '2026-12-15T01:00:00.000Z', ...overrides
});

function createEditor({ item: initialItem = item(), row: initialRow = row(), write } = {}) {
  const sessionUser = shallowRef({ id: 'admin' });
  const writes = [];
  const events = [];
  let requestId = 0;
  const deps = {
    computed, reactive, ref, shallowRef,
    watch: () => {}, onMounted: () => {}, onUnmounted: () => {}, nextTick: (callback) => callback && callback(),
    useKeyboardSheet: () => ({ keyboardHeight: ref(0), cover: ref(0), scrollStyle: ref('') }),
    profitRateText,
    createReceiptRequestId: () => 'test-item-request-' + String(++requestId).padStart(4, '0'),
    receiptItemsApi: {
      write: async (payload) => {
        writes.push(payload);
        return write ? write(payload, writes.length) : { data: { ...payload } };
      }
    },
    sessionUser, channelLabel, money,
    rememberRecentCategory: () => {},
    ReceiptItemFields: {},
    defineProps: () => ({ item: initialItem, row: initialRow }),
    defineEmits: () => (event, ...args) => events.push([event, ...args])
  };
  const execute = new Function(...Object.keys(deps),
    `${scriptOf(editorFile)}\nreturn { form, error, pending, saving, submitText, moved, metaText, validate, save, close, focus, onEntered, drawerStyle, scrollStyle, windowHeight };`);
  const page = execute(...Object.values(deps));
  return { ...page, writes, events, sessionUser, row: initialRow, item: initialItem };
}

test('编辑逐笔弹窗回填原值、校验金额与毛利并实时显示渠道迁移状态', () => {
  const editor = createEditor();
  assert.equal(editor.form.channel, 'wechat');
  assert.equal(editor.form.amount, '20.00');
  assert.equal(editor.form.profit, '3.20');
  assert.equal(editor.form.productName, '牛奶');
  assert.equal(editor.moved.value, false);
  assert.equal(editor.submitText.value, '保存修改');
  assert.equal(editor.metaText.value, '2026-12-15 · 原渠道 微信');

  editor.form.channel = 'alipay';
  assert.equal(editor.moved.value, true);
  assert.equal(editor.metaText.value, '2026-12-15 · 保存后移至支付宝（原渠道 微信）');
  assert.equal(editor.validate(), '');
  editor.form.amount = '0';
  assert.match(editor.validate(), /收款金额/);
  editor.form.amount = '1.001';
  assert.match(editor.validate(), /收款金额/);
  editor.form.amount = ' 12.50 ';
  editor.form.profit = '1.001';
  assert.match(editor.validate(), /毛利金额/);
  editor.form.profit = '-2.20';
  assert.equal(editor.validate(), '');
  editor.form.profit = '';
  assert.equal(editor.validate(), '');

  const emptyProfit = createEditor({ item: item({ profitCents: null }) });
  assert.equal(emptyProfit.form.profit, '');
});

test('编辑保存提交同一份幂等载荷，网络失败保留待确认载荷重试', async () => {
  let responses = [
    { error: '网络请求失败，请检查连接后重试', status: 0 },
    { data: { id: 'item-1', channel: 'alipay', amountCents: 1250, profitCents: -220 } }
  ];
  const editor = createEditor({ write: () => responses.shift() });
  editor.form.channel = 'alipay';
  editor.form.amount = ' 12.50 ';
  editor.form.productName = ' 酸奶 ';
  editor.form.profit = '-2.20';

  await editor.save();
  assert.equal(editor.writes.length, 1);
  assert.deepEqual(editor.writes[0], {
    action: 'update', id: 'item-1', requestId: 'test-item-request-0001',
    channel: 'alipay', amount: '12.50', productName: '酸奶', profit: '-2.20',
    categoryId: null,
    expectedUpdatedAt: '2026-12-15T01:00:00.000Z'
  });
  assert.ok(editor.pending.value);
  assert.match(editor.error.value, /待确认/);
  assert.equal(editor.submitText.value, '重试保存');
  assert.equal(editor.events.length, 0);

  await editor.save();
  assert.equal(editor.writes.length, 2);
  assert.deepEqual(editor.writes[1], editor.writes[0]);
  assert.equal(editor.pending.value, null);
  assert.equal(editor.error.value, '');
  assert.deepEqual(editor.events, [['saved', { id: 'item-1', channel: 'alipay', amountCents: 1250, profitCents: -220 }]]);
});

test('编辑遇到业务校验保留弹窗提示，遇到版本冲突或记录不存在交给列表刷新', async () => {
  const business = createEditor({ write: () => ({ error: '该渠道本月只有月汇总，请先核对月账并补齐日记录', status: 400 }) });
  business.form.channel = 'alipay';
  await business.save();
  assert.equal(business.error.value, '该渠道本月只有月汇总，请先核对月账并补齐日记录');
  assert.equal(business.pending.value, null);
  assert.equal(business.events.length, 0);

  const conflict = createEditor({ write: () => ({ error: '日汇总已更新，请刷新后重试', status: 409 }) });
  await conflict.save();
  assert.deepEqual(conflict.events, [['failed', '日汇总已更新，请刷新后重试']]);
  assert.equal(conflict.pending.value, null);

  const invalid = createEditor();
  invalid.form.amount = '0';
  await invalid.save();
  assert.match(invalid.error.value, /收款金额/);
  assert.equal(invalid.writes.length, 0);

  const pending = createEditor({ write: () => ({ error: '服务暂时不可用', status: 500 }) });
  await pending.save();
  assert.ok(pending.pending.value);
  pending.close();
  assert.deepEqual(pending.events, [['close', { resync: true }]]);
  const clean = createEditor();
  clean.close();
  assert.deepEqual(clean.events, [['close', { resync: false }]]);
});

test('逐笔表单按金额与毛利实时计算毛利率，非法或空值显示占位', () => {
  const props = reactive({ channel: 'cash', amount: '20.00', productName: '', profit: '3.20', disabled: false, showRate: true });
  const events = [];
  const deps = {
    computed, ref, channels, parseProfitCents, profitRate, profitRateText,
    onMounted: () => {}, loadProductCategories: () => {}, productCategories: ref([]), recentCategories: ref([]),
    categoriesLoading: ref(false), categoriesError: ref(''), CategoryIcon: {}, CategoryPickerSheet: {},
    defineProps: () => props, defineEmits: () => (event, ...args) => events.push([event, ...args])
  };
  const execute = new Function(...Object.keys(deps),
    `${scriptOf(fieldsFile)}\nreturn { rate, channelOptions, selectChannel, onFieldFocus, activeField };`);
  const fields = execute(...Object.values(deps));
  assert.deepEqual(fields.channelOptions.map(({ label }) => label), ['现金', '微信', '支付宝', '其他']);
  assert.equal(fields.rate.value, '16.00%');
  props.profit = '-2.20';
  props.amount = '10.10';
  assert.equal(fields.rate.value, '-21.78%');
  props.profit = '';
  assert.equal(fields.rate.value, '—');
  props.profit = 'abc';
  assert.equal(fields.rate.value, '—');
  props.profit = '1';
  props.amount = '0';
  assert.equal(fields.rate.value, '—');

  fields.selectChannel('wechat');
  assert.deepEqual(events.at(-1), ['update:channel', 'wechat']);
  fields.onFieldFocus('amount');
  assert.equal(fields.activeField.value, 'amount');
  assert.deepEqual(events.at(-1), ['field-focus', 'amount']);
  const count = events.length;
  props.disabled = true;
  fields.selectChannel('alipay');
  assert.equal(events.length, count);

  assert.match(fieldsFile, /<slot\s*\/>/);
  assert.match(fieldsFile, /quick-amount-card/);
  assert.match(fieldsFile, /quick-channels/);
  assert.match(fieldsFile, /quick-grid/);
  assert.match(fieldsFile, /quick-actions/);
  assert.match(fieldsFile, /<input/);
  assert.doesNotMatch(fieldsFile, /wd-input|ReceiptChannelChoice/);
});

test('编辑弹窗为全屏抽屉，保存栏固定在滚动区外且默认聚焦金额输入框', () => {
  assert.match(editorFile, /<receipt-item-fields/);
  assert.match(editorFile, /:amount-focus="focus"/);
  assert.match(editorFile, /hide-actions/);
  assert.match(editorFile, /@after-enter="onEntered"/);
  assert.match(editorFile, /@field-focus="onFieldFocus"/);
  assert.match(editorFile, /class="item-edit-meta" :class="\{ 'receipt-hint': moved \}"/);
  assert.match(editorFile, /useKeyboardSheet\(\{ maxHeight: Infinity \}\)/);
  assert.match(editorFile, /class="item-edit-footer"[\s\S]*?:loading="saving"[^>]*@click="save">\{\{ submitText \}\}<\/wd-button>/);
  const scrollEnd = editorFile.indexOf('</scroll-view>');
  assert.ok(editorFile.indexOf('class="item-edit-footer"') > scrollEnd, '保存按钮在滚动区之外固定底部，不被遮挡');
  assert.doesNotMatch(editorFile, /item-edit-hint|wd-input/);

  const editor = createEditor();
  assert.equal(editor.focus.value, false, '动画结束前不提前聚焦');
  editor.windowHeight.value = 700;
  editor.onEntered();
  assert.equal(editor.focus.value, true, '弹窗进入后默认聚焦金额输入框');
  assert.deepEqual({ ...editor.drawerStyle.value }, { height: '700px', marginBottom: '0px' });
});

test('逐笔明细接入编辑弹窗并在保存、冲突和关闭待确认提交后刷新列表', async () => {
  const props = reactive({ row: row() });
  const reads = [];
  const events = [];
  const toasts = [];
  const deps = {
    ref, shallowRef, useReceiptItemPages, watch: () => {}, onUnmounted() {},
    createReceiptRequestId: () => 'test-request-id-0001',
    ReceiptItemEditor: {},
    receiptItemsApi: {
      read: async (query) => {
        reads.push(query);
        return { data: { items: [item()], hasMore: false } };
      },
      write: async () => ({ data: {} }),
      undo: async () => ({ data: {} })
    },
    sessionUser: shallowRef({ id: 'admin' }),
    channelLabel, formatMoney, profitRate,
    defineProps: () => props,
    defineEmits: () => (event, ...args) => events.push([event, ...args]),
    uni: { showToast: (options) => toasts.push(options) }
  };
  const execute = new Function(...Object.keys(deps),
    `${scriptOf(itemsFile)}\nreturn { editing, error, items, openedItemId, startEdit, closeEditor, editFailed, editSaved, changeItemSwipe };`);
  const page = execute(...Object.values(deps));
  const target = item();
  page.changeItemSwipe(target.id, 'right');
  assert.equal(page.openedItemId.value, target.id);
  page.startEdit(target);
  assert.equal(page.editing.value, target);
  assert.equal(page.openedItemId.value, null);
  page.closeEditor({ resync: false });
  assert.equal(page.editing.value, null);
  assert.equal(events.length, 0);

  page.startEdit(target);
  await page.editSaved({ channel: 'alipay', amountCents: 1250 });
  assert.equal(page.editing.value, null);
  assert.equal(events.at(-1)[0], 'changed');
  assert.deepEqual(toasts.at(-1), { title: '已移至支付宝', icon: 'none' });
  assert.deepEqual(reads, [{ receiptId: 'receipt-1', offset: 0, limit: 20 }]);

  page.startEdit(target);
  await page.editSaved({ channel: 'wechat', amountCents: 1250 });
  assert.deepEqual(toasts.at(-1), { title: '已保存', icon: 'success' });

  page.startEdit(target);
  page.editFailed('日汇总已更新，请刷新后重试');
  assert.equal(page.editing.value, null);
  assert.deepEqual(toasts.at(-1), { title: '日汇总已更新，请刷新后重试', icon: 'none' });
  await new Promise(setImmediate);

  page.startEdit(target);
  const before = reads.length;
  page.closeEditor({ resync: true });
  await new Promise(setImmediate);
  assert.equal(events.at(-1)[0], 'changed');
  assert.ok(reads.length > before);
  assert.match(itemsFile, /<wd-swipe-action[^>]*:model-value="openedItemId === item\.id/);
  assert.match(itemsFile, /@tap\.stop="startEdit\(item\)"[^>]*>编辑</);
  assert.match(itemsFile, /@tap\.stop="undo\(item\)"[^>]*>撤销</);
  assert.match(itemsFile, /<receipt-item-editor v-if="editing"/);
});

test('逐笔分页只发一个续页请求，失败保留记录并在原位置重试', async () => {
  const calls = [];
  const responses = [
    { error: '首屏失败' },
    { data: { items: Array.from({ length: 20 }, (_, id) => item({ id })), hasMore: true } },
    { error: '断网' },
    { data: { items: [item({ id: 20 })], hasMore: false } }
  ];
  const list = useReceiptItemPages(async (query) => {
    calls.push(query);
    return responses.shift();
  }, () => 'wechat', () => 'admin');
  await list.reload();
  assert.equal(list.pageError.value, '首屏失败');
  await list.retry();
  assert.equal(list.items.value.length, 20);
  await Promise.all([list.loadMore(), list.loadMore()]);
  assert.equal(list.pageError.value, '断网');
  assert.equal(list.items.value.length, 20);
  await list.loadMore();
  assert.equal(calls.length, 3);
  await list.retry();
  assert.equal(list.pageError.value, '');
  assert.equal(list.items.value.length, 21);
  assert.equal(list.hasMore.value, false);
  await list.loadMore();
  assert.deepEqual(calls, [0, 0, 20, 20].map((offset) => ({ receiptId: 'wechat', offset, limit: 20 })));
});

test('旧后端按实际收到的 50 笔推进，去重不影响偏移，写入后丢弃迟到的旧页', async () => {
  const calls = [];
  const list = useReceiptItemPages((query) => new Promise((resolve) => calls.push({ query, resolve })),
    () => 'wechat', () => 'admin');
  const initial = list.reload();
  calls[0].resolve({ data: { items: Array.from({ length: 50 }, (_, id) => item({ id })), hasMore: true } });
  await initial;
  const next = list.loadMore();
  assert.equal(calls[1].query.offset, 50);
  calls[1].resolve({ data: { items: [item({ id: 49 }), item({ id: 50 })], hasMore: true } });
  await next;
  assert.equal(list.items.value.length, 51);
  const stale = list.loadMore();
  assert.equal(calls[2].query.offset, 52);
  const refresh = list.reload();
  assert.equal(calls[3].query.offset, 0);
  calls[2].resolve({ data: { items: [item({ id: 51 })], hasMore: true } });
  await stale;
  assert.equal(list.loading.value, true);
  assert.deepEqual(list.items.value, []);
  calls[3].resolve({ data: { items: [item({ id: 'new' })], hasMore: false } });
  await refresh;
  assert.deepEqual(list.items.value.map(({ id }) => id), ['new']);
});

test('逐笔摘要区分负毛利、零毛利和未填毛利', async () => {
  const summary = await readFile(new URL('../miniprogram/src/components/ReceiptItemSummary.vue', import.meta.url), 'utf8');
  const props = reactive({ item: item() });
  const setup = new Function('computed', 'profitRate', 'defineProps', scriptOf(summary) + '\nreturn rate;');
  const rate = setup(computed, profitRate, () => props);
  for (const [profit, expected] of [[320, '16.00%'], [-220, '-11.00%'], [0, '0.00%'], [null, '—']]) {
    props.item.profitCents = profit;
    assert.equal(rate.value, expected);
  }
});
