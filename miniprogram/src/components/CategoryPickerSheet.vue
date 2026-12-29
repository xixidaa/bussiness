<script setup>
import CategoryIcon from './CategoryIcon.vue';

const props = defineProps({
  visible: Boolean,
  modelValue: { type: String, default: '' },
  categories: { type: Array, default: () => [] },
  loading: Boolean,
  error: { type: String, default: '' }
});
const emit = defineEmits(['update:visible', 'select', 'manage', 'retry']);

function choose(id) {
  emit('select', id);
}

function clear() {
  emit('select', '');
}

function handlePopupTouchMove(event) {
  // #ifndef H5
  event?.preventDefault?.();
  // #endif
}
</script>

<template>
  <wd-popup :model-value="visible" position="bottom" root-portal round safe-area-inset-bottom :z-index="980"
    :close-on-click-modal="true" @update:model-value="emit('update:visible', $event)">
    <view class="category-picker-sheet" @touchmove.stop="handlePopupTouchMove">
      <view class="category-picker-head">
        <text class="category-picker-title">全部品类</text>
        <view class="category-picker-close" role="button" aria-label="关闭" @tap="emit('update:visible', false)">×</view>
      </view>
      <view v-if="error && !categories.length" class="category-picker-state">
        <text class="error">{{ error }}</text>
        <text class="category-picker-retry" role="button" @tap="emit('retry')">重新加载</text>
      </view>
      <view v-else-if="loading && !categories.length" class="category-picker-state">
        <text class="muted">正在加载品类…</text>
      </view>
      <view v-else-if="!categories.length" class="category-picker-state">
        <text class="muted">暂无品类，可点击下方「管理品类」新增</text>
      </view>
      <view v-else-if="categories.length <= 9" class="category-grid">
        <view v-for="category in categories" :key="category.id" class="category-tile"
          :class="{ 'category-tile--on': category.id === modelValue }" role="button"
          :aria-pressed="category.id === modelValue" @tap="choose(category.id)">
          <CategoryIcon :icon-key="category.iconKey" size="48rpx" />
          <text class="category-tile-name">{{ category.name }}</text>
          <view v-if="category.id === modelValue" class="category-tile-check">✓</view>
        </view>
      </view>
      <scroll-view v-else scroll-y class="category-grid-scroll">
        <view class="category-grid">
          <view v-for="category in categories" :key="category.id" class="category-tile"
            :class="{ 'category-tile--on': category.id === modelValue }" role="button"
            :aria-pressed="category.id === modelValue" @tap="choose(category.id)">
            <CategoryIcon :icon-key="category.iconKey" size="48rpx" />
            <text class="category-tile-name">{{ category.name }}</text>
            <view v-if="category.id === modelValue" class="category-tile-check">✓</view>
          </view>
        </view>
      </scroll-view>
      <view class="category-picker-foot">
        <text class="category-picker-clear" role="button" @tap="clear">{{ modelValue ? '清除选择' : '暂不选择' }}</text>
        <text class="category-picker-manage" role="button" @tap="emit('manage')">管理品类 ›</text>
      </view>
    </view>
  </wd-popup>
</template>

<style scoped>
.category-picker-sheet {
  box-sizing: border-box;
  padding: 28rpx 32rpx calc(28rpx + env(safe-area-inset-bottom));
  background: var(--app-card);
  color: var(--app-text);
  overscroll-behavior: contain;
}
.category-picker-head { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin-bottom: 20rpx; }
.category-picker-head, .category-picker-foot, .category-picker-state { touch-action: none; }
.category-picker-title { color: var(--app-text); font-size: 36rpx; font-weight: 800; line-height: 1.2; }
.category-picker-close {
  display: flex; align-items: center; justify-content: center; flex: none;
  width: 56rpx; height: 56rpx; border-radius: 50%; background: var(--app-surface-2);
  color: var(--app-text-muted); font-size: 36rpx; line-height: 1;
}
.category-grid-scroll { width: 100%; height: 300rpx; overscroll-behavior: contain; }
.category-grid-scroll :deep(.uni-scroll-view) { overscroll-behavior: contain; }
.category-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12rpx 14rpx; padding: 0 2rpx; }
.category-tile {
  position: relative; box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 8rpx;
  height: 92rpx; padding: 0 10rpx; border: 1px solid var(--app-border); border-radius: 18rpx;
  background: var(--app-surface); color: var(--app-text-2); font-size: 26rpx; font-weight: 600;
}
.category-tile--on { border-color: var(--app-brand); background: var(--app-brand-bg); color: var(--app-brand-strong); box-shadow: inset 0 0 0 1rpx var(--app-brand); }
.category-tile-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.category-tile-check {
  position: absolute; top: -10rpx; right: -6rpx; display: flex; align-items: center; justify-content: center;
  width: 30rpx; height: 30rpx; border: 3rpx solid var(--app-card); border-radius: 50%;
  background: var(--app-brand); color: #fff; font-size: 18rpx; font-weight: 800; line-height: 1;
}
.category-picker-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16rpx; min-height: 220rpx; padding: 24rpx 0; text-align: center; }
.category-picker-state .muted { font-size: 28rpx; }
.category-picker-retry { color: var(--app-link); font-size: 28rpx; font-weight: 700; }
.category-picker-foot { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; padding-top: 20rpx; }
.category-picker-clear { color: var(--app-text-muted); font-size: 28rpx; font-weight: 600; }
.category-picker-manage { color: var(--app-brand-strong); font-size: 28rpx; font-weight: 700; }
</style>
