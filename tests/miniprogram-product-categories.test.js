import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { computed, ref } from '../miniprogram/node_modules/vue/index.mjs';
import { CATEGORY_ICONS, DEFAULT_PRODUCT_CATEGORIES, QUICK_CATEGORY_LIMIT, resolveQuickCategories } from '../shared/product-categories.js';
import { productCategoriesApi, sessionUser } from '../miniprogram/src/services/merchant.js';
import {
  loadProductCategories, recentCategories, rememberRecentCategory, resetProductCategories
} from '../miniprogram/src/services/product-categories.js';
import { createEntrySession, receiptPayload } from '../client/src/utils/entry-session.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const pages = JSON.parse(read('miniprogram/src/pages.json'));
const receiptEditor = read('miniprogram/src/components/ReceiptEditor.vue');
const itemFields = read('miniprogram/src/components/ReceiptItemFields.vue');
const quickReceipt = read('miniprogram/src/components/QuickReceipt.vue');
const itemEditor = read('miniprogram/src/components/ReceiptItemEditor.vue');
const itemSummary = read('miniprogram/src/components/ReceiptItemSummary.vue');
const categoryPicker = read('miniprogram/src/components/CategoryPickerSheet.vue');
const categoryIconPicker = read('miniprogram/src/components/CategoryIconPickerSheet.vue');
const categoryPage = read('miniprogram/src/pages/categories/index.vue');
const settingsSheet = read('miniprogram/src/components/business-analysis/AnalysisSettingsSheet.vue');
const ledgerPage = read('miniprogram/src/pages/ledger/index.vue');

test('商品管理注册为独立页面，内置图标本地资源同时复制到两端', () => {
  const route = pages.pages.find((item) => item.path === 'pages/categories/index');
  assert.ok(route);
  assert.equal(route.style.navigationBarTitleText, '商品管理');
  assert.equal(pages.tabBar.list.some((item) => item.pagePath === 'pages/categories/index'), false);
  assert.ok(CATEGORY_ICONS.length >= 20 && CATEGORY_ICONS.length <= 30);
  let iconTotalBytes = 0;
  for (const { key } of CATEGORY_ICONS) {
    for (const base of ['miniprogram/src/static/category-icons', 'client/public/category-icons']) {
      const file = new URL(`../${base}/${key}.png`, import.meta.url);
      assert.equal(existsSync(file), true, `${base}/${key}.png 应存在`);
      assert.ok(statSync(file).size > 500 && statSync(file).size < 5000, `${key}.png 应为压缩后的有效小图标`);
      if (base.startsWith('miniprogram')) iconTotalBytes += statSync(file).size;
    }
  }
  assert.ok(iconTotalBytes < 120 * 1024, `30 张品类图标总大小应远低于 200KB，当前 ${(iconTotalBytes / 1024).toFixed(1)}KB`);
  const picker = read('miniprogram/src/components/CategoryIconPickerSheet.vue');
  assert.match(picker, /CATEGORY_ICONS/);
  assert.match(picker, /内置 \{\{ CATEGORY_ICONS\.length \}\} 个零售品类图标/);
  assert.match(picker, /@touchmove\.stop="handlePopupTouchMove"/);
});

test('录入页增加选填品类选择器、管理入口与多品类提示', () => {
  assert.match(receiptEditor, /商品品类<span class="entry-optional">（选填）<\/span>/);
  assert.match(receiptEditor, /请选择品类/);
  assert.match(receiptEditor, /entry-category-manage/);
  assert.match(receiptEditor, /多笔收款含不同品类时，请留空/);
  assert.match(receiptEditor, /<category-picker-sheet/);
  assert.match(receiptEditor, /@manage="manageCategories"/);
  assert.match(receiptEditor, /uni\.navigateTo\(\{ url: '\/pages\/categories\/index' \}\)/);
  assert.match(receiptEditor, /rememberRecentCategory\(write\.payload\.categoryId\)/);
  assert.match(receiptEditor, /loadProductCategories\(\{ force: true \}\)/);
});

test('记一笔与编辑单笔展示五个快捷品类，全部按钮打开网格选择器并支持清除', () => {
  assert.match(itemFields, /v-for="category in visibleRecentCategories"/);
  assert.match(itemFields, /\.quick-category-grid\s*\{[^}]*grid-template-columns:\s*repeat\(5, minmax\(0, 1fr\)\)/);
  assert.match(itemFields, /class="quick-category-head">[\s\S]*?最近使用<\/text>\s*<view class="quick-all-link"[^>]*@tap="openCategoryPicker">全部 ›<\/view>/);
  assert.doesNotMatch(itemFields, /quick-category-all|>全部<|quick-category-chip/);
  assert.match(itemFields, /v-if="selectedCategory" class="quick-cat-selected-note">[\s\S]*?再点一次取消/);
  assert.doesNotMatch(itemFields, /暂无最近使用/);
  assert.match(itemFields, /toggleRecent\(category\.id\)/);
  assert.match(itemFields, /<category-picker-sheet/);
  assert.match(itemFields, /商品品类（选填）/);
  assert.match(itemFields, /emit\('update:categoryId'/);
  assert.match(quickReceipt, /v-model:categoryId="form\.categoryId"/);
  assert.match(quickReceipt, /categoryId: form\.categoryId \|\| null/);
  assert.match(quickReceipt, /rememberRecentCategory\(payload\.categoryId\)/);
  assert.match(itemEditor, /v-model:categoryId="form\.categoryId"/);
  assert.match(itemEditor, /categoryId: form\.categoryId \|\| null/);
  assert.match(categoryPicker, /全部品类/);
  assert.match(categoryPicker, /清除选择/);
  assert.match(categoryPicker, /管理品类/);
  assert.match(categoryPicker, /@touchmove\.stop="handlePopupTouchMove"/);
  assert.match(categoryPicker, /v-else-if="categories\.length <= 9" class="category-grid"/);
  assert.match(categoryPicker, /<scroll-view v-else scroll-y class="category-grid-scroll">/);
  assert.match(categoryPicker, /\.category-tile\s*\{[^}]*height:\s*92rpx/);
  assert.match(categoryPicker, /\.category-grid\s*\{[^}]*gap:\s*12rpx\s+14rpx/);
  assert.match(categoryPicker, /\.category-grid-scroll\s*\{[^}]*height:\s*300rpx/);
  assert.equal(3 * 92 + 2 * 12, 300, '三行格子高度加间距恰好等于滚动容器高度，无半行裁切');
});

test('本地最近使用与接口均取五项，保存后立即置顶去重，未选品类不改变顺序', async (t) => {
  const categories = DEFAULT_PRODUCT_CATEGORIES.map((item) => ({ ...item, id: item.iconKey }));
  const previousUser = sessionUser.value;
  sessionUser.value = { id: 'category-test' };
  t.after(() => {
    resetProductCategories();
    sessionUser.value = previousUser;
  });
  t.mock.method(productCategoriesApi, 'read', async () => ({ data: { categories, recent: categories } }));
  await loadProductCategories();
  const names = () => recentCategories.value.map(({ name }) => name);
  assert.deepEqual(names(), ['烟', '白酒', '啤酒', '日用品', '饮料']);
  rememberRecentCategory('snacks');
  assert.deepEqual(names(), ['零食', '烟', '白酒', '啤酒', '日用品']);
  rememberRecentCategory('beer');
  rememberRecentCategory(null);
  assert.deepEqual(names(), ['啤酒', '零食', '烟', '白酒', '日用品']);
});

test('从全部品类选择第六项只临时置顶，再次点击取消且不修改最近使用', () => {
  const categories = DEFAULT_PRODUCT_CATEGORIES.map((item) => ({ ...item, id: item.iconKey }));
  const recentCategories = ref([categories[4], categories[0], categories[2]]);
  const props = ref({ categoryId: '' });
  const deps = {
    computed, ref, channels: [], onMounted: () => {}, productCategories: ref(categories), recentCategories,
    resolveQuickCategories, QUICK_CATEGORY_LIMIT, defineProps: () => props.value,
    defineEmits: () => (event, id) => {
      assert.equal(event, 'update:categoryId');
      props.value.categoryId = id;
    }
  };
  const script = itemFields.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import[\s\S]*?from [^;]+;/gm, '');
  const fields = new Function(...Object.keys(deps),
    `${script}\nreturn { visibleRecentCategories, selectedCategory, chooseCategory, toggleRecent };`)(...Object.values(deps));
  const names = () => fields.visibleRecentCategories.value.map(({ name }) => name);
  const original = ['饮料', '烟', '啤酒', '白酒', '日用品'];
  assert.deepEqual(names(), original);
  fields.toggleRecent('beer');
  assert.equal(fields.selectedCategory.value.name, '啤酒');
  assert.deepEqual(names(), original);
  fields.chooseCategory('snacks');
  assert.deepEqual(names(), ['零食', ...original.slice(0, 4)]);
  fields.toggleRecent('snacks');
  assert.equal(props.value.categoryId, '');
  assert.deepEqual(names(), original);
  assert.deepEqual(recentCategories.value.map(({ name }) => name), original.slice(0, 3));
});

test('明细卡片的品类标签在右列跨两行居中，商品名单独展示并保留整行左滑', () => {
  assert.match(itemSummary, /\.item-r-grid\s*\{[^}]*grid-template-columns:\s*184rpx minmax\(0, 1fr\) 176rpx;[^}]*align-items:\s*center/);
  assert.match(itemSummary, /class="item-payment">\s*<text class="item-amt">[^<]+<\/text>\s*<text class="item-time">{{ time }}/);
  assert.match(itemSummary, /class="item-margin">[\s\S]*?毛利未填[\s\S]*?item\.profitCents < 0[\s\S]*?毛利率 {{ rate }}<\/text>\s*<\/view>/);
  assert.match(itemSummary, /v-if="item.categoryName" class="item-cat-wrap">\s*<view class="item-cat">[\s\S]*?item\.categoryIconKey/);
  assert.match(itemSummary, /\.item-cat\s*\{[^}]*width:\s*176rpx;[^}]*height:\s*64rpx;[^}]*white-space:\s*nowrap/);
  assert.match(itemSummary, /{{ item.categoryName }}<\/text>\s*(?:<\/view>\s*){3}<text v-if="item.productName" class="item-prod"/);
  assert.doesNotMatch(itemSummary, /arrow-left/);
  assert.match(read('miniprogram/src/components/LedgerReceiptItems.vue'), /<wd-swipe-action\b[\s\S]*?<receipt-item-summary :item="item"/);
});

test('商品管理支持新增、改名、手动换图标，不提供删除或商品档案功能', () => {
  assert.match(categoryPage, /点击卡片改名，历史记录同步更新/);
  assert.match(categoryPage, /新增品类/);
  assert.match(categoryPage, /matchCategoryIcon/);
  assert.match(categoryPage, /createProductCategory/);
  assert.match(categoryPage, /updateProductCategory/);
  assert.match(categoryPage, /CategoryIconPickerSheet/);
  assert.match(categoryPage, /@tap="openIconPicker"/);
  assert.match(categoryPage, /只维护品类名称和图标，不做商品档案/);
  assert.doesNotMatch(categoryPage, /deleteProductCategory|action:\s*'delete'|删除品类/);
  assert.doesNotMatch(categoryPage, /库存数量|商品价格|上传图片/);
});

test('录入草稿保存品类，提交携带品类，保存并继续后清空品类', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  const options = { storage, userId: 'user-a', defaults: { granularity: 'day', channel: 'wechat', period: '2026-12-29' } };
  const session = createEntrySession(options);
  const form = { ...session.restore().form, amount: 68, people: 1, categoryId: 'cat_wine' };
  assert.equal(session.saveDraft(form), true);
  const restored = createEntrySession(options).restore();
  assert.equal(restored.restored, true);
  assert.equal(restored.form.categoryId, 'cat_wine');
  const payload = receiptPayload(restored.form);
  assert.equal(payload.categoryId, 'cat_wine');
  const next = session.saved(payload);
  assert.equal(next.categoryId, null);
  assert.equal(session.restore().form.categoryId, null);
  const clear = session.clear();
  assert.equal(clear.categoryId, null);
});

test('分析口径弹窗字号收敛，弹窗自身滚动并阻止穿透到底层页面', () => {
  assert.match(settingsSheet, /<view class="analysis-settings-popup" @touchmove\.stop="handleSheetTouchMove">/);
  assert.match(settingsSheet, /#ifndef H5[\s\S]*?event\?\.preventDefault\?\.\(\)/);
  assert.match(settingsSheet, /overscroll-behavior:\s*contain/);
  assert.match(settingsSheet, /<scroll-view scroll-y class="analysis-settings-scroll">/);
  assert.match(settingsSheet, /\.settings-title\s*\{[^}]*font-size:\s*17px/);
  assert.match(settingsSheet, /\.settings-label\s*\{[^}]*font-size:\s*14px/);
  assert.match(settingsSheet, /\.settings-tip\s*\{[^}]*font-size:\s*12\.5px/);
  assert.match(settingsSheet, /\.settings-input\s*\{[^}]*font-size:\s*15px/);
  assert.doesNotMatch(settingsSheet, /font-size:\s*21px|font-size:\s*17px;\s*font-weight:\s*700;\s*\}/);
  assert.match(settingsSheet, /\.analysis-settings-scroll\s*\{[^}]*height:\s*74vh/);
});

test('点击台账明细时强制刷新按天列表，避免明细与外部汇总不一致', () => {
  assert.match(ledgerPage, /function openDetail\(row\) \{[\s\S]*?return load\(\{ force: true, fromDetail: true \}\);/);
  assert.match(ledgerPage, /<wd-popup :model-value="!!detailRow"[^>]*position="bottom"/);
  assert.match(ledgerPage, /<ledger-receipt-items v-if="detailRow" :row="detailRow"/);
});

test('商品管理拖拽排序：进入不请求、手动保存、未保存退出弹确认框', async () => {
  assert.match(categoryPage, /@tap="enterSortMode"/);
  assert.match(categoryPage, /@tap="exitSortMode"/);
  assert.match(categoryPage, /@tap="saveOrder"/);
  assert.match(categoryPage, /class="sort-handle"/);
  assert.match(categoryPage, /@touchstart\.stop="startDrag\(index, \$event\)"/);
  assert.match(categoryPage, /@touchmove\.stop\.prevent="moveDrag\(\$event\)"/);
  assert.match(categoryPage, /@touchend\.stop="endDrag"/);
  assert.equal(categoryPage.match(/class="sort-save-block"/g)?.length, 1, '底部只有一个保存按钮');
  assert.doesNotMatch(categoryPage, /sort-done-block/);
  assert.doesNotMatch(categoryPage, />完成</);
  assert.match(categoryPage, /title: '排序尚未保存'/);
  assert.match(categoryPage, /confirmText: '保存'/);
  assert.match(categoryPage, /cancelText: '不保存'/);
  assert.match(categoryPage, /onBackPress\(/);

  const script = categoryPage.match(/<script setup>([\s\S]*?)<\/script>/)[1]
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '');
  const initial = [
    { id: 'c1', name: '烟', iconKey: 'cigarettes' },
    { id: 'c2', name: '白酒', iconKey: 'liquor' },
    { id: 'c3', name: '啤酒', iconKey: 'beer' },
    { id: 'c4', name: '日用品', iconKey: 'toiletries' }
  ];
  const productCategories = ref(initial.map((item) => ({ ...item })));
  const categoriesError = ref('');
  const categoriesLoading = ref(false);
  const savedOrders = [];
  const modalCalls = [];
  const modalAnswers = [];
  const toasts = [];
  let loadCalls = 0;
  let navigateBackCalls = 0;
  let failNext = false;
  let backHandler = null;
  const dependencies = {
    computed, ref,
    onShow: () => {}, onBackPress: (fn) => { backHandler = fn; },
    CategoryIcon: {}, CategoryIconPickerSheet: {},
    CATEGORY_ICON_LABELS: {}, matchCategoryIcon: () => 'other', normalizeCategoryName: (v) => String(v).trim(),
    categoriesError, categoriesLoading, productCategories,
    loadProductCategories: async () => { loadCalls += 1; return { data: { categories: productCategories.value } }; },
    createProductCategory: async () => ({}), updateProductCategory: async () => ({}),
    reorderProductCategories: async (ids) => {
      savedOrders.push(ids);
      if (failNext) return { error: '保存失败请重试', status: 500 };
      const byId = new Map(productCategories.value.map((item) => [item.id, item]));
      productCategories.value = ids.map((id) => byId.get(id));
      return { data: { categories: productCategories.value } };
    }
  };
  const originalUni = globalThis.uni;
  globalThis.uni = {
    upx2px: (rpx) => rpx / 2, vibrateShort: () => {},
    showToast: (opts) => toasts.push(opts),
    navigateBack: (opts) => { navigateBackCalls += 1; opts?.complete?.(); },
    showModal: (opts) => {
      modalCalls.push(opts);
      const confirm = modalAnswers.length ? modalAnswers.shift() : false;
      setTimeout(() => opts.success?.({ confirm, cancel: !confirm }), 0);
    }
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
  const idsOf = (list) => list.map(({ id }) => id);
  const dragTopDownTwo = (api) => {
    api.startDrag(0, { touches: [{ clientY: 100 }] });
    api.moveDrag({ touches: [{ clientY: 234 }] });
    api.endDrag();
  };

  try {
    const api = new Function(...Object.keys(dependencies), `${script}
      return { sortingMode, sortList, orderDirty, orderError, draggingId, dragTargetIndex, startDrag, moveDrag, endDrag, sortRowStyle, sortDisplayNumber, saveOrder, enterSortMode, exitSortMode, openEdit };`)
      (...Object.values(dependencies));

    api.openEdit(initial[0]);
    api.enterSortMode();
    assert.equal(api.sortingMode.value, true);
    assert.equal(loadCalls, 0, '点击排序按钮不能重新请求接口');
    assert.deepEqual(idsOf(api.sortList.value), ['c1', 'c2', 'c3', 'c4']);

    dragTopDownTwo(api);
    assert.deepEqual(idsOf(api.sortList.value), ['c2', 'c3', 'c1', 'c4']);
    assert.equal(savedOrders.length, 0, '松手后不应自动保存请求接口');
    assert.equal(api.orderDirty.value, true);
    assert.deepEqual(idsOf(productCategories.value), ['c1', 'c2', 'c3', 'c4'], '未保存前原列表顺序不变');

    assert.equal(await api.saveOrder(), true);
    assert.equal(savedOrders.length, 1);
    assert.deepEqual(savedOrders[0], ['c2', 'c3', 'c1', 'c4']);
    assert.equal(api.orderDirty.value, false);
    assert.deepEqual(idsOf(productCategories.value), ['c2', 'c3', 'c1', 'c4']);

    api.exitSortMode();
    assert.equal(api.sortingMode.value, false);
    assert.equal(modalCalls.length, 0);

    api.enterSortMode();
    assert.equal(loadCalls, 0);
    api.startDrag(0, { touches: [{ clientY: 100 }] });
    api.moveDrag({ touches: [{ clientY: 172 }] });
    api.endDrag();
    assert.equal(api.orderDirty.value, true);
    modalAnswers.push(false);
    api.exitSortMode();
    await tick();
    assert.equal(modalCalls.length, 1);
    assert.match(modalCalls[0].content, /没有保存/);
    assert.equal(modalCalls[0].confirmText, '保存');
    assert.equal(modalCalls[0].cancelText, '不保存');
    assert.equal(savedOrders.length, 1, '选「不保存」不调用保存接口');
    assert.equal(api.sortingMode.value, false);
    assert.deepEqual(idsOf(productCategories.value), ['c2', 'c3', 'c1', 'c4']);

    api.enterSortMode();
    dragTopDownTwo(api);
    modalAnswers.push(true);
    api.exitSortMode();
    await tick();
    assert.equal(savedOrders.length, 2);
    assert.equal(api.sortingMode.value, false);
    assert.deepEqual(idsOf(productCategories.value), ['c3', 'c1', 'c2', 'c4']);

    api.enterSortMode();
    dragTopDownTwo(api);
    modalAnswers.push(false);
    assert.equal(backHandler({ from: 'backbutton' }), true);
    await tick();
    assert.equal(navigateBackCalls, 1);
    assert.equal(savedOrders.length, 2);
    assert.deepEqual(idsOf(productCategories.value), ['c3', 'c1', 'c2', 'c4']);

    failNext = true;
    api.enterSortMode();
    dragTopDownTwo(api);
    assert.equal(api.orderDirty.value, true);
    modalAnswers.push(true);
    assert.equal(backHandler({ from: 'backbutton' }), true);
    await tick();
    assert.equal(navigateBackCalls, 1, '保存失败不退出页面');
    assert.match(api.orderError.value, /保存失败/);

    failNext = false;
    assert.equal(await api.saveOrder(), true);
    assert.equal(backHandler({ from: 'backbutton' }), false);
  } finally {
    globalThis.uni = originalUni;
  }
});
