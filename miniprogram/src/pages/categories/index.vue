<script setup>
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import CategoryIcon from '../../components/CategoryIcon.vue';
import CategoryIconPickerSheet from '../../components/CategoryIconPickerSheet.vue';
import {
  CATEGORY_ICON_LABELS,
  matchCategoryIcon,
  normalizeCategoryName
} from '../../../../shared/product-categories.js';
import {
  categoriesError,
  categoriesLoading,
  createProductCategory,
  loadProductCategories,
  productCategories,
  reorderProductCategories,
  updateProductCategory
} from '../../services/product-categories.js';

const editingMode = ref('');
const editingId = ref('');
const draftName = ref('');
const draftIconKey = ref('other');
const draftIconManual = ref(false);
const iconPickerVisible = ref(false);
const saving = ref(false);
const formError = ref('');
const sortingMode = ref(false);
const sortList = ref([]);
const sortSaving = ref(false);
const orderError = ref('');
const orderSaved = ref(false);
const draggingId = ref('');
const dragStartIndex = ref(-1);
const dragTargetIndex = ref(-1);
const dragDeltaY = ref(0);
let startTouchY = 0;

const editingLabel = computed(() => editingMode.value === 'add' ? '新增品类' : '编辑品类');
const draftIconLabel = computed(() => CATEGORY_ICON_LABELS[draftIconKey.value] || '通用图标');

onShow(() => {
  loadProductCategories({ force: true }).then(() => {
    if (sortingMode.value && !draggingId.value) sortList.value = productCategories.value.slice();
  });
});

const ROW_STEP_RPX = 124;
function rowStepPx() {
  if (typeof uni !== 'undefined' && typeof uni.upx2px === 'function') return uni.upx2px(ROW_STEP_RPX);
  const width = typeof window !== 'undefined' ? window.innerWidth : 375;
  return ROW_STEP_RPX / 750 * width;
}

function touchClientY(event) {
  const touch = event?.touches?.[0] || event?.changedTouches?.[0];
  return touch && typeof touch.clientY === 'number' ? touch.clientY : null;
}

function sortRowStyle(index) {
  const category = sortList.value[index];
  if (draggingId.value && category?.id === draggingId.value) {
    return {
      transform: `translate3d(0, ${dragDeltaY.value}px, 0)`,
      transition: 'none'
    };
  }
  if (draggingId.value) {
    let offset = 0;
    if (index > dragStartIndex.value && index <= dragTargetIndex.value) offset = -rowStepPx();
    else if (index < dragStartIndex.value && index >= dragTargetIndex.value) offset = rowStepPx();
    return { transform: `translate3d(0, ${offset}px, 0)` };
  }
  return {};
}

function sortDisplayNumber(category, index) {
  if (!draggingId.value) return index + 1;
  if (category?.id === draggingId.value) return dragTargetIndex.value + 1;
  if (index > dragStartIndex.value && index <= dragTargetIndex.value) return index;
  if (index < dragStartIndex.value && index >= dragTargetIndex.value) return index + 2;
  return index + 1;
}

function startDrag(index, event) {
  if (!sortingMode.value || saving.value) return;
  const clientY = touchClientY(event);
  if (clientY === null || !sortList.value[index]) return;
  orderError.value = '';
  startTouchY = clientY;
  draggingId.value = sortList.value[index].id;
  dragStartIndex.value = index;
  dragTargetIndex.value = index;
  dragDeltaY.value = 0;
  if (typeof uni !== 'undefined' && uni.vibrateShort) {
    uni.vibrateShort({ type: 'light', fail: () => {} });
  }
}

function moveDrag(event) {
  if (!draggingId.value) return;
  const clientY = touchClientY(event);
  if (clientY === null) return;
  const deltaY = clientY - startTouchY;
  dragDeltaY.value = deltaY;
  const lastIndex = sortList.value.length - 1;
  const nextTarget = Math.max(0, Math.min(lastIndex, dragStartIndex.value + Math.round(deltaY / rowStepPx())));
  if (nextTarget !== dragTargetIndex.value) dragTargetIndex.value = nextTarget;
}

function endDrag() {
  if (!draggingId.value) return;
  const from = dragStartIndex.value;
  const to = dragTargetIndex.value;
  draggingId.value = '';
  dragStartIndex.value = -1;
  dragTargetIndex.value = -1;
  dragDeltaY.value = 0;
  if (from < 0 || to < 0 || from === to || from >= sortList.value.length || to >= sortList.value.length) return;
  const next = sortList.value.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  sortList.value = next;
  persistOrder();
}

async function persistOrder() {
  const ids = sortList.value.map((item) => item.id);
  sortSaving.value = true;
  orderError.value = '';
  orderSaved.value = false;
  try {
    const result = await reorderProductCategories(ids);
    if (result?.error) {
      orderError.value = result.error || '排序保存失败，请重试';
      sortList.value = productCategories.value.slice();
      return;
    }
    orderSaved.value = true;
  } catch {
    orderError.value = '排序保存失败，请重试';
    sortList.value = productCategories.value.slice();
  } finally {
    sortSaving.value = false;
  }
}

async function toggleSortMode() {
  if (draggingId.value) return;
  if (!sortingMode.value) {
    if (saving.value || categoriesLoading.value) return;
    closeEditor();
    formError.value = '';
    await loadProductCategories({ force: true });
    sortList.value = productCategories.value.slice();
    orderError.value = '';
    orderSaved.value = false;
    sortingMode.value = true;
    return;
  }
  // 退出排序前若有未成功保存的改动则重试一次。
  const currentIds = sortList.value.map((item) => item.id).join('|');
  const savedIds = productCategories.value.map((item) => item.id).join('|');
  if (currentIds !== savedIds || orderError.value) await persistOrder();
  if (orderError.value) return;
  sortingMode.value = false;
}

function closeEditor() {
  editingMode.value = '';
  editingId.value = '';
  draftName.value = '';
  draftIconKey.value = 'other';
  draftIconManual.value = false;
  iconPickerVisible.value = false;
  formError.value = '';
}

function openAdd() {
  if (saving.value) return;
  editingMode.value = 'add';
  editingId.value = '';
  draftName.value = '';
  draftIconKey.value = 'other';
  draftIconManual.value = false;
  formError.value = '';
}

function openEdit(category) {
  if (saving.value) return;
  editingMode.value = 'edit';
  editingId.value = category.id;
  draftName.value = category.name;
  draftIconKey.value = category.iconKey || 'other';
  draftIconManual.value = false;
  formError.value = '';
}

function onNameInput(event) {
  const value = event?.detail?.value ?? event?.target?.value ?? '';
  draftName.value = value;
  if (!draftIconManual.value) {
    draftIconKey.value = matchCategoryIcon(value);
  }
  formError.value = '';
}

function openIconPicker() {
  if (saving.value) return;
  iconPickerVisible.value = true;
}

function chooseIcon(iconKey) {
  draftIconKey.value = iconKey;
  draftIconManual.value = true;
  iconPickerVisible.value = false;
}

async function save() {
  if (saving.value) return;
  const name = normalizeCategoryName(draftName.value);
  if (!name) {
    formError.value = '请输入品类名称';
    return;
  }
  if ([...name].length > 16) {
    formError.value = '品类名称最多 16 个字';
    return;
  }
  const duplicated = productCategories.value.some((item) =>
    item.id !== editingId.value && item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (duplicated) {
    formError.value = '品类名称已存在';
    return;
  }
  saving.value = true;
  formError.value = '';
  try {
    const result = editingMode.value === 'add'
      ? await createProductCategory({ name, iconKey: draftIconKey.value })
      : await updateProductCategory({ id: editingId.value, name, iconKey: draftIconKey.value });
    if (result?.error) {
      formError.value = result.error;
      return;
    }
    const wasAdd = editingMode.value === 'add';
    closeEditor();
    uni.showToast({ title: wasAdd ? '已新增品类' : '已保存品类', icon: 'none' });
  } catch {
    formError.value = '保存失败，请重试';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <view class="screen category-manager">
    <view class="manager-heading">
      <view class="manager-heading-top">
        <view class="manager-heading-row">
          <text class="manager-title">商品品类</text>
          <text class="manager-count">{{ (sortingMode ? sortList : productCategories).length }} 个</text>
        </view>
        <view class="sort-toggle-btn" :class="{ 'sort-toggle-btn--on': sortingMode }" role="button" @tap="toggleSortMode">
          <text class="sort-toggle-symbol">{{ sortingMode ? '✓' : '⇅' }}</text>
          <text>{{ sortingMode ? '完成' : '排序' }}</text>
        </view>
      </view>
      <text class="manager-sub">{{ sortingMode ? '按住手柄拖动调整顺序，松手自动保存' : '只维护品类名称和图标，不做商品档案' }}</text>
    </view>

    <view class="manager-tip" :class="{ 'manager-tip--sort': sortingMode }" role="status">
      <view class="manager-tip-icon">i</view>
      <text>{{ sortingMode ? '顺序将同步到录入页和「全部品类」列表' : '点击卡片改名，历史记录同步更新；点右上角排序可调整顺序' }}</text>
    </view>

    <view v-if="formError" class="manager-error" role="alert">{{ formError }}</view>
    <view v-if="sortingMode && orderError" class="manager-error" role="alert">
      <text>{{ orderError }}（可再次拖动或点「完成」重试）</text>
    </view>
    <view v-if="categoriesError && !productCategories.length" class="panel manager-state">
      <text class="error">{{ categoriesError }}</text>
      <text class="manager-retry" role="button" @tap="loadProductCategories({ force: true })">重新加载</text>
    </view>
    <view v-else-if="categoriesLoading && !productCategories.length" class="manager-state muted">
      <wd-loading size="16" /><text>正在加载品类…</text>
    </view>
    <template v-else-if="sortingMode">
      <view class="sort-list">
        <view v-for="(category, index) in sortList" :key="category.id" class="sort-row"
          :class="{ 'sort-row--dragging': draggingId === category.id }" :style="sortRowStyle(index)">
          <text class="sort-index">{{ sortDisplayNumber(category, index) }}</text>
          <CategoryIcon :icon-key="category.iconKey" size="64rpx" />
          <text class="sort-name">{{ category.name }}</text>
          <view class="sort-handle" role="button" aria-label="按住拖拽调整排序"
            @touchstart.stop="startDrag(index, $event)" @touchmove.stop.prevent="moveDrag($event)"
            @touchend.stop="endDrag" @touchcancel.stop="endDrag">
            <view class="handle-dots">
              <view v-for="dot in 6" :key="dot" class="handle-dot" />
            </view>
          </view>
        </view>
      </view>
      <view class="sort-status-row">
        <text v-if="sortSaving" class="sort-status">正在保存顺序…</text>
        <text v-else-if="orderSaved" class="sort-status sort-status--ok">✓ 顺序已自动保存</text>
        <text v-else class="sort-status">拖动右侧手柄调整顺序</text>
      </view>
      <view class="sort-done-block" role="button" @tap="toggleSortMode">完成</view>
    </template>
    <view v-else class="category-grid">
      <template v-for="category in productCategories" :key="category.id">
        <view v-if="editingMode === 'edit' && editingId === category.id" class="category-card category-card--editing">
          <view class="category-edit-top">
            <text class="category-edit-label">{{ editingLabel }}</text>
            <text class="category-edit-icon-label">图标 · {{ draftIconLabel }}</text>
          </view>
          <view class="category-edit-row">
            <view class="category-icon-button" role="button" aria-label="更换图标" @tap="openIconPicker">
              <CategoryIcon :icon-key="draftIconKey" size="64rpx" />
            </view>
            <input class="category-name-input" :value="draftName" maxlength="16" placeholder="输入品类名称"
              confirm-type="done" :disabled="saving" @input="onNameInput" @confirm="save" />
            <text class="category-edit-cancel" role="button" @tap="closeEditor">取消</text>
            <text class="category-edit-save" :class="{ disabled: saving }" role="button" @tap="save">{{ saving ? '保存中' : '保存' }}</text>
          </view>
        </view>
        <view v-else class="category-card" role="button" @tap="openEdit(category)">
          <CategoryIcon :icon-key="category.iconKey" size="68rpx" />
          <text class="category-card-name">{{ category.name }}</text>
          <wd-icon name="edit" size="30rpx" color="var(--app-text-muted)" />
        </view>
      </template>

      <view v-if="editingMode === 'add'" class="category-card category-card--editing">
        <view class="category-edit-top">
          <text class="category-edit-label">新增品类</text>
          <text class="category-edit-icon-label">图标 · {{ draftIconLabel }}</text>
        </view>
        <view class="category-edit-row">
          <view class="category-icon-button" role="button" aria-label="更换图标" @tap="openIconPicker">
            <CategoryIcon :icon-key="draftIconKey" size="64rpx" />
          </view>
          <input class="category-name-input" :value="draftName" maxlength="16" placeholder="输入品类名称" focus
            confirm-type="done" :disabled="saving" @input="onNameInput" @confirm="save" />
          <text class="category-edit-cancel" role="button" @tap="closeEditor">取消</text>
          <text class="category-edit-save" :class="{ disabled: saving }" role="button" @tap="save">{{ saving ? '保存中' : '保存' }}</text>
        </view>
      </view>
      <view v-else class="category-card category-card--add" role="button" @tap="openAdd">
        <view class="category-add-icon">＋</view>
        <text class="category-add-label">新增品类</text>
      </view>
    </view>

    <view class="manager-footnote">
      <text>仅维护品类名称，不含商品档案 / 价格 / 库存。输入名称会自动匹配图标，也可点击图标手动更换。</text>
    </view>
    <category-icon-picker-sheet v-model:visible="iconPickerVisible" :model-value="draftIconKey" @select="chooseIcon" />
  </view>
</template>

<style scoped lang="scss">
.category-manager { min-height: 100vh; box-sizing: border-box; padding-top: 24rpx; }
.manager-heading { margin-bottom: 18rpx; padding: 0 4rpx; }
.manager-heading-top { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.manager-heading-row { display: flex; align-items: center; gap: 14rpx; }
.manager-title { color: var(--app-text); font-size: 44rpx; font-weight: 800; line-height: 1.25; letter-spacing: -.3rpx; }
.manager-count { padding: 4rpx 14rpx; border-radius: 999rpx; background: var(--app-brand-bg); color: var(--app-brand-strong); font-size: 24rpx; font-weight: 700; line-height: 1.4; }
.manager-sub { display: block; margin-top: 8rpx; color: var(--app-text-muted); font-size: 25rpx; line-height: 1.45; }
.manager-tip {
  display: flex; align-items: center; gap: 12rpx; margin-bottom: 22rpx; padding: 18rpx 20rpx;
  border: 1rpx solid var(--app-warn-border); border-radius: 18rpx;
  background: var(--app-warn-bg); color: var(--app-warn-text); font-size: 26rpx; font-weight: 600; line-height: 1.4;
}
.manager-tip-icon {
  display: flex; align-items: center; justify-content: center; flex: none; width: 32rpx; height: 32rpx;
  border-radius: 50%; background: var(--app-warn-light); color: var(--app-warn-text-2); font-size: 20rpx; font-weight: 800; font-style: italic;
}
.manager-tip--sort { border-color: var(--app-brand-border); background: var(--app-brand-bg-2); color: var(--app-brand-strong); }
.manager-tip--sort .manager-tip-icon { background: var(--app-brand); color: #fff; }
.sort-toggle-btn {
  display: flex; align-items: center; justify-content: center; gap: 6rpx; flex: none; height: 64rpx; padding: 0 22rpx;
  border: 1rpx solid var(--app-brand-border-3); border-radius: 999rpx; background: var(--app-card);
  color: var(--app-brand-strong); font-size: 26rpx; font-weight: 700;
}
.sort-toggle-btn--on { background: var(--app-brand-btn); border-color: var(--app-brand-btn); color: #fff; }
.sort-toggle-symbol { font-size: 28rpx; line-height: 1; }
.sort-list { position: relative; display: flex; flex-direction: column; }
.sort-row {
  position: relative; box-sizing: border-box; display: flex; align-items: center; gap: 18rpx; height: 108rpx; margin-bottom: 16rpx;
  padding: 0 12rpx 0 22rpx; border: 1rpx solid var(--app-border); border-radius: 22rpx; background: var(--app-card);
  box-shadow: 0 4rpx 14rpx rgba(16, 36, 58, .04); transition: transform 170ms ease, box-shadow 170ms ease;
}
.sort-row--dragging {
  border-color: var(--app-brand); background: var(--app-brand-bg-2);
  box-shadow: 0 16rpx 36rpx rgba(15, 118, 110, .20);
  z-index: 5;
}
.sort-index { flex: none; width: 32rpx; color: var(--app-text-muted); font-size: 25rpx; font-weight: 700; font-variant-numeric: tabular-nums; text-align: center; }
.sort-name { flex: 1; min-width: 0; overflow: hidden; color: var(--app-text); font-size: 30rpx; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.sort-handle {
  display: flex; align-items: center; justify-content: center; flex: none; align-self: stretch; width: 100rpx;
  touch-action: none; user-select: none;
}
.sort-row--dragging .sort-handle { touch-action: none; }
.handle-dots { display: grid; grid-template-columns: repeat(2, 8rpx); gap: 8rpx 10rpx; }
.handle-dot { width: 8rpx; height: 8rpx; border-radius: 50%; background: var(--app-text-muted); opacity: .6; }
.sort-status-row { display: flex; align-items: center; justify-content: center; min-height: 40rpx; margin-top: 6rpx; }
.sort-status { color: var(--app-text-muted); font-size: 24rpx; }
.sort-status--ok { color: var(--app-brand-strong); font-weight: 600; }
.sort-done-block {
  display: flex; align-items: center; justify-content: center; height: 88rpx; margin-top: 20rpx;
  border-radius: 20rpx; background: var(--app-brand-btn); color: #fff; font-size: 30rpx; font-weight: 700;
}
.manager-error { margin-bottom: 18rpx; padding: 14rpx 18rpx; border: 1rpx solid var(--app-danger-border); border-radius: 14rpx; background: var(--app-danger-bg-3); color: var(--app-danger); font-size: 26rpx; line-height: 1.45; }
.manager-state { display: flex; flex-direction: column; align-items: center; gap: 16rpx; padding: 48rpx 24rpx; text-align: center; font-size: 28rpx; }
.manager-retry { color: var(--app-link); font-weight: 700; }
.category-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20rpx; }
.category-card {
  box-sizing: border-box; display: flex; align-items: center; gap: 18rpx; min-width: 0; height: 148rpx; padding: 0 22rpx;
  border: 1rpx solid var(--app-border); border-radius: 24rpx; background: var(--app-card);
  box-shadow: 0 6rpx 18rpx rgba(16, 36, 58, .035);
}
.category-card-name { flex: 1; min-width: 0; overflow: hidden; color: var(--app-text); font-size: 30rpx; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.category-card--editing { grid-column: 1 / -1; flex-direction: column; align-items: stretch; justify-content: center; gap: 14rpx; height: auto; min-height: 164rpx; padding: 18rpx 22rpx 20rpx; border-color: var(--app-brand); background: var(--app-brand-bg-2); box-shadow: inset 0 0 0 1rpx var(--app-brand); }
.category-edit-top { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; padding: 0 2rpx; }
.category-edit-label { color: var(--app-brand-strong); font-size: 24rpx; font-weight: 700; }
.category-edit-icon-label { color: var(--app-text-muted); font-size: 23rpx; }
.category-edit-row { display: flex; align-items: center; gap: 12rpx; min-width: 0; }
.category-icon-button { display: flex; align-items: center; justify-content: center; flex: none; width: 80rpx; height: 80rpx; border: 1rpx dashed var(--app-brand-border-3); border-radius: 20rpx; background: var(--app-card); }
.category-name-input {
  box-sizing: border-box; flex: 1; min-width: 0; height: 76rpx; padding: 0 16rpx;
  border: 2rpx solid var(--app-brand); border-radius: 16rpx; background: var(--app-card); color: var(--app-text); font-size: 28rpx; font-weight: 600;
}
.category-edit-cancel { flex: none; padding: 16rpx 4rpx; color: var(--app-text-muted); font-size: 26rpx; font-weight: 600; white-space: nowrap; }
.category-edit-save { flex: none; padding: 14rpx 18rpx; border-radius: 16rpx; background: var(--app-brand-btn); color: #fff; font-size: 26rpx; font-weight: 700; white-space: nowrap; }
.category-edit-save.disabled { opacity: .55; }
.category-card--add { justify-content: center; border: 2rpx dashed var(--app-brand-border-3); background: var(--app-brand-bg-2); box-shadow: none; }
.category-add-icon { display: flex; align-items: center; justify-content: center; width: 48rpx; height: 48rpx; border-radius: 50%; background: var(--app-brand); color: #fff; font-size: 30rpx; font-weight: 700; line-height: 1; }
.category-add-label { color: var(--app-brand-strong); font-size: 28rpx; font-weight: 700; }
.manager-footnote { margin-top: 24rpx; padding: 0 6rpx; color: var(--app-text-muted); font-size: 24rpx; line-height: 1.55; }
</style>
