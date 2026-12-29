<script setup>
import CategoryIcon from './CategoryIcon.vue';
import { CATEGORY_ICONS } from '../../../shared/product-categories.js';

defineProps({
  visible: Boolean,
  modelValue: { type: String, default: 'other' }
});
const emit = defineEmits(['update:visible', 'select']);
function handlePopupTouchMove(event) {
  // #ifndef H5
  event?.preventDefault?.();
  // #endif
}
</script>

<template>
  <wd-popup :model-value="visible" position="bottom" root-portal round safe-area-inset-bottom :z-index="990"
    :close-on-click-modal="true" @update:model-value="emit('update:visible', $event)">
    <view class="icon-picker-sheet" @touchmove.stop="handlePopupTouchMove">
      <view class="icon-picker-head">
        <view>
          <text class="icon-picker-title">选择图标</text>
          <text class="icon-picker-sub">内置 {{ CATEGORY_ICONS.length }} 个零售品类图标</text>
        </view>
        <view class="icon-picker-close" role="button" aria-label="关闭" @tap="emit('update:visible', false)">×</view>
      </view>
      <scroll-view scroll-y class="icon-picker-scroll">
        <view class="icon-picker-grid">
          <view v-for="icon in CATEGORY_ICONS" :key="icon.key" class="icon-picker-item"
            :class="{ 'icon-picker-item--on': icon.key === modelValue }" role="button"
            :aria-pressed="icon.key === modelValue" @tap="emit('select', icon.key)">
            <CategoryIcon :icon-key="icon.key" size="64rpx" />
            <text class="icon-picker-label">{{ icon.label }}</text>
            <view v-if="icon.key === modelValue" class="icon-picker-check">✓</view>
          </view>
        </view>
      </scroll-view>
    </view>
  </wd-popup>
</template>

<style scoped>
.icon-picker-sheet {
  box-sizing: border-box;
  padding: 28rpx 28rpx calc(24rpx + env(safe-area-inset-bottom));
  background: var(--app-card);
  color: var(--app-text);
  overscroll-behavior: contain;
}
.icon-picker-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16rpx; margin-bottom: 20rpx; padding: 0 4rpx; }
.icon-picker-head { touch-action: none; }
.icon-picker-title { display: block; color: var(--app-text); font-size: 34rpx; font-weight: 800; line-height: 1.25; }
.icon-picker-sub { display: block; margin-top: 6rpx; color: var(--app-text-muted); font-size: 24rpx; }
.icon-picker-close {
  display: flex; align-items: center; justify-content: center; flex: none;
  width: 54rpx; height: 54rpx; border-radius: 50%; background: var(--app-surface-2);
  color: var(--app-text-muted); font-size: 34rpx; line-height: 1;
}
.icon-picker-scroll { height: 54vh; overscroll-behavior: contain; }
.icon-picker-scroll :deep(.uni-scroll-view) { overscroll-behavior: contain; }
.icon-picker-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14rpx; padding: 2rpx 2rpx 8rpx; }
.icon-picker-item {
  position: relative; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8rpx;
  height: 132rpx; padding: 8rpx 4rpx; border: 1px solid var(--app-border); border-radius: 20rpx;
  background: var(--app-surface); color: var(--app-text-2);
}
.icon-picker-item--on { border-color: var(--app-brand); background: var(--app-brand-bg); color: var(--app-brand-strong); box-shadow: inset 0 0 0 1rpx var(--app-brand); }
.icon-picker-label { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 23rpx; font-weight: 600; }
.icon-picker-check {
  position: absolute; top: -8rpx; right: -6rpx; display: flex; align-items: center; justify-content: center;
  width: 32rpx; height: 32rpx; border: 3rpx solid var(--app-card); border-radius: 50%;
  background: var(--app-brand); color: #fff; font-size: 18rpx; font-weight: 800; line-height: 1;
}
</style>
