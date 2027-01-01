<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import { useKeyboardSheet } from '../services/keyboard-sheet.js';
import { receiptItemsApi, sessionUser } from '../services/merchant.js';
import { channelLabel, money } from '../services/period.js';
import { profitRateText } from '../services/receipt-profit.js';
import { rememberRecentCategory } from '../services/product-categories.js';
import ReceiptItemFields from './ReceiptItemFields.vue';

const props = defineProps({
  item: { type: Object, required: true },
  row: { type: Object, required: true }
});
const emit = defineEmits(['close', 'saved', 'failed']);
const saving = ref(false);
const error = ref('');
const pending = shallowRef(null);
const form = reactive({
  channel: props.row.channel,
  amount: money(props.item.amountCents / 100),
  productName: props.item.productName || '',
  profit: props.item.profitCents == null ? '' : money(props.item.profitCents / 100),
  categoryId: props.item.categoryId || ''
});
const moved = computed(() => form.channel !== props.row.channel);
const metaText = computed(() => moved.value
  ? `${props.row.period} · 保存后移至${channelLabel[form.channel]}（原渠道 ${channelLabel[props.row.channel]}）`
  : `${props.row.period} · 原渠道 ${channelLabel[props.row.channel]}`);
const submitText = computed(() => pending.value ? '重试保存' : '保存修改');
// 全屏编辑抽屉：与记一笔一致，保存栏固定在滚动区外；键盘弹出时底部紧贴键盘上方，不再遮挡编辑区域。
const { keyboardHeight, cover } = useKeyboardSheet({ maxHeight: Infinity });
const focus = ref(false);
const windowHeight = ref(700);
const HEAD_RPX = 144;
const FOOTER_RPX = 136;
const rateText = computed(() => profitRateText(form.amount, form.profit));
const drawerHeightPx = computed(() => Math.max(280, Math.round(windowHeight.value - cover.value)));
const drawerStyle = computed(() => ({
  height: `${drawerHeightPx.value}px`,
  marginBottom: `${Math.round(cover.value)}px`
}));
const scrollStyle = computed(() => {
  const height = Math.max(100, drawerHeightPx.value - toPx(HEAD_RPX) - toPx(FOOTER_RPX));
  return `height:${Math.round(height)}px;`;
});
const activeField = ref('');
const scrollIntoView = ref('');
let scrollTimer;

function toPx(rpx) {
  if (typeof uni !== 'undefined' && typeof uni.upx2px === 'function') return uni.upx2px(rpx);
  const width = typeof window !== 'undefined' ? window.innerWidth : 375;
  return rpx / 750 * width;
}

function readWindowHeight() {
  if (typeof window !== 'undefined' && window.innerHeight) return window.innerHeight;
  try {
    const info = typeof uni !== 'undefined' && typeof uni.getWindowInfo === 'function'
      ? uni.getWindowInfo() : typeof uni !== 'undefined' ? uni.getSystemInfoSync() : null;
    if (info?.windowHeight) return info.windowHeight;
  } catch {}
  return 700;
}

function onWindowResize() {
  windowHeight.value = readWindowHeight();
}

onMounted(() => {
  windowHeight.value = readWindowHeight();
  if (typeof uni !== 'undefined' && uni.onWindowResize) uni.onWindowResize(onWindowResize);
});
onUnmounted(() => {
  if (typeof uni !== 'undefined' && uni.offWindowResize) uni.offWindowResize(onWindowResize);
});

function onEntered() {
  windowHeight.value = readWindowHeight();
  // 点击明细编辑打开后默认聚焦金额输入框，直接唤起键盘改金额。
  focus.value = !pending.value;
}

function scrollToActiveField() {
  const target = activeField.value ? 'field-' + activeField.value : '';
  if (!target) return;
  scrollIntoView.value = '';
  nextTick(() => { scrollIntoView.value = target; });
}

function onFieldFocus(field) {
  activeField.value = field;
  if (keyboardHeight.value > 0) scrollToActiveField();
}

watch(keyboardHeight, (height) => {
  clearTimeout(scrollTimer);
  if (height > 0) scrollTimer = setTimeout(scrollToActiveField, 120);
  else scrollIntoView.value = '';
});
onUnmounted(() => clearTimeout(scrollTimer));

function validate() {
  const amount = String(form.amount ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    return '请输入大于 0 的收款金额，最多两位小数';
  }
  const profit = String(form.profit ?? '').trim();
  if (profit !== '' && !/^-?\d+(?:\.\d{1,2})?$/.test(profit)) {
    return '毛利金额格式不正确，最多两位小数';
  }
  return '';
}

async function save() {
  const owner = sessionUser.value?.id;
  if (!owner || saving.value) return;
  let payload = pending.value;
  if (!payload) {
    const message = validate();
    if (message) {
      error.value = message;
      return;
    }
    payload = {
      action: 'update', id: props.item.id, requestId: createReceiptRequestId(),
      channel: form.channel, amount: String(form.amount).trim(),
      productName: String(form.productName || '').trim(), profit: String(form.profit ?? '').trim(),
      categoryId: form.categoryId || null,
      expectedUpdatedAt: props.row.updatedAt
    };
  }
  saving.value = true;
  focus.value = false;
  error.value = '';
  try {
    const result = await receiptItemsApi.write(payload);
    if (sessionUser.value?.id !== owner) return;
    if (result.error) {
      if (result.status === 0 || result.status >= 500) {
        pending.value = payload;
        error.value = '保存结果待确认，重试将使用同一份提交内容。';
      } else {
        pending.value = null;
        if ([404, 409].includes(result.status)) {
          emit('failed', result.error);
          return;
        }
        error.value = result.error;
      }
      return;
    }
    pending.value = null;
    rememberRecentCategory(payload.categoryId);
    emit('saved', result.data);
  } finally {
    saving.value = false;
  }
}

function close() {
  if (saving.value) return;
  focus.value = false;
  if (typeof uni !== 'undefined' && uni.hideKeyboard) uni.hideKeyboard();
  const resync = Boolean(pending.value);
  pending.value = null;
  emit('close', { resync });
}

// H5 交给 scroll-view 自己滚动并阻止冒泡；小程序继续 catchtouchmove 防止页面穿透。
function handlePopupTouchMove(event) {
  // #ifndef H5
  event?.preventDefault?.();
  // #endif
}
</script>

<template>
  <wd-popup :model-value="true" position="bottom" root-portal round :z-index="950"
    :close-on-click-modal="false" @after-enter="onEntered">
    <view class="item-edit-drawer" :style="drawerStyle" @touchmove.stop="handlePopupTouchMove">
      <view class="item-edit-fixed-head">
        <view class="item-edit-heading">
          <text class="item-edit-title-text">编辑收款</text>
          <wd-button size="small" variant="text" :disabled="saving" @click="close">关闭</wd-button>
        </view>
        <text v-if="!error" class="item-edit-meta" :class="{ 'receipt-hint': moved }">{{ metaText }}</text>
        <text v-else class="item-edit-head-error error" role="alert">{{ error }}</text>
      </view>
      <scroll-view scroll-y scroll-with-animation :scroll-into-view="scrollIntoView" :style="scrollStyle" class="item-edit-scroll">
        <view class="item-edit-sheet">
        <receipt-item-fields v-model:channel="form.channel" v-model:amount="form.amount"
          v-model:productName="form.productName" v-model:profit="form.profit" v-model:categoryId="form.categoryId"
          :disabled="saving || !!pending" :amount-focus="focus" hide-actions
          @field-focus="onFieldFocus">
          <text v-if="pending" class="item-edit-pending-hint receipt-hint">上次保存结果待确认，重试将使用同一份提交内容。</text>
        </receipt-item-fields>
        </view>
      </scroll-view>
      <view class="item-edit-footer" @touchmove.stop.prevent>
        <view class="item-edit-footer-rate">
          <text class="item-edit-rate-label">毛利率</text>
          <text class="item-edit-rate-value" :class="{ loss: Number(form.profit) < 0 }">{{ rateText }}</text>
        </view>
        <view class="item-edit-submit-wrap">
          <wd-button custom-class="item-edit-submit" custom-style="height: 80rpx; border-radius: 16rpx; font-size: 32rpx; font-weight: 700;"
            block size="large" :loading="saving" :disabled="saving" @click="save">{{ submitText }}</wd-button>
        </view>
      </view>
    </view>
  </wd-popup>
</template>

<style scoped>
.item-edit-drawer { box-sizing: border-box; width: 100%; overflow: hidden; background: var(--app-card); display: flex; flex-direction: column; overscroll-behavior: contain; }
.item-edit-fixed-head { box-sizing: border-box; flex-shrink: 0; height: 144rpx; padding: 16rpx 28rpx 10rpx; background: var(--app-card); touch-action: none; }
.item-edit-scroll { width: 100%; flex-shrink: 0; overscroll-behavior: contain; }
.item-edit-scroll :deep(.uni-scroll-view) { overscroll-behavior: contain; }
.item-edit-sheet { padding: 8rpx 28rpx 24rpx; }
.item-edit-heading { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; height: 52rpx; line-height: 52rpx; padding-left: 8rpx; }
.item-edit-title-text { color: var(--app-text); font-size: 38rpx; font-weight: 700; line-height: 1.2; }
.item-edit-meta { display: block; margin-top: 10rpx; padding-left: 8rpx; color: var(--app-text-muted); font-size: 24rpx; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item-edit-meta.receipt-hint { color: var(--receipt-hint-color); }
.item-edit-head-error { display: block; margin-top: 10rpx; padding-left: 8rpx; font-size: 24rpx; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item-edit-pending-hint { display: block; margin-top: 16rpx; font-size: 24rpx; line-height: 1.4; }
.item-edit-footer {
  box-sizing: border-box; display: flex; align-items: center; flex-shrink: 0; gap: 36rpx; height: 136rpx;
  padding: 26rpx 28rpx; border-top: 1rpx solid var(--app-border-light); background: var(--app-card); touch-action: none;
}
.item-edit-footer-rate { display: flex; flex-direction: column; flex-shrink: 0; justify-content: center; padding-left: 8rpx; min-width: 120rpx; }
.item-edit-rate-label { color: var(--app-text-2); font-size: 24rpx; line-height: 1.2; }
.item-edit-rate-value { margin-top: 4rpx; color: var(--app-text-green); font-size: 34rpx; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.item-edit-rate-value.loss { color: var(--ui-risk); }
.item-edit-submit-wrap { flex: 1; min-width: 0; }
</style>
