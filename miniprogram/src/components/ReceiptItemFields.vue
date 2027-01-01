<script setup>
import { computed, onMounted, ref } from 'vue';
import { channels } from '../services/period.js';
import { profitRateText } from '../services/receipt-profit.js';
import { QUICK_CATEGORY_LIMIT, resolveQuickCategories } from '../../../shared/product-categories.js';
import CategoryIcon from './CategoryIcon.vue';
import CategoryPickerSheet from './CategoryPickerSheet.vue';
import {
  categoriesError, categoriesLoading, loadProductCategories, productCategories, recentCategories
} from '../services/product-categories.js';

const props = defineProps({
  channel: { type: String, required: true },
  amount: { type: [String, Number], default: '' },
  productName: { type: String, default: '' },
  profit: { type: [String, Number], default: '' },
  categoryId: { type: String, default: '' },
  hideActions: { type: Boolean, default: false },
  disabled: Boolean,
  amountFocus: Boolean,
  showRate: Boolean,
  submitText: { type: String, default: '保存' },
  submitting: Boolean
});
const emit = defineEmits(['update:channel', 'update:amount', 'update:productName', 'update:profit', 'update:categoryId', 'field-focus', 'submit']);

const channelOptions = ['cash', 'wechat', 'alipay', 'other'].map((key) => channels.find(({ value }) => value === key));
const activeField = ref('');
const categoryPickerVisible = ref(false);
const selectedCategory = computed(() => productCategories.value.find((category) => category.id === props.categoryId));
const visibleRecentCategories = computed(() => {
  const quick = resolveQuickCategories(productCategories.value, recentCategories.value);
  const selected = selectedCategory.value;
  if (!selected || quick.some((category) => category.id === selected.id)) return quick;
  // 从全部品类选中的项只在当前表单置顶，保存成功才更新最近使用。
  return [selected, ...quick.slice(0, QUICK_CATEGORY_LIMIT - 1)];
});
const rate = computed(() => profitRateText(props.amount, props.profit));

function onFieldFocus(field) {
  activeField.value = field;
  emit('field-focus', field);
}

function onFieldBlur(field) {
  if (activeField.value === field) activeField.value = '';
}

function onInput(field, event) {
  emit('update:' + field, event.detail.value);
}

function selectChannel(channel) {
  if (props.disabled) return;
  emit('update:channel', channel);
}

function toggleRecent(categoryId) {
  if (props.disabled) return;
  emit('update:categoryId', props.categoryId === categoryId ? '' : categoryId);
}

function openCategoryPicker() {
  if (props.disabled) return;
  loadProductCategories({ force: true });
  categoryPickerVisible.value = true;
  if (typeof uni !== 'undefined' && uni.hideKeyboard) uni.hideKeyboard();
}

function chooseCategory(categoryId) {
  if (props.disabled) return;
  emit('update:categoryId', categoryId || '');
  categoryPickerVisible.value = false;
}

function manageCategories() {
  if (props.disabled) return;
  categoryPickerVisible.value = false;
  uni.navigateTo({ url: '/pages/categories/index' });
}

onMounted(() => { loadProductCategories(); });
</script>

<template>
  <view id="field-amount" class="quick-amount-card">
    <text class="quick-amount-label">收款金额</text>
    <view class="quick-amount-row">
      <text class="quick-amount-yen">¥</text>
      <input class="quick-amount-input" type="digit" :value="amount" :focus="amountFocus" :disabled="disabled"
        placeholder="0.00" placeholder-class="quick-placeholder" maxlength="14" :adjust-position="false"
        @input="onInput('amount', $event)" @focus="onFieldFocus('amount')" @blur="onFieldBlur('amount')" />
    </view>
  </view>

  <text class="quick-label">收款方式</text>
  <view class="quick-channels">
    <view v-for="option in channelOptions" :key="option.value" class="quick-channel"
      :class="{ active: channel === option.value, disabled }" @tap="selectChannel(option.value)">
      <text v-if="channel === option.value" class="quick-channel-check">✓</text>
      <text>{{ option.label }}</text>
    </view>
  </view>

  <view class="quick-grid">
    <view id="field-profit" class="quick-field" :class="{ 'is-active': activeField === 'profit' }">
      <text class="quick-label">毛利金额（选填）</text>
      <view class="quick-input-wrap">
        <text class="quick-input-yen">¥</text>
        <input class="quick-input" type="text" :value="profit" :disabled="disabled" maxlength="15"
          placeholder="可填负数" placeholder-class="quick-placeholder" :adjust-position="false"
          @input="onInput('profit', $event)" @focus="onFieldFocus('profit')" @blur="onFieldBlur('profit')" />
      </view>
    </view>
    <view id="field-product" class="quick-field" :class="{ 'is-active': activeField === 'product' }">
      <text class="quick-label">商品名（选填）</text>
      <view class="quick-input-wrap">
        <input class="quick-input" type="text" :value="productName" :disabled="disabled" maxlength="60"
          placeholder="输入商品名" placeholder-class="quick-placeholder" :adjust-position="false"
          @input="onInput('productName', $event)" @focus="onFieldFocus('product')" @blur="onFieldBlur('product')" />
      </view>
    </view>
  </view>

  <view class="quick-category">
    <view class="quick-category-head">
      <text class="quick-label">商品品类（选填）</text>
      <text class="quick-category-recent-label">最近使用</text>
      <view class="quick-all-link" role="button" @tap="openCategoryPicker">全部 ›</view>
    </view>
    <view class="quick-category-grid">
      <view v-for="category in visibleRecentCategories" :key="category.id" class="quick-cat-tile"
        :class="{ active: categoryId === category.id }" role="button" :aria-pressed="categoryId === category.id"
        @tap="toggleRecent(category.id)">
        <CategoryIcon :icon-key="category.iconKey" size="50rpx" />
        <text class="quick-cat-name">{{ category.name }}</text>
        <view v-if="categoryId === category.id" class="quick-category-check">✓</view>
      </view>
    </view>
    <view v-if="selectedCategory" class="quick-cat-selected-note">
      <text>✓ 已选「{{ selectedCategory.name }}」</text>
      <text class="quick-cat-clear-hint">再点一次取消</text>
    </view>
  </view>

  <slot />

  <view v-if="!hideActions" class="quick-actions">
    <view v-if="showRate" class="quick-rate">
      <text class="quick-rate-label">毛利率</text>
      <text class="quick-rate-value" :class="{ loss: profit < 0 }">{{ rate }}</text>
    </view>
    <view class="quick-submit-wrap">
      <wd-button custom-class="quick-submit" custom-style="height: 78rpx; border-radius: 16rpx; font-size: 32rpx; font-weight: 700;"
        block size="large" :loading="submitting" :disabled="submitting" @click="emit('submit')">{{ submitText }}</wd-button>
    </view>
  </view>
  <category-picker-sheet v-model:visible="categoryPickerVisible" :model-value="categoryId || ''"
    :categories="productCategories" :loading="categoriesLoading" :error="categoriesError"
    @select="chooseCategory" @manage="manageCategories" @retry="loadProductCategories({ force: true })" />
</template>

<style scoped>
.quick-amount-card { margin: 0 -4rpx 20rpx; padding: 22rpx 36rpx 14rpx; border-radius: 24rpx; background: var(--app-amount-bg); }
.quick-amount-label { display: block; color: var(--app-amount-label); font-size: 28rpx; font-weight: 700; line-height: 1.2; }
.quick-amount-row { display: flex; align-items: center; gap: 24rpx; height: 99rpx; margin-top: 8rpx; }
.quick-amount-yen { flex-shrink: 0; color: var(--app-amount-text); font-size: 74rpx; font-weight: 700; line-height: 1; }
.quick-amount-input { flex: 1; min-width: 0; height: 99rpx; padding: 0; border: none; background: transparent; color: var(--app-amount-text); font-size: 90rpx; font-weight: 700; line-height: 99rpx; font-variant-numeric: tabular-nums; box-sizing: border-box; }

.quick-label { display: block; margin-bottom: 14rpx; padding-left: 6rpx; color: var(--app-text); font-size: 28rpx; font-weight: 700; line-height: 1.2; }
.quick-channels { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8rpx; margin-bottom: 30rpx; }
.quick-channel { display: flex; align-items: center; justify-content: center; gap: 6rpx; min-height: 75rpx; padding: 0 4rpx; border-radius: 16rpx; background: var(--app-field-bg); color: var(--app-text); font-size: 28rpx; font-weight: 600; }
.quick-channel.active { background: var(--app-amount-bg); color: var(--app-amount-label); }
.quick-channel.disabled { opacity: .6; }
.quick-channel-check { color: var(--app-amount-label); font-size: 24rpx; font-weight: 700; }

.quick-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20rpx; }
.quick-field { min-width: 0; }
.quick-input-wrap { display: flex; align-items: center; height: 82rpx; padding: 0 20rpx; border: 2rpx solid transparent; border-radius: 16rpx; background: var(--app-field-bg); box-sizing: border-box; }
.quick-field.is-active .quick-input-wrap { background: var(--app-card); border-color: var(--app-brand); box-shadow: 0 0 0 4rpx var(--app-brand-bg); }
.quick-input-yen { flex-shrink: 0; margin-right: 16rpx; color: var(--app-text); font-size: 28rpx; font-weight: 400; line-height: 1; }
.quick-input { flex: 1; min-width: 0; height: 76rpx; padding: 0; border: none; background: transparent; color: var(--app-text); font-size: 28rpx; line-height: 76rpx; box-sizing: border-box; }

.quick-category { margin-top: 26rpx; }
.quick-category-head { display: flex; align-items: center; gap: 20rpx; margin-bottom: 14rpx; }
.quick-category-head .quick-label { margin-bottom: 0; }
.quick-category-recent-label { margin-left: auto; color: var(--app-text-muted); font-size: 24rpx; font-weight: 500; }
.quick-all-link { margin: -14rpx -10rpx; padding: 14rpx 10rpx; color: var(--app-brand); font-size: 26rpx; font-weight: 700; }
.quick-category-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14rpx; }
.quick-cat-tile {
  position: relative; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6rpx;
  height: 128rpx; border: 1px solid var(--app-border); border-radius: 22rpx;
  background: var(--app-surface); color: var(--app-text-2); font-size: 24rpx; font-weight: 600;
}
.quick-cat-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.quick-cat-tile.active {
  border-color: var(--app-brand); background: var(--app-brand-bg); color: var(--app-brand-strong);
  font-weight: 700; box-shadow: inset 0 0 0 1rpx var(--app-brand);
}
.quick-category-check {
  position: absolute; top: -12rpx; right: -10rpx; display: flex; align-items: center; justify-content: center;
  width: 32rpx; height: 32rpx; border: 3rpx solid var(--app-card); border-radius: 50%;
  background: var(--app-brand-btn); color: var(--app-white); font-size: 24rpx; font-weight: 800; line-height: 1;
}
.quick-cat-selected-note {
  display: inline-flex; align-items: center; flex-wrap: wrap; gap: 12rpx; margin-top: 16rpx; padding: 8rpx 18rpx;
  border-radius: 14rpx; background: var(--app-brand-bg-2); color: var(--app-brand-strong); font-size: 24rpx; font-weight: 600;
}
.quick-cat-clear-hint { color: var(--app-text-2); font-weight: 500; }

.quick-actions { display: flex; align-items: flex-end; gap: 64rpx; margin-top: 42rpx; }
.quick-rate { display: flex; flex-direction: column; flex-shrink: 0; padding-left: 8rpx; }
.quick-rate-label { color: var(--app-text); font-size: 28rpx; font-weight: 600; line-height: 1.2; }
.quick-rate-value { margin-top: 8rpx; color: var(--app-text-green); font-size: 36rpx; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.quick-submit-wrap { flex: 1; min-width: 0; }
.quick-rate-value.loss { color: var(--ui-risk); }
</style>
