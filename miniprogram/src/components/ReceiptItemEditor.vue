<script setup>
import { computed, nextTick, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import { useKeyboardSheet } from '../services/keyboard-sheet.js';
import { receiptItemsApi, sessionUser } from '../services/merchant.js';
import { channelLabel, money } from '../services/period.js';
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
const { keyboardHeight, scrollStyle } = useKeyboardSheet({ maxHeight: 400 });
const activeField = ref('');
const scrollIntoView = ref('');
let scrollTimer;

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
    :close-on-click-modal="false">
    <view class="item-edit-popup-body" @touchmove.stop="handlePopupTouchMove">
    <scroll-view scroll-y scroll-with-animation :scroll-into-view="scrollIntoView" :style="scrollStyle" class="item-edit-scroll">
      <view class="item-edit-sheet">
        <view class="item-edit-heading">
          <view class="item-edit-title">
            <text class="item-edit-title-text">编辑收款</text>
            <text class="item-edit-meta" :class="{ 'receipt-hint': moved }">{{ metaText }}</text>
          </view>
          <wd-button size="small" variant="text" :disabled="saving" @click="close">关闭</wd-button>
        </view>
        <receipt-item-fields v-model:channel="form.channel" v-model:amount="form.amount"
          v-model:productName="form.productName" v-model:profit="form.profit" v-model:categoryId="form.categoryId"
          :disabled="saving || !!pending" show-rate :submit-text="submitText" :submitting="saving"
          @field-focus="onFieldFocus" @submit="save">
          <text v-if="error" class="item-edit-error" :class="pending ? 'receipt-hint' : 'error'" role="alert">{{ error }}</text>
        </receipt-item-fields>
      </view>
    </scroll-view>
    </view>
  </wd-popup>
</template>

<style scoped>
.item-edit-popup-body { display: flex; flex-direction: column; overscroll-behavior: contain; }
.item-edit-scroll { width: 100%; overscroll-behavior: contain; }
.item-edit-scroll :deep(.uni-scroll-view) { overscroll-behavior: contain; }
.item-edit-sheet { padding: 36rpx 28rpx 20rpx; }
.item-edit-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12rpx; margin-bottom: 28rpx; padding-left: 8rpx; }
.item-edit-title { display: flex; flex-direction: column; min-width: 0; }
.item-edit-title-text { color: var(--app-text); font-size: 38rpx; font-weight: 700; line-height: 1.2; }
.item-edit-meta { margin-top: 6rpx; color: var(--app-text-muted); font-size: 24rpx; line-height: 1.3; }
.item-edit-meta.receipt-hint { color: var(--receipt-hint-color); }
.item-edit-error { display: block; margin-top: 16rpx; font-size: 24rpx; line-height: 1.4; }
</style>
