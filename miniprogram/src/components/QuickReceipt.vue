<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import { useKeyboardSheet } from '../services/keyboard-sheet.js';
import { receiptItemsApi, sessionUser, storage } from '../services/merchant.js';
import { channelLabel, formatMoney, todayPeriod } from '../services/period.js';
import { profitRateText } from '../services/receipt-profit.js';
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
// 全屏抽屉：无键盘时铺满整个可用区域；键盘弹出时抽屉底部贴到键盘上方，保存栏始终固定在键盘上方。
const { keyboardHeight, cover } = useKeyboardSheet({ maxHeight: Infinity });
const activeField = ref('');
const scrollIntoView = ref('');
const HEAD_RPX = 156;
const FOOTER_RPX = 136;
const windowHeight = ref(700);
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
const pendingKey = (owner) => 'quick-receipt-pending:' + owner;
let tipTimer;
let scrollTimer;
let viewVersion = 0;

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
  windowHeight.value = readWindowHeight();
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
  if (typeof uni !== 'undefined' && uni.hideKeyboard) uni.hideKeyboard();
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
  if (typeof uni !== 'undefined' && uni.hideKeyboard) uni.hideKeyboard();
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
    <view class="quick-drawer" :style="drawerStyle" @touchmove.stop="handlePopupTouchMove">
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
            :disabled="busy || !!pending" :amount-focus="focus" hide-actions
            @field-focus="onFieldFocus">
            <text v-if="pending && !busy" class="receipt-hint quick-error">上次保存结果未确认，请重试确认。</text>
            <text v-if="error" class="error quick-error" role="alert">{{ error }}</text>
          </receipt-item-fields>
        </view>
      </scroll-view>
      <view class="quick-footer" @touchmove.stop.prevent>
        <view class="quick-footer-rate">
          <text class="quick-footer-rate-label">毛利率</text>
          <text class="quick-footer-rate-value" :class="{ loss: Number(form.profit) < 0 }">{{ rateText }}</text>
        </view>
        <view class="quick-footer-submit-wrap">
          <wd-button custom-class="quick-submit" custom-style="height: 80rpx; border-radius: 16rpx; font-size: 32rpx; font-weight: 700;"
            block size="large" :loading="busy" :disabled="busy" @click="save">{{ pending ? '重试确认' : '保存收款' }}</wd-button>
        </view>
      </view>
    </view>
  </wd-popup>
</template>

<style scoped>
.quick-drawer { box-sizing: border-box; width: 100%; overflow: hidden; background: var(--app-card); display: flex; flex-direction: column; overscroll-behavior: contain; }
.quick-fixed-head { box-sizing: border-box; flex-shrink: 0; height: 156rpx; padding: 16rpx 28rpx 12rpx; background: var(--app-card); touch-action: none; }
.quick-scroll { width: 100%; flex-shrink: 0; overscroll-behavior: contain; }
.quick-scroll :deep(.uni-scroll-view) { overscroll-behavior: contain; }
.quick-sheet { padding: 12rpx 28rpx 24rpx; }
.quick-heading { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; height: 52rpx; line-height: 52rpx; padding-left: 8rpx; color: var(--app-text); font-size: 38rpx; font-weight: 700; }
.payment-tip-banner { display: flex; align-items: center; box-sizing: border-box; overflow: hidden; gap: 12rpx; margin-top: 14rpx; padding: 0 18rpx; height: 58rpx; border-radius: 12rpx; background: var(--app-warn-bg); font-size: 24rpx; line-height: 1.3; white-space: nowrap; }
.payment-tip-icon { flex: none; width: 28rpx; height: 28rpx; border-radius: 50%; border: 2rpx solid currentColor; font-size: 20rpx; font-weight: 700; line-height: 24rpx; text-align: center; font-style: italic; }
.payment-tip-text { flex: 1; min-width: 0; }
.quick-error { display: block; margin-top: 16rpx; font-size: 24rpx; line-height: 1.4; }
.quick-footer {
  box-sizing: border-box; display: flex; align-items: center; flex-shrink: 0; gap: 36rpx; height: 136rpx;
  padding: 26rpx 28rpx; border-top: 1rpx solid var(--app-border-light); background: var(--app-card);
  touch-action: none;
}
.quick-footer-rate { display: flex; flex-direction: column; flex-shrink: 0; justify-content: center; padding-left: 8rpx; min-width: 120rpx; }
.quick-footer-rate-label { color: var(--app-text-2); font-size: 24rpx; line-height: 1.2; }
.quick-footer-rate-value { margin-top: 4rpx; color: var(--app-text-green); font-size: 34rpx; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.quick-footer-rate-value.loss { color: var(--ui-risk); }
.quick-footer-submit-wrap { flex: 1; min-width: 0; }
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
