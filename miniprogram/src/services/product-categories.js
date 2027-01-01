import { ref } from 'vue';
import { QUICK_CATEGORY_LIMIT } from '../../../shared/product-categories.js';
import { productCategoriesApi, requireUser, sessionUser } from './merchant.js';

export const productCategories = ref([]);
export const recentCategories = ref([]);
export const categoriesLoading = ref(false);
export const categoriesError = ref('');

let ownerId = '';
let sequence = 0;
let loaded = false;
let pendingLoad = null;
let orderSaveChain = Promise.resolve();

function applyPayload(data) {
  if (Array.isArray(data?.categories)) productCategories.value = data.categories;
  if (Array.isArray(data?.recent)) recentCategories.value = data.recent.slice(0, QUICK_CATEGORY_LIMIT);
}

function resetIfOwnerChanged() {
  const next = sessionUser.value?.id || '';
  if (next === ownerId) return next;
  ownerId = next;
  sequence += 1;
  loaded = false;
  pendingLoad = null;
  productCategories.value = [];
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
  const result = await productCategoriesApi.write({ action: 'reorder', ids });
  if (sessionUser.value?.id !== owner) return result;
  if (result.error) return result;
  applyPayload(result.data);
  loaded = true;
  return result;
}

export function rememberRecentCategory(categoryId) {
  if (!categoryId) return;
  const category = productCategories.value.find((item) => item.id === categoryId);
  if (!category) return;
  recentCategories.value = [
    category,
    ...recentCategories.value.filter((item) => item.id !== categoryId)
  ].slice(0, QUICK_CATEGORY_LIMIT);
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
  orderSaveChain = Promise.resolve();
  recentCategories.value = [];
  categoriesError.value = '';
  categoriesLoading.value = false;
}
