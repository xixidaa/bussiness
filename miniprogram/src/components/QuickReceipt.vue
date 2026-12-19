<script setup>
import { computed, nextTick, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import { useKeyboardSheet } from '../services/keyboard-sheet.js';
import { receiptItemsApi, sessionUser, storage } from '../services/merchant.js';
import { channels, channelLabel, formatMoney, todayPeriod } from '../services/period.js';
import { parseProfitCents, profitRate } from '../services/receipt-profit.js';

const props = defineProps({ pageActive: { type: Boolean, default: true } });
const emit = defineEmits(['changed', 'visibility']);
const open = ref(false);
const busy = ref(false);
const focus = ref(false);
const error = ref('');
const pending = shallowRef(null);
const tip = shallowRef('');
const form = reactive({ channel: 'cash', amount: '', productName: '', profit: '' });
const channelOptions = ['cash', 'wechat', 'alipay', 'other'].map((key) => channels.find(({ value }) => value === key));
const rate = computed(() => {
  const amountCents = parseProfitCents(form.amount, false);
  const text = String(form.profit ?? '').trim();
  if (!amountCents || !text) return '—';
  const loss = text.startsWith('-');
  const profitCents = parseProfitCents(loss ? text.slice(1) : text, loss);
  return profitCents === null ? '—' : profitRate(profitCents, amountCents);
});
const { keyboardHeight, scrollStyle } = useKeyboardSheet({ maxHeight: 380 });
const activeField = ref('');
const scrollIntoView = ref('');
const pendingKey = (owner) => 'quick-receipt-pending:' + owner;
const TIP_TEXT = '请注意修改支付方式\n每天只提醒一次';
const tipKey = (owner) => 'quick-receipt-tip-date:' + owner;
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

function showDailyTip(owner) {
  const date = todayPeriod();
  const key = tipKey(owner);
  if (storage.getItem(key) === date) return;
  storage.setItem(key, date);
  showTip(TIP_TEXT);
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

function onFieldBlur(field) {
  if (activeField.value === field) activeField.value = '';
}

function onInput(field, event) {
  form[field] = event.detail.value;
}

function selectChannel(channel) {
  if (busy.value || pending.value) return;
  form.channel = channel;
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
  Object.assign(form, pending.value || { channel: 'cash', amount: '', productName: '', profit: '' });
  error.value = '';
  clearTip();
  open.value = true;
  showDailyTip(owner);
}

async function save() {
  const owner = sessionUser.value?.id;
  if (!owner || busy.value) return;
  const version = viewVersion;
  const payload = pending.value || {
    action: 'add', requestId: createReceiptRequestId(), period: todayPeriod(), channel: form.channel,
    amount: String(form.amount).trim(), productName: form.productName.trim(), profit: String(form.profit).trim()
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

// 阻止弹窗内的滑动继续冒泡到底层页面，避免滚动穿透。
function noop() {}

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
    <view class="quick-popup-body" @touchmove.stop.prevent="noop">
    <scroll-view scroll-y scroll-with-animation :scroll-into-view="scrollIntoView" :style="scrollStyle" class="quick-scroll">
      <view class="quick-sheet">
        <view class="quick-heading">
          <text>记一笔</text>
          <text v-if="tip && open" class="quick-daily-tip receipt-hint" role="status">{{ tip }}</text>
          <wd-button size="small" variant="text" :disabled="busy" @click="close">关闭</wd-button>
        </view>

        <view id="field-amount" class="quick-amount-card">
          <text class="quick-amount-label">收款金额</text>
          <view class="quick-amount-row">
            <text class="quick-amount-yen">¥</text>
            <input class="quick-amount-input" type="digit" :value="form.amount" :focus="focus"
              :disabled="busy || !!pending" placeholder="0.00" placeholder-class="quick-placeholder" maxlength="14"
              :adjust-position="false" @input="onInput('amount', $event)"
              @focus="onFieldFocus('amount')" @blur="onFieldBlur('amount')" />
          </view>
        </view>

        <text class="quick-label">收款方式</text>
        <view class="quick-channels">
          <view v-for="option in channelOptions" :key="option.value" class="quick-channel"
            :class="{ active: form.channel === option.value }" @tap="selectChannel(option.value)">
            <text v-if="form.channel === option.value" class="quick-channel-check">✓</text>
            <text>{{ option.label }}</text>
          </view>
        </view>

        <view class="quick-grid">
          <view id="field-profit" class="quick-field" :class="{ 'is-active': activeField === 'profit' }">
            <text class="quick-label">毛利金额（选填）</text>
            <view class="quick-input-wrap">
              <text class="quick-input-yen">¥</text>
              <input class="quick-input" type="text" :value="form.profit" :disabled="busy || !!pending" maxlength="15"
                placeholder="可填负数" placeholder-class="quick-placeholder" :adjust-position="false"
                @input="onInput('profit', $event)" @focus="onFieldFocus('profit')" @blur="onFieldBlur('profit')" />
            </view>
          </view>
          <view id="field-product" class="quick-field" :class="{ 'is-active': activeField === 'product' }">
            <text class="quick-label">商品名（选填）</text>
            <view class="quick-input-wrap">
              <input class="quick-input" type="text" :value="form.productName" :disabled="busy || !!pending" maxlength="60"
                placeholder="输入商品名" placeholder-class="quick-placeholder" :adjust-position="false"
                @input="onInput('productName', $event)" @focus="onFieldFocus('product')" @blur="onFieldBlur('product')" />
            </view>
          </view>
        </view>

        <text v-if="pending && !busy" class="receipt-hint quick-error">上次保存结果未确认，请重试确认。</text>
        <text v-if="error" class="error quick-error" role="alert">{{ error }}</text>

        <view class="quick-actions">
          <view class="quick-rate">
            <text class="quick-rate-label">毛利率</text>
            <text class="quick-rate-value">{{ rate }}</text>
          </view>
          <view class="quick-submit-wrap">
            <wd-button custom-class="quick-submit" custom-style="height: 78rpx; border-radius: 16rpx; font-size: 32rpx; font-weight: 700;"
              block size="large" :loading="busy" :disabled="busy" @click="save">{{ pending ? '重试确认' : '保存收款' }}</wd-button>
          </view>
        </view>
      </view>
    </scroll-view>
    </view>
  </wd-popup>
</template>

<style scoped>
.quick-popup-body { display: flex; flex-direction: column; }
.quick-scroll { width: 100%; }
.quick-sheet { padding: 36rpx 28rpx 20rpx; }
.quick-heading { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; min-height: 46rpx; margin-bottom: 28rpx; padding-left: 8rpx; color: var(--app-text); font-size: 38rpx; font-weight: 700; }
.quick-daily-tip { flex: 1; min-width: 0; padding: 4rpx 12rpx; border-radius: 12rpx; background: var(--app-warn-bg); text-align: center; white-space: pre-line; font-size: 22rpx; line-height: 1.3; }

.quick-amount-card { margin: 0 -4rpx 20rpx; padding: 22rpx 36rpx 14rpx; border-radius: 24rpx; background: var(--app-amount-bg); }
.quick-amount-label { display: block; color: var(--app-amount-label); font-size: 28rpx; font-weight: 700; line-height: 1.2; }
.quick-amount-row { display: flex; align-items: center; gap: 24rpx; height: 99rpx; margin-top: 8rpx; }
.quick-amount-yen { flex-shrink: 0; color: var(--app-amount-text); font-size: 74rpx; font-weight: 700; line-height: 1; }
.quick-amount-input { flex: 1; min-width: 0; height: 99rpx; padding: 0; border: none; background: transparent; color: var(--app-amount-text); font-size: 90rpx; font-weight: 700; line-height: 99rpx; font-variant-numeric: tabular-nums; box-sizing: border-box; }

.quick-label { display: block; margin-bottom: 14rpx; padding-left: 6rpx; color: var(--app-text); font-size: 28rpx; font-weight: 700; line-height: 1.2; }
.quick-channels { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8rpx; margin-bottom: 30rpx; }
.quick-channel { display: flex; align-items: center; justify-content: center; gap: 6rpx; min-height: 75rpx; padding: 0 4rpx; border-radius: 16rpx; background: var(--app-field-bg); color: var(--app-text); font-size: 28rpx; font-weight: 600; }
.quick-channel.active { background: var(--app-amount-bg); color: var(--app-amount-label); }
.quick-channel-check { color: var(--app-amount-label); font-size: 24rpx; font-weight: 700; }

.quick-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20rpx; }
.quick-field { min-width: 0; }
.quick-input-wrap { display: flex; align-items: center; height: 82rpx; padding: 0 20rpx; border: 2rpx solid transparent; border-radius: 16rpx; background: var(--app-field-bg); box-sizing: border-box; }
.quick-field.is-active .quick-input-wrap { background: var(--app-card); border-color: var(--app-brand); box-shadow: 0 0 0 4rpx var(--app-brand-bg); }
.quick-input-yen { flex-shrink: 0; margin-right: 16rpx; color: var(--app-text); font-size: 28rpx; font-weight: 400; line-height: 1; }
.quick-input { flex: 1; min-width: 0; height: 76rpx; padding: 0; border: none; background: transparent; color: var(--app-text); font-size: 28rpx; line-height: 76rpx; box-sizing: border-box; }

.quick-error { display: block; margin-top: 16rpx; font-size: 24rpx; line-height: 1.4; }
.quick-actions { display: flex; align-items: flex-end; gap: 64rpx; margin-top: 42rpx; }
.quick-rate { display: flex; flex-direction: column; flex-shrink: 0; padding-left: 8rpx; }
.quick-rate-label { color: var(--app-text); font-size: 28rpx; font-weight: 600; line-height: 1.2; }
.quick-rate-value { margin-top: 8rpx; color: var(--app-text-green); font-size: 36rpx; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.quick-submit-wrap { flex: 1; min-width: 0; }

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
