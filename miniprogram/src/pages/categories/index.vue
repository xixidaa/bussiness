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

const editingLabel = computed(() => editingMode.value === 'add' ? '新增品类' : '编辑品类');
const draftIconLabel = computed(() => CATEGORY_ICON_LABELS[draftIconKey.value] || '通用图标');

onShow(() => {
  loadProductCategories({ force: true });
});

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
      <view class="manager-heading-row">
        <text class="manager-title">商品品类</text>
        <text class="manager-count">{{ productCategories.length }} 个</text>
      </view>
      <text class="manager-sub">只维护品类名称和图标，不做商品档案</text>
    </view>

    <view class="manager-tip" role="status">
      <view class="manager-tip-icon">i</view>
      <text>点击卡片改名，历史记录同步更新</text>
    </view>

    <view v-if="formError" class="manager-error" role="alert">{{ formError }}</view>
    <view v-if="categoriesError && !productCategories.length" class="panel manager-state">
      <text class="error">{{ categoriesError }}</text>
      <text class="manager-retry" role="button" @tap="loadProductCategories({ force: true })">重新加载</text>
    </view>
    <view v-else-if="categoriesLoading && !productCategories.length" class="manager-state muted">
      <wd-loading size="16" /><text>正在加载品类…</text>
    </view>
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
