<script setup>
import { computed } from 'vue';
import ReceiptChannelChoice from './ReceiptChannelChoice.vue';
import { parseProfitCents, profitRate } from '../services/receipt-profit.js';

const props = defineProps({
  channel: { type: String, required: true },
  amount: { type: [String, Number], default: '' },
  productName: { type: String, default: '' },
  profit: { type: [String, Number], default: '' },
  disabled: Boolean,
  amountFocus: Boolean,
  showRate: Boolean
});
const emit = defineEmits(['update:channel', 'update:amount', 'update:productName', 'update:profit', 'field-focus']);

const rate = computed(() => {
  const amountCents = parseProfitCents(props.amount, false);
  const text = String(props.profit ?? '').trim();
  if (!amountCents || !text) return '—';
  const loss = text.startsWith('-');
  const profitCents = parseProfitCents(loss ? text.slice(1) : text, loss);
  return profitCents === null ? '—' : profitRate(profitCents, amountCents);
});
</script>

<template>
  <view id="field-channel" class="item-form-field">
    <text class="item-form-label">收款方式</text>
    <receipt-channel-choice :model-value="channel" :disabled="disabled" @update:model-value="emit('update:channel', $event)" />
  </view>
  <view id="field-amount" class="item-form-field">
    <text class="item-form-label">收款金额</text>
    <wd-input :model-value="amount" type="digit" :focus="amountFocus" :disabled="disabled" placeholder="0.00" maxlength="14"
      :adjust-position="false" @focus="emit('field-focus', 'amount')" @update:model-value="emit('update:amount', $event)">
      <template #prefix>¥</template>
    </wd-input>
  </view>
  <view id="field-product" class="item-form-field">
    <text class="item-form-label">商品名（选填）</text>
    <wd-input :model-value="productName" :disabled="disabled" maxlength="60" placeholder="输入商品名"
      :adjust-position="false" @focus="emit('field-focus', 'product')" @update:model-value="emit('update:productName', $event)" />
  </view>
  <view id="field-profit" class="item-form-field">
    <view class="item-form-row">
      <text class="item-form-label">毛利金额（选填）</text>
      <text v-if="showRate" class="item-form-rate">毛利率 {{ rate }}</text>
    </view>
    <wd-input :model-value="profit" :disabled="disabled" maxlength="15" placeholder="可填负数"
      :adjust-position="false" @focus="emit('field-focus', 'profit')" @update:model-value="emit('update:profit', $event)">
      <template #prefix>¥</template>
    </wd-input>
  </view>
</template>

<style scoped>
.item-form-field { min-width: 0; }
.item-form-label { display: block; margin: 20rpx 0 10rpx; color: var(--app-text); font-size: 28rpx; font-weight: 600; }
.item-form-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12rpx; }
.item-form-rate { color: var(--app-text-green); font-size: 25rpx; font-weight: 600; font-variant-numeric: tabular-nums; }
</style>
