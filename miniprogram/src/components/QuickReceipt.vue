<script setup>
import { nextTick, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import { useKeyboardSheet } from '../services/keyboard-sheet.js';
import { receiptItemsApi, sessionUser, storage } from '../services/merchant.js';
import { channelLabel, formatMoney, todayPeriod } from '../services/period.js';
import { loadProductCategories, rememberRecentCategory } from '../services/product-categories.js';
import ReceiptItemFields from './ReceiptItemFields.vue';

const props = defineProps({ pageActive: { type: Boolean, default: true } });
const emit = defineEmits(['changed', 'visibility']);
const open = ref(false);
const busy = ref(false);
const focus = ref(false);
const error = ref('');
const pending = shallowRef(null);
const tip = shallowRef('');
const form = reactive({ channel: 'cash', amount: '', productName: '', profit: '', categoryId: '' });
// 标题行与常驻提示横幅固定在滚动区外，约占 84px，计算滚动区高度时预留。
const { keyboardHeight, scrollStyle } = useKeyboardSheet({ maxHeight: 380, reserve: 84 });
const activeField = ref('');
const scrollIntoView = ref('');
const pendingKey = (owner) => 'quick-receipt-pending:' + owner;
let tipTimer;
let scrollTimer;
let viewVersion = 0;

function clearTip() {
  clearTimeout(tipTimer);
  tip.value = '';
}

function showTip(message) {
  clearTip();
  tip.value = message;
  tipTimer = setTimeout(clearTip, 3000);
}

function leaveView() {
  // 记账请求可能在切页后才完成，返回时不再弹出上一页的提示。
  viewVersion++;
  clearTip();
  clearTimeout(scrollTimer);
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

watch(() => props.pageActive, (active) => { if (!active) leaveView(); });
onUnmounted(leaveView);
watch(open, (value) => {
  emit('visibility', value);
  if (!value) {
    activeField.value = '';
    scrollIntoView.value = '';
  }
});
watch(() => sessionUser.value?.id, () => {
  leaveView();
  open.value = false;
  focus.value = false;
  pending.value = null;
  error.value = '';
});
watch(keyboardHeight, (height) => {
  clearTimeout(scrollTimer);
  if (height > 0) scrollTimer = setTimeout(scrollToActiveField, 120);
  else scrollIntoView.value = '';
});

function start() {
  const owner = sessionUser.value?.id;
  if (!owner || busy.value) return;
  pending.value = storage.getItem(pendingKey(owner));
  Object.assign(form, { channel: 'cash', amount: '', productName: '', profit: '', categoryId: '' },
    pending.value || {});
  if (form.categoryId === undefined || form.categoryId === null) form.categoryId = '';
  loadProductCategories({ force: true });
  error.value = '';
  clearTip();
  open.value = true;
}

async function save() {
  const owner = sessionUser.value?.id;
  if (!owner || busy.value) return;
  const version = viewVersion;
  const payload = pending.value || {
    action: 'add', requestId: createReceiptRequestId(), period: todayPeriod(), channel: form.channel,
    amount: String(form.amount).trim(), productName: form.productName.trim(), profit: String(form.profit).trim(),
    categoryId: form.categoryId || null
  };
  if (!pending.value && (!/^\d+(?:\.\d{1,2})?$/.test(payload.amount) || Number(payload.amount) <= 0)) {
    error.value = '请输入大于 0 的收款金额，最多两位小数';
    return;
  }
  if (!storage.setItem(pendingKey(owner), payload)) {
    error.value = '无法暂存本次记账，请检查存储后重试';
    return;
  }
  pending.value = payload;
  focus.value = false;
  busy.value = true;
  error.value = '';
  try {
    const result = await receiptItemsApi.write(payload);
    if (!result.error || [400, 404, 409].includes(result.status)) storage.removeItem(pendingKey(owner));
    if (sessionUser.value?.id !== owner) return;
    if (result.error) {
      error.value = result.error;
      pending.value = storage.getItem(pendingKey(owner));
      return;
    }
    pending.value = null;
    open.value = false;
    rememberRecentCategory(payload.categoryId);
    if (version === viewVersion && props.pageActive) {
      const { channel, amountCents } = result.data;
      showTip(`✓ 已记${channelLabel[channel]} ${formatMoney(amountCents / 100)}`);
    }
    emit('changed');
  } finally {
    busy.value = false;
  }
}

function close() {
  if (busy.value) return;
  clearTip();
  focus.value = false;
  open.value = false;
}

// H5 交给 scroll-view 自己滚动并阻止冒泡；小程序继续 catchtouchmove 防止页面穿透。
function handlePopupTouchMove(event) {
  // #ifndef H5
  event?.preventDefault?.();
  // #endif
}

defineExpose({ start });
</script>

<template>
  <wd-fab v-if="sessionUser && !open" :expandable="false" position="right-bottom" :gap="{ right: 14, bottom: 14 }">
    <template #trigger>
      <wd-button size="large" @click="start">＋ 记一笔</wd-button>
    </template>
  </wd-fab>

  <view v-if="tip && !open" class="quick-result receipt-hint-light" role="status">{{ tip }}</view>

  <wd-popup :model-value="open" position="bottom" root-portal round :z-index="950"
    :close-on-click-modal="false" @after-enter="focus = !pending">
    <view class="quick-popup-body" @touchmove.stop="handlePopupTouchMove">
      <view class="quick-fixed-head">
        <view class="quick-heading">
          <text>记一笔</text>
          <wd-button size="small" variant="text" :disabled="busy" @click="close">关闭</wd-button>
        </view>
        <view class="payment-tip-banner receipt-hint" role="status">
          <text class="payment-tip-icon">i</text>
          <text class="payment-tip-text">请注意核对收款方式</text>
        </view>
      </view>
      <scroll-view scroll-y scroll-with-animation :scroll-into-view="scrollIntoView" :style="scrollStyle" class="quick-scroll">
        <view class="quick-sheet">
          <receipt-item-fields v-model:channel="form.channel" v-model:amount="form.amount"
            v-model:productName="form.productName" v-model:profit="form.profit" v-model:categoryId="form.categoryId"
            :disabled="busy || !!pending" :amount-focus="focus" show-rate
            :submit-text="pending ? '重试确认' : '保存收款'" :submitting="busy"
            @field-focus="onFieldFocus" @submit="save">
            <text v-if="pending && !busy" class="receipt-hint quick-error">上次保存结果未确认，请重试确认。</text>
            <text v-if="error" class="error quick-error" role="alert">{{ error }}</text>
          </receipt-item-fields>
        </view>
      </scroll-view>
    </view>
  </wd-popup>
</template>

<style scoped>
.quick-popup-body { display: flex; flex-direction: column; overscroll-behavior: contain; }
.quick-fixed-head { padding: 36rpx 36rpx 0; }
.quick-fixed-head { touch-action: none; }
.quick-scroll { width: 100%; overscroll-behavior: contain; }
.quick-scroll :deep(.uni-scroll-view) { overscroll-behavior: contain; }
.quick-sheet { padding: 20rpx 28rpx 20rpx; }
.quick-heading { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; min-height: 46rpx; padding-left: 8rpx; color: var(--app-text); font-size: 38rpx; font-weight: 700; }
.payment-tip-banner { display: flex; align-items: center; gap: 12rpx; margin-top: 20rpx; padding: 12rpx 18rpx; border-radius: 12rpx; background: var(--app-warn-bg); font-size: 24rpx; line-height: 1.4; }
.payment-tip-icon { flex: none; width: 28rpx; height: 28rpx; border-radius: 50%; border: 2rpx solid currentColor; font-size: 20rpx; font-weight: 700; line-height: 24rpx; text-align: center; font-style: italic; }
.payment-tip-text { flex: 1; min-width: 0; }
.quick-error { display: block; margin-top: 16rpx; font-size: 24rpx; line-height: 1.4; }
.quick-result {
  position: fixed;
  z-index: 98;
  bottom: calc(78px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  pointer-events: none;
  padding: 18rpx 28rpx;
  border-radius: 16rpx;
  background: rgba(16, 36, 58, .92);
  font-size: 28rpx;
  font-weight: 600;
  white-space: nowrap;
}
</style>
