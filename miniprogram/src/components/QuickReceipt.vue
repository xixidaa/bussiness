<script setup>
import { reactive, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import { receiptItemsApi, sessionUser, storage } from '../services/merchant.js';
import { channelLabel, formatMoney, todayPeriod } from '../services/period.js';
import ReceiptChannelChoice from './ReceiptChannelChoice.vue';

const emit = defineEmits(['changed', 'visibility']);
const open = ref(false);
const busy = ref(false);
const focus = ref(false);
const error = ref('');
const undoError = ref('');
const pending = shallowRef(null);
const latest = shallowRef(null);
const form = reactive({ channel: 'cash', amount: '', productName: '', profit: '' });
const pendingKey = (owner) => 'quick-receipt-pending:' + owner;

watch(open, (value) => emit('visibility', value));
watch(() => sessionUser.value?.id, () => {
  open.value = false;
  focus.value = false;
  pending.value = null;
  latest.value = null;
  error.value = '';
  undoError.value = '';
});

function start() {
  const owner = sessionUser.value?.id;
  if (!owner || busy.value) return;
  pending.value = storage.getItem(pendingKey(owner));
  Object.assign(form, pending.value || { channel: 'cash', amount: '', productName: '', profit: '' });
  error.value = pending.value ? '上次保存结果未确认，请重试确认。' : '';
  open.value = true;
}

async function save() {
  const owner = sessionUser.value?.id;
  if (!owner || busy.value) return;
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
    latest.value = result.data;
    undoError.value = '';
    open.value = false;
    emit('changed');
  } finally {
    busy.value = false;
  }
}

async function undo() {
  const item = latest.value;
  const owner = sessionUser.value?.id;
  if (!item || !owner || busy.value) return;
  busy.value = true;
  undoError.value = '';
  try {
    const result = await receiptItemsApi.undo(item.id);
    if (sessionUser.value?.id !== owner) return;
    if (result.error) undoError.value = result.error;
    else {
      latest.value = null;
      emit('changed');
      uni.showToast({ title: '已撤销', icon: 'none' });
    }
  } finally {
    busy.value = false;
  }
}

function close() {
  if (busy.value) return;
  focus.value = false;
  open.value = false;
}
</script>

<template>
  <wd-fab v-if="sessionUser && !open" :expandable="false" position="right-bottom" :gap="{ right: 14, bottom: 14 }">
    <template #trigger>
      <wd-button size="large" @click="start">＋ 记一笔</wd-button>
    </template>
  </wd-fab>

  <view v-if="latest && !open" class="quick-result">
    <view class="quick-result-row">
      <text>已记{{ channelLabel[latest.channel] }} {{ formatMoney(latest.amountCents / 100) }}</text>
      <wd-button size="small" variant="plain" :loading="busy" @click="undo">撤销</wd-button>
      <wd-button size="small" variant="text" :disabled="busy" @click="latest = null">关闭</wd-button>
    </view>
    <text v-if="undoError" class="error">{{ undoError }}</text>
  </view>

  <wd-popup :model-value="open" position="bottom" root-portal round safe-area-inset-bottom :z-index="950"
    :close-on-click-modal="false" @after-enter="focus = !pending">
    <scroll-view scroll-y class="quick-scroll">
      <view class="quick-sheet">
        <view class="quick-heading">
          <text>记一笔</text>
          <wd-button size="small" variant="text" :disabled="busy" @click="close">关闭</wd-button>
        </view>
        <text class="quick-label">收款方式</text>
        <receipt-channel-choice v-model="form.channel" :disabled="busy || !!pending" />
        <text class="quick-label">收款金额</text>
        <wd-input v-model="form.amount" type="digit" :focus="focus" :disabled="busy || !!pending" placeholder="0.00" maxlength="14">
          <template #prefix>¥</template>
        </wd-input>
        <text class="quick-label">商品名（选填）</text>
        <wd-input v-model="form.productName" :disabled="busy || !!pending" maxlength="60" placeholder="输入商品名" />
        <text class="quick-label">毛利金额（选填）</text>
        <wd-input v-model="form.profit" :disabled="busy || !!pending" maxlength="15" placeholder="可填负数">
          <template #prefix>¥</template>
        </wd-input>
        <text v-if="error" class="error quick-error" role="alert">{{ error }}</text>
        <wd-button custom-class="quick-submit" block size="large" :loading="busy" :disabled="busy" @click="save">{{ pending ? '重试确认' : '保存收款' }}</wd-button>
      </view>
    </scroll-view>
  </wd-popup>
</template>

<style scoped>
.quick-scroll { height: 78vh; max-height: 540px; }
.quick-sheet { padding: 24rpx 34rpx 32rpx; }
.quick-heading { display: flex; justify-content: space-between; align-items: center; font-size: 38rpx; font-weight: 700; }
.quick-label { display: block; margin: 20rpx 0 10rpx; font-size: 28rpx; font-weight: 600; }
.quick-sheet > .quick-submit { margin-top: 30rpx; }
.quick-error { display: block; margin-top: 20rpx; }
.quick-result { position: fixed; z-index: 98; bottom: 78px; right: 14px; left: 14px; padding: 12rpx 18rpx; background: #fff; border: 1px solid #d6e5e2; border-radius: 16rpx; box-shadow: 0 6rpx 22rpx rgba(16, 36, 58, .125); }
.quick-result-row { display: flex; align-items: center; gap: 8rpx; }
.quick-result-row > text { flex: 1; min-width: 0; }
</style>
