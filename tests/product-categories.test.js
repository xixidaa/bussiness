import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  ensureDatabase,
  handleCreate,
  handleList,
  handleReceiptItemsRead,
  handleReceiptItemsWrite,
  handleUpdate,
  handleUsersCreate,
  handleUsersLogin,
  withErrorHandling
} from '../functions/_shared/receipts.js';
import {
  handleProductCategoriesRead,
  handleProductCategoriesWrite
} from '../functions/_shared/categories.js';
import { CATEGORY_ICONS, matchCategoryIcon, resolveQuickCategories } from '../shared/product-categories.js';

class D1TestDatabase {
  constructor() { this.sqlite = new DatabaseSync(':memory:'); }
  prepare(sql) {
    const database = this;
    return {
      sql, params: [],
      bind(...params) { this.params = params; return this; },
      async run() { return database.run(this); }
    };
  }
  run(statement) {
    const query = this.sqlite.prepare(statement.sql);
    if (/^\s*(SELECT|PRAGMA)/i.test(statement.sql)) return { results: query.all(...statement.params) };
    return { results: [], meta: query.run(...statement.params) };
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map((statement) => this.run(statement));
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}

const adminPassword = 'Product-Category-Test-Password';
const request = (payload, token, route = '/api/product-categories', method) => new Request(`https://test.local${route}`, {
  method: method || (payload === undefined ? 'GET' : 'POST'),
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: payload === undefined ? undefined : JSON.stringify(payload)
});
const invoke = async (handler, db, payload, token = db.adminToken, route, method) => (await withErrorHandling(() =>
  handler(db, request(payload, token, route, method)))).json();
const login = (db, account, password) => invoke(handleUsersLogin, db, { account, password }, null, '/api/users/login');

async function setup(t) {
  const db = new D1TestDatabase();
  t.after(() => db.close());
  await ensureDatabase(db, adminPassword);
  const result = await login(db, 'admin', adminPassword);
  assert.equal(result.code, 0);
  db.adminToken = result.data.token;
  return db;
}

test('品类图标库内置 20~30 个本地图标，自定义名称按规则自动匹配', () => {
  assert.ok(CATEGORY_ICONS.length >= 20 && CATEGORY_ICONS.length <= 30);
  assert.equal(new Set(CATEGORY_ICONS.map(({ key }) => key)).size, CATEGORY_ICONS.length);
  for (const [name, iconKey] of [
    ['烟', 'cigarettes'], ['酒', 'wine'], ['日用品', 'toiletries'], ['饮料', 'drinks'],
    ['零食', 'snacks'], ['粮油', 'cookingOil'], ['水果', 'fruit'], ['乳制品', 'dairy'],
    ['方便食品', 'instantFood'], ['冷饮', 'iceCream'], ['其他', 'other'],
    ['白酒', 'wine'], ['啤酒', 'wine'], ['红酒', 'wine'], ['矿泉水', 'drinks'], ['可乐', 'drinks'],
    ['没有匹配的品类', 'other']
  ]) {
    assert.equal(matchCategoryIcon(name), iconKey, name);
  }
});

test('首次读取自动初始化七个默认品类，未登录不能读写', async (t) => {
  const db = await setup(t);
  assert.equal((await invoke(handleProductCategoriesRead, db, undefined, null)).code, 401);
  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'create', name: '饮料' }, null)).code, 401);
  const initial = await invoke(handleProductCategoriesRead, db);
  assert.equal(initial.code, 0);
  assert.deepEqual(initial.data.categories.map(({ name, iconKey }) => [name, iconKey]), [
    ['烟', 'cigarettes'], ['白酒', 'liquor'], ['啤酒', 'beer'], ['日用品', 'toiletries'],
    ['饮料', 'drinks'], ['零食', 'snacks'], ['其他', 'other']
  ]);
  assert.deepEqual(initial.data.recent, []);
  const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('product_categories', 'user_category_recent')").all()
    .map(({ name }) => name);
  assert.deepEqual(tables.sort(), ['product_categories', 'user_category_recent']);
  const columns = db.sqlite.prepare("PRAGMA table_info('receipts')").all().map(({ name }) => name);
  assert.ok(columns.includes('categoryId'));
  const itemColumns = db.sqlite.prepare("PRAGMA table_info('receipt_items')").all().map(({ name }) => name);
  assert.ok(itemColumns.includes('categoryId'));
});

test('新增和编辑品类校验名称、自动匹配图标并支持手动换图标', async (t) => {
  const db = await setup(t);
  const initial = (await invoke(handleProductCategoriesRead, db)).data.categories;
  const created = await invoke(handleProductCategoriesWrite, db, { action: 'create', name: ' 红酒 ' });
  assert.equal(created.code, 0);
  assert.equal(created.data.category.name, '红酒');
  assert.equal(created.data.category.iconKey, 'wine');
  assert.equal(created.data.categories.length, 8);

  const manual = await invoke(handleProductCategoriesWrite, db, {
    action: 'update', id: created.data.category.id, name: '红酒', iconKey: 'redWine'
  });
  assert.equal(manual.code, 0);
  assert.equal(manual.data.category.iconKey, 'redWine');
  assert.equal(manual.data.category.id, created.data.category.id);

  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'create', name: '白酒' })).code, 409, '默认已有白酒，重复新增返回 409');
  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'create', name: '   ' })).code, 400);
  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'create', name: '一'.repeat(17) })).code, 400);
  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'create', name: '可乐', iconKey: 'remote-url' })).code, 400);
  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'update', id: 'missing', name: '可乐' })).code, 404);
  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'update', id: initial[0].id, name: '白酒' })).code, 409);
  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'delete', id: initial[0].id })).code, 400);
});

test('旧版默认品类账号自动补齐白酒和啤酒，后续改名不会被重建', async (t) => {
  const db = await setup(t);
  await invoke(handleProductCategoriesRead, db);
  db.sqlite.exec("DELETE FROM product_categories WHERE name IN ('白酒', '啤酒')");
  db.sqlite.exec(`INSERT INTO product_categories (id, userId, name, iconKey, sortOrder, createdAt, updatedAt)
    VALUES ('legacy-wine', 'admin', '酒', 'wine', 20, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`);

  const upgraded = await invoke(handleProductCategoriesRead, db);
  assert.equal(upgraded.code, 0);
  const names = upgraded.data.categories.map(({ name }) => name);
  for (const expected of ['烟', '酒', '白酒', '啤酒', '日用品']) assert.ok(names.includes(expected), expected);
  assert.equal(names.length, 8);

  const liquor = upgraded.data.categories.find(({ name }) => name === '白酒');
  const beer = upgraded.data.categories.find(({ name }) => name === '啤酒');
  await invoke(handleProductCategoriesWrite, db, { action: 'update', id: liquor.id, name: '茅台', iconKey: 'liquor' });
  await invoke(handleProductCategoriesWrite, db, { action: 'update', id: beer.id, name: '精酿', iconKey: 'beer' });
  const afterRename = await invoke(handleProductCategoriesRead, db);
  const renamedNames = afterRename.data.categories.map(({ name }) => name);
  assert.ok(renamedNames.includes('茅台') && renamedNames.includes('精酿'));
  assert.equal(renamedNames.includes('白酒'), false, '白酒改名后不应被默认种子重新创建');
  assert.equal(renamedNames.includes('啤酒'), false, '啤酒改名后不应被默认种子重新创建');
  assert.equal(renamedNames.length, 8);
});

test('快捷栏默认展示烟、白酒、啤酒，并按最近使用逐步替换', () => {
  const categories = [
    { id: 'c1', name: '烟' }, { id: 'c2', name: '白酒' }, { id: 'c3', name: '啤酒' },
    { id: 'c4', name: '日用品' }, { id: 'c5', name: '饮料' }, { id: 'c6', name: '零食' }, { id: 'c7', name: '其他' }
  ];
  const names = (recent) => resolveQuickCategories(categories, recent).map(({ name }) => name);
  assert.deepEqual(names([]), ['烟', '白酒', '啤酒']);
  assert.deepEqual(names([categories[2]]), ['啤酒', '烟', '白酒']);
  assert.deepEqual(names([categories[4], categories[2]]), ['饮料', '啤酒', '烟']);
  assert.deepEqual(names([categories[4], categories[3], categories[0]]), ['饮料', '日用品', '烟']);
  assert.deepEqual(names([{ id: 'deleted-id', name: '已删' }, categories[4]]), ['饮料', '烟', '白酒'], '已不存在的品类自动跳过并补齐');
});

test('录入和记一笔都能保存、清空品类，改名后历史明细同步显示新名称', async (t) => {
  const db = await setup(t);
  const categories = (await invoke(handleProductCategoriesRead, db)).data.categories;
  const wine = categories.find(({ name }) => name === '白酒');
  const drink = categories.find(({ name }) => name === '饮料');

  const receipt = await invoke(handleCreate, db, {
    granularity: 'day', channel: 'wechat', period: '2026-12-20', amount: '120', people: 1, categoryId: wine.id
  }, undefined, '/api/receipts');
  assert.equal(receipt.code, 0);
  assert.equal(receipt.data.categoryId, wine.id);
  const updated = await (await withErrorHandling(() => handleUpdate(db, request({
    granularity: 'day', channel: 'wechat', period: '2026-12-20', amount: '120', people: 1,
    categoryId: null, expectedUpdatedAt: receipt.data.updatedAt
  }, db.adminToken, `/api/receipts/${receipt.data.id}`, 'PUT'), receipt.data.id))).json();
  assert.equal(updated.code, 0);
  assert.equal(updated.data.categoryId, null);
  const listed = await invoke(handleList, db, undefined, undefined, '/api/receipts?granularity=day&period=2026-12-20');
  assert.equal(listed.data[0].categoryId, null);

  const itemPayload = {
    action: 'add', requestId: 'item-add-category-0001', channel: 'alipay', period: '2026-12-21',
    amount: '35.5', productName: '白酒', profit: '8', categoryId: wine.id
  };
  const added = await invoke(handleReceiptItemsWrite, db, itemPayload, undefined, '/api/receipt-items');
  assert.equal(added.code, 0);
  assert.equal(added.data.categoryId, wine.id);
  const page = await invoke(handleReceiptItemsRead, db, undefined, undefined,
    `/api/receipt-items?receiptId=${added.data.receiptId}&limit=20`);
  assert.equal(page.code, 0);
  assert.equal(page.data.items[0].categoryName, '白酒');
  assert.equal(page.data.items[0].categoryIconKey, 'liquor');

  const renamed = await invoke(handleProductCategoriesWrite, db, {
    action: 'update', id: wine.id, name: '酒水', iconKey: 'wine'
  });
  assert.equal(renamed.code, 0);
  const afterRename = await invoke(handleReceiptItemsRead, db, undefined, undefined,
    `/api/receipt-items?receiptId=${added.data.receiptId}&limit=20`);
  assert.equal(afterRename.data.items[0].categoryName, '酒水');
  assert.equal(afterRename.data.items[0].categoryIconKey, 'wine');

  const cleared = await invoke(handleReceiptItemsWrite, db, {
    action: 'update', id: added.data.id, requestId: 'item-edit-category-0001',
    channel: 'alipay', amount: '35.5', productName: '白酒', profit: '8', categoryId: null,
    expectedUpdatedAt: '2026-12-21T00:00:00.000Z'
  }, undefined, '/api/receipt-items');
  // expectedUpdatedAt 来自刚创建的日汇总；读取当前值后再更新，避免依赖固定时间。
  if (cleared.code === 409) {
    const listedDay = await invoke(handleList, db, undefined, undefined, '/api/receipts?granularity=day&period=2026-12-21');
    const retry = await invoke(handleReceiptItemsWrite, db, {
      action: 'update', id: added.data.id, requestId: 'item-edit-category-0002',
      channel: 'alipay', amount: '35.5', productName: '白酒', profit: '8', categoryId: null,
      expectedUpdatedAt: listedDay.data[0].updatedAt
    }, undefined, '/api/receipt-items');
    assert.equal(retry.code, 0);
  } else {
    assert.equal(cleared.code, 0);
  }
  const finalPage = await invoke(handleReceiptItemsRead, db, undefined, undefined,
    `/api/receipt-items?receiptId=${added.data.receiptId}&limit=20`);
  assert.equal(finalPage.data.items[0].categoryId, null);
  assert.equal(finalPage.data.items[0].categoryName, null);
  assert.ok(drink);
});

test('最近使用只保留最近 3 个，按保存顺序倒序并去重，改名后同步', async (t) => {
  const db = await setup(t);
  const categories = (await invoke(handleProductCategoriesRead, db)).data.categories;
  const cigarette = categories.find(({ name }) => name === '烟');
  const wine = categories.find(({ name }) => name === '白酒');
  const daily = categories.find(({ name }) => name === '日用品');
  const drinks = categories.find(({ name }) => name === '饮料');
  const save = (categoryId, period) => invoke(handleCreate, db, {
    granularity: 'day', channel: 'wechat', period, amount: '10', people: 1, categoryId
  }, undefined, '/api/receipts');
  assert.equal((await save(cigarette.id, '2026-12-01')).code, 0);
  assert.equal((await save(wine.id, '2026-12-02')).code, 0);
  assert.equal((await save(daily.id, '2026-12-03')).code, 0);
  assert.equal((await save(drinks.id, '2026-12-04')).code, 0);
  let state = await invoke(handleProductCategoriesRead, db);
  assert.deepEqual(state.data.recent.map(({ id }) => id), [drinks.id, daily.id, wine.id]);
  assert.equal((await save(daily.id, '2026-12-05')).code, 0);
  state = await invoke(handleProductCategoriesRead, db);
  assert.deepEqual(state.data.recent.map(({ id }) => id), [daily.id, drinks.id, wine.id]);
  await invoke(handleProductCategoriesWrite, db, { action: 'update', id: daily.id, name: '日用百货' });
  state = await invoke(handleProductCategoriesRead, db);
  assert.equal(state.data.recent[0].name, '日用百货');
  const names = state.data.categories.map(({ name }) => name);
  assert.ok(names.includes('烟') && !names.includes('日用品'));
});

test('账号间品类、最近使用隔离，写入不能引用其他账号品类', async (t) => {
  const db = await setup(t);
  const adminCategories = (await invoke(handleProductCategoriesRead, db)).data.categories;
  const created = await invoke(handleUsersCreate, db, { id: 'staff-1', name: '店员一', password: 'staff-pass-1' }, null, '/api/users');
  assert.equal(created.code, 0);
  const staffLogin = await login(db, 'staff-1', 'staff-pass-1');
  assert.equal(staffLogin.code, 0);
  const staffToken = staffLogin.data.token;
  const staffState = await invoke(handleProductCategoriesRead, db, undefined, staffToken);
  assert.equal(staffState.data.categories.length, 7);
  assert.notEqual(staffState.data.categories[0].id, adminCategories[0].id);
  const foreign = await invoke(handleCreate, db, {
    granularity: 'day', channel: 'cash', period: '2026-12-10', amount: '9', people: 1,
    categoryId: adminCategories[0].id
  }, staffToken, '/api/receipts');
  assert.equal(foreign.code, 400);
  const foreignItem = await invoke(handleReceiptItemsWrite, db, {
    action: 'add', requestId: 'staff-item-foreign-0001', channel: 'cash', period: '2026-12-10',
    amount: '9', productName: '商品', categoryId: adminCategories[0].id
  }, staffToken, '/api/receipt-items');
  assert.equal(foreignItem.code, 400);
});

test('拖拽排序批量保存 sortOrder，同步所有列表读取顺序且不影响最近使用', async (t) => {
  const db = await setup(t);
  const initial = (await invoke(handleProductCategoriesRead, db)).data.categories;
  const smoke = initial.find(({ name }) => name === '烟');
  assert.equal((await invoke(handleCreate, db, {
    granularity: 'day', channel: 'wechat', period: '2026-12-28', amount: '10', people: 1, categoryId: smoke.id
  }, undefined, '/api/receipts')).code, 0);

  const reversedIds = initial.map(({ id }) => id).reverse();
  const reordered = await invoke(handleProductCategoriesWrite, db, { action: 'reorder', ids: reversedIds });
  assert.equal(reordered.code, 0);
  assert.deepEqual(reordered.data.categories.map(({ id }) => id), reversedIds);
  assert.deepEqual(reordered.data.categories.map(({ sortOrder }) => sortOrder), [10, 20, 30, 40, 50, 60, 70]);

  const reread = await invoke(handleProductCategoriesRead, db);
  assert.deepEqual(reread.data.categories.map(({ id }) => id), reversedIds, '重新读取仍按新顺序返回');
  assert.deepEqual(reread.data.recent.map(({ id }) => id), [smoke.id], '排序不改变最近使用顺序');

  const listedReceipts = await invoke(handleList, db, undefined, undefined, '/api/receipts?granularity=day&period=2026-12-28');
  assert.equal(listedReceipts.data[0].categoryId, smoke.id, '历史记录关联的 categoryId 不变');

  const badRequests = [
    { body: { action: 'reorder', ids: [] }, status: 400 },
    { body: { action: 'reorder', ids: [initial[0].id, initial[0].id] }, status: 400 },
    { body: { action: 'reorder', ids: [...initial.slice(0, -1).map(({ id }) => id), 'other-user-category'] }, status: 409 },
    { body: { action: 'reorder', ids: initial.slice(0, -1).map(({ id }) => id) }, status: 409 }
  ];
  for (const { body, status } of badRequests) {
    assert.equal((await invoke(handleProductCategoriesWrite, db, body)).code, status);
  }
  assert.deepEqual((await invoke(handleProductCategoriesRead, db)).data.categories.map(({ id }) => id), reversedIds,
    '非法或过期排序请求整体拒绝，原顺序不被部分覆盖');
  assert.equal((await invoke(handleProductCategoriesWrite, db, { action: 'reorder', ids: reversedIds }, null)).code, 401);
});
