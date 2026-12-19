<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useDialog, useToast } from '@wot-ui/ui';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import { dailyProfitApi, sessionUser, storage } from '../services/merchant.js';
import { formatMoney, money, todayPeriod } from '../services/period.js';
import { profitRate, parseProfitCents } from '../services/receipt-profit.js';
import ReceiptPeriodPicker from './ReceiptPeriodPicker.vue';

defineOptions({ options: { styleIsolation: 'shared' } });
const props = defineProps({ userId: { type: String, required: true }, refresh: Number });
const emit = defineEmits(['busy']);
const dialog = useDialog('daily-profit-dialog');
const toast = useToast('daily-profit-toast');
const pendingKey = 'daily-profit-pending:' + props.userId;
const pending = shallowRef(storage.getItem(pendingKey));
const today = ref(todayPeriod());
const period = ref(pending.value?.period || today.value);
const record = shallowRef(null);
const amount = ref('');
const loss = ref(false);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const locked = computed(() => saving.value || Boolean(pending.value));
const cents = computed(() => parseProfitCents(amount.value, loss.value));
const rate = computed(() => profitRate(cents.value, record.value?.amountCents));
let sequence = 0;
const active = () => sessionUser.value?.id === props.userId;
onBeforeUnmount(() => { sequence += 1; });

function populate(value) {
  amount.value = value == null ? '' : money(Math.abs(value) / 100);
  loss.value = value < 0;
}

async function load(keepInput = false) {
  const version = ++sequence;
  const previous = record.value;
  loading.value = true;
  error.value = '';
  record.value = null;
  try {
    const result = await dailyProfitApi.read(period.value);
    if (version !== sequence || !active()) return;
    if (result.error) {
      error.value = result.error;
      return;
    }
    record.value = result.data;
    if (keepInput && previous && previous.updatedAt === result.data.updatedAt) return;
    populate(pending.value?.action === 'save' ? Number(pending.value.profit) * 100 : result.data.profitCents);
  } catch {
    if (version === sequence && active()) error.value = '读取全店毛利失败，请重试';
  } finally {
    if (version === sequence) loading.value = false;
  }
}

watch(period, () => load(), { immediate: true });
watch(() => props.refresh, () => {
  const lastDay = today.value;
  today.value = todayPeriod();
  if (locked.value || !active()) return;
  if (period.value === lastDay && lastDay !== today.value) period.value = today.value;
  else load(true);
});

async function submit(action) {
  if (!active() || saving.value || !record.value) return;
  if (!pending.value && action === 'save' && cents.value === null) {
    error.value = '请输入毛利金额，最多两位小数';
    return;
  }
  saving.value = true;
  emit('busy', true);
  try {
    if (action === 'clear' && !pending.value) {
      const confirmed = await dialog.confirm({
        title: '清除全店毛利？',
        msg: period.value + ' 将恢复按逐笔毛利统计。',
        confirmButtonProps: { text: '清除', type: 'danger' }
      }).then(() => true, () => false);
      if (!confirmed || !active()) return;
    }
    const payload = pending.value || {
      action, period: period.value, expectedUpdatedAt: record.value.updatedAt,
      requestId: createReceiptRequestId(),
      ...(action === 'save' ? { profit: money(cents.value / 100) } : {})
    };
    if (!storage.setItem(pendingKey, payload)) {
      error.value = '无法暂存提交，请检查存储空间';
      return;
    }
    pending.value = payload;
    error.value = '';
    const result = await dailyProfitApi.write(payload);
    if (!result.error || (result.status >= 400 && result.status < 500)) {
      storage.removeItem(pendingKey);
      pending.value = null;
    }
    if (!active()) return;
    if (result.error) {
      error.value = result.error;
      if (result.status === 409) record.value = null;
      return;
    }
    record.value = { ...record.value, ...result.data };
    populate(result.data.profitCents);
    toast.success(payload.action === 'clear' ? '已清除全店毛利' : '已保存毛利');
  } catch {
    if (active()) error.value = pending.value ? '' : '提交失败，请重试';
  } finally {
    saving.value = false;
    emit('busy', false);
  }
}
</script>

<template>
  <view class="daily-profit">
    <wd-dialog selector="daily-profit-dialog" />
    <wd-toast selector="daily-profit-toast" />
    <view class="panel">
      <text class="field-label">经营日期</text>
      <receipt-period-picker v-model="period" precision="day" :today="today" :disabled="locked" title="经营日期" />
      <view v-if="loading" class="notice muted">正在读取当日收款…</view>
      <template v-else-if="record">
        <view class="daily-totals">
          <view class="daily-line"><text>全天收款金额</text><text>{{ formatMoney(record.amountCents / 100) }}</text></view>
          <view class="daily-line"><text>已记逐笔毛利</text><text>{{ record.itemProfitCents == null ? '—' : formatMoney(record.itemProfitCents / 100) }}</text></view>
        </view>
        <view class="daily-line">
          <text class="field-label">全店毛利</text>
          <wd-button size="small" variant="text" :disabled="locked" @click="loss = !loss">{{ loss ? '改为盈利' : '记亏损' }}</wd-button>
        </view>
        <wd-input v-model="amount" type="digit" :disabled="locked" placeholder="0.00" custom-class="receipt-input profit-input">
          <template #prefix><text class="currency">{{ loss ? '−¥' : '¥' }}</text></template>
        </wd-input>
        <view class="daily-line daily-rate"><text>毛利率</text><text>{{ rate }}</text></view>
      </template>
      <view v-if="error" class="notice error" role="alert">{{ error }}</view>
      <view v-if="pending && !saving && record" class="notice receipt-hint">上次提交结果待确认，请重试。</view>
    </view>
    <view v-if="record" class="profit-actions" :class="{ paired: record.updatedAt && !pending }">
      <wd-button v-if="record.updatedAt && !pending" type="info" variant="plain" :round="false" :disabled="saving" block @click="submit('clear')">清除</wd-button>
      <wd-button block :round="false" :loading="saving" :disabled="saving" @click="submit('save')">
        {{ pending && !saving ? (pending.action === 'clear' ? '重试清除' : '重试保存') : '保存毛利' }}
      </wd-button>
    </view>
    <wd-button v-else-if="!loading" block variant="soft" :round="false" @click="load()">重新加载</wd-button>
  </view>
</template>

<style scoped lang="scss">
.daily-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
  text:last-child { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
}
.daily-totals {
  display: grid;
  gap: 18rpx;
  margin: 28rpx 0 16rpx;
  padding-bottom: 24rpx;
  border-bottom: 1rpx solid var(--app-border);
}
.daily-profit :deep(.profit-input) {
  --receipt-control-font-size: 20px;
  --wot-input-bg: var(--app-brand-bg-2);
  --wot-input-inner-color: var(--app-text-green);
}
.currency, .daily-rate { color: var(--app-text-green); }
.daily-rate { margin-top: 22rpx; }
.profit-actions { display: grid; gap: 16rpx; }
.profit-actions.paired { grid-template-columns: minmax(0, 1fr) minmax(0, 2.3fr); }
</style>
