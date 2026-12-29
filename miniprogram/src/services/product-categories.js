import { ref } from 'vue';
import { productCategoriesApi, requireUser, sessionUser } from './merchant.js';

export const productCategories = ref([]);
export const recentCategories = ref([]);
export const categoriesLoading = ref(false);
export const categoriesError = ref('');

let ownerId = '';
let sequence = 0;
let loaded = false;
let pendingLoad = null;
let lastConfirmedCategories = [];
let orderSaveChain = Promise.resolve();

function applyPayload(data) {
  if (Array.isArray(data?.categories)) {
    productCategories.value = data.categories;
    lastConfirmedCategories = data.categories;
  }
  if (Array.isArray(data?.recent)) recentCategories.value = data.recent.slice(0, 3);
}

function resetIfOwnerChanged() {
  const next = sessionUser.value?.id || '';
  if (next === ownerId) return next;
  ownerId = next;
  sequence += 1;
  loaded = false;
  pendingLoad = null;
  productCategories.value = [];
  lastConfirmedCategories = [];
  recentCategories.value = [];
  categoriesError.value = '';
  categoriesLoading.value = false;
  return next;
}

export async function loadProductCategories({ force = false } = {}) {
  if (!sessionUser.value?.id) await requireUser().catch(() => null);
  const owner = resetIfOwnerChanged();
  if (!owner) return { data: { categories: [], recent: [] } };
  if (loaded && !force) return { data: { categories: productCategories.value, recent: recentCategories.value } };
  if (pendingLoad) return pendingLoad;
  const current = ++sequence;
  categoriesLoading.value = true;
  categoriesError.value = '';
  const task = (async () => {
    try {
      const result = await productCategoriesApi.read();
      if (current !== sequence || sessionUser.value?.id !== owner) return result;
      if (result.error) {
        categoriesError.value = result.error;
        return result;
      }
      applyPayload(result.data);
      loaded = true;
      return result;
    } catch (failure) {
      if (current === sequence) categoriesError.value = '加载商品品类失败，请重试';
      return { error: categoriesError.value, status: 0 };
    } finally {
      if (current === sequence) {
        categoriesLoading.value = false;
        pendingLoad = null;
      }
    }
  })();
  pendingLoad = task;
  return task;
}

export async function createProductCategory({ name, iconKey }) {
  if (!sessionUser.value?.id) await requireUser().catch(() => null);
  const owner = resetIfOwnerChanged();
  if (!owner) return { error: '请先登录', status: 401 };
  const result = await productCategoriesApi.write({ action: 'create', name, iconKey });
  if (result.error) return result;
  if (sessionUser.value?.id === owner) {
    applyPayload(result.data);
    loaded = true;
  }
  return result;
}

export async function updateProductCategory({ id, name, iconKey }) {
  if (!sessionUser.value?.id) await requireUser().catch(() => null);
  const owner = resetIfOwnerChanged();
  if (!owner) return { error: '请先登录', status: 401 };
  const result = await productCategoriesApi.write({ action: 'update', id, name, iconKey });
  if (result.error) return result;
  if (sessionUser.value?.id === owner) {
    applyPayload(result.data);
    loaded = true;
  }
  return result;
}

export function reorderProductCategories(ids) {
  const snapshotIds = [...ids];
  const task = orderSaveChain.then(() => performReorder(snapshotIds));
  orderSaveChain = task.catch(() => {});
  return task;
}

async function performReorder(ids) {
  if (!sessionUser.value?.id) await requireUser().catch(() => null);
  const owner = resetIfOwnerChanged();
  if (!owner) return { error: '请先登录', status: 401 };
  const byId = new Map(productCategories.value.map((item) => [item.id, item]));
  const optimistic = ids.map((id) => byId.get(id)).filter(Boolean);
  if (optimistic.length === productCategories.value.length) productCategories.value = optimistic;
  const result = await productCategoriesApi.write({ action: 'reorder', ids });
  if (sessionUser.value?.id !== owner) return result;
  if (result.error) {
    productCategories.value = lastConfirmedCategories;
    if (result.status === 409) await loadProductCategories({ force: true });
    return result;
  }
  // 若后续又有新的拖拽乐观更新，不覆盖内存中更新的本地顺序，只记录已确认基线。
  lastConfirmedCategories = result.data?.categories || productCategories.value;
  if (Array.isArray(result.data?.recent)) recentCategories.value = result.data.recent.slice(0, 3);
  loaded = true;
  return { data: { categories: lastConfirmedCategories, recent: recentCategories.value } };
}

export function rememberRecentCategory(categoryId) {
  if (!categoryId) return;
  const category = productCategories.value.find((item) => item.id === categoryId);
  if (!category) return;
  recentCategories.value = [
    category,
    ...recentCategories.value.filter((item) => item.id !== categoryId)
  ].slice(0, 3);
}

export function findProductCategory(categoryId) {
  if (!categoryId) return null;
  return productCategories.value.find((item) => item.id === categoryId) || null;
}

export function resetProductCategories() {
  ownerId = '';
  sequence += 1;
  loaded = false;
  pendingLoad = null;
  productCategories.value = [];
  lastConfirmedCategories = [];
  orderSaveChain = Promise.resolve();
  recentCategories.value = [];
  categoriesError.value = '';
  categoriesLoading.value = false;
}
