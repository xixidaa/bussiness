<script setup>
import { computed, ref } from 'vue';
import { channels } from '../services/period.js';
import { parseProfitCents, profitRate } from '../services/receipt-profit.js';

const props = defineProps({
  channel: { type: String, required: true },
  amount: { type: [String, Number], default: '' },
  productName: { type: String, default: '' },
  profit: { type: [String, Number], default: '' },
  disabled: Boolean,
  amountFocus: Boolean,
  showRate: Boolean,
  submitText: { type: String, default: '保存' },
  submitting: Boolean
});
const emit = defineEmits(['update:channel', 'update:amount', 'update:productName', 'update:profit', 'field-focus', 'submit']);

const channelOptions = ['cash', 'wechat', 'alipay', 'other'].map((key) => channels.find(({ value }) => value === key));
const activeField = ref('');
const rate = computed(() => {
  const amountCents = parseProfitCents(props.amount, false);
  const text = String(props.profit ?? '').trim();
  if (!amountCents || !text) return '—';
  const loss = text.startsWith('-');
  const profitCents = parseProfitCents(loss ? text.slice(1) : text, loss);
  return profitCents === null ? '—' : profitRate(profitCents, amountCents);
});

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

  <slot />

  <view class="quick-actions">
    <view v-if="showRate" class="quick-rate">
      <text class="quick-rate-label">毛利率</text>
      <text class="quick-rate-value" :class="{ loss: profit < 0 }">{{ rate }}</text>
    </view>
    <view class="quick-submit-wrap">
      <wd-button custom-class="quick-submit" custom-style="height: 78rpx; border-radius: 16rpx; font-size: 32rpx; font-weight: 700;"
        block size="large" :loading="submitting" :disabled="submitting" @click="emit('submit')">{{ submitText }}</wd-button>
    </view>
  </view>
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

.quick-actions { display: flex; align-items: flex-end; gap: 64rpx; margin-top: 42rpx; }
.quick-rate { display: flex; flex-direction: column; flex-shrink: 0; padding-left: 8rpx; }
.quick-rate-label { color: var(--app-text); font-size: 28rpx; font-weight: 600; line-height: 1.2; }
.quick-rate-value { margin-top: 8rpx; color: var(--app-text-green); font-size: 36rpx; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.quick-submit-wrap { flex: 1; min-width: 0; }
.quick-rate-value.loss { color: var(--ui-risk); }
</style>
