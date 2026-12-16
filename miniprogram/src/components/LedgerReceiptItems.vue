<script setup>
import { onMounted, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import ReceiptItemEditor from './ReceiptItemEditor.vue';
import { receiptItemsApi, sessionUser } from '../services/merchant.js';
import { channelLabel, formatMoney } from '../services/period.js';
import { profitRate } from '../services/receipt-profit.js';

const props = defineProps({ row: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const items = ref([]);
const loading = ref(false);
const busy = ref(false);
const hasMore = ref(false);
const error = ref('');
const ready = ref(false);
const checking = ref(false);
const amount = ref('');
const people = ref('');
const expectedUpdatedAt = ref('');
const pending = shallowRef(null);
const editing = shallowRef(null);

async function load(offset = 0) {
  const owner = sessionUser.value?.id;
  if (!owner || loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const result = await receiptItemsApi.read({ receiptId: props.row.id, offset });
    if (sessionUser.value?.id !== owner) return;
    if (result.error) error.value = result.error;
    else {
      items.value = offset ? [...items.value, ...result.data.items] : result.data.items;
      ready.value = true;
      hasMore.value = result.data.hasMore;
    }
  } finally {
    loading.value = false;
  }
}

function startCheck() {
  if (busy.value) return;
  error.value = '';
  if (!pending.value) {
    expectedUpdatedAt.value = props.row.updatedAt;
    amount.value = String(props.row.amount);
    people.value = String(props.row.people);
  }
  checking.value = true;
}

async function reconcile() {
  const owner = sessionUser.value?.id;
  if (!owner || busy.value) return;
  if (!pending.value && !/^\d+$/.test(String(people.value).trim())) {
    error.value = '请输入该渠道全天笔数';
    return;
  }
  const payload = pending.value || {
    action: 'reconcile', id: props.row.id, expectedUpdatedAt: expectedUpdatedAt.value,
    requestId: createReceiptRequestId(), amount: String(amount.value).trim(), people: Number(people.value)
  };
  pending.value = payload;
  busy.value = true;
  error.value = '';
  try {
    const result = await receiptItemsApi.write(payload);
    if (sessionUser.value?.id !== owner) return;
    if (result.error) {
      error.value = result.error;
      if (result.status >= 400 && result.status < 500) pending.value = null;
      if (result.status === 409) {
        checking.value = false;
        emit('changed');
      }
      return;
    }
    pending.value = null;
    checking.value = false;
    emit('changed');
    uni.showToast({ title: '已核对', icon: 'success' });
  } finally {
    busy.value = false;
  }
}

async function undo(item) {
  const owner = sessionUser.value?.id;
  if (!owner || busy.value) return;
  busy.value = true;
  try {
    const { confirm } = await uni.showModal({
      title: '撤销这笔收款？', content: formatMoney(item.amountCents / 100) + ' 将从当日汇总扣除'
    }).catch(() => ({ confirm: false }));
    if (!confirm || sessionUser.value?.id !== owner) return;
    const result = await receiptItemsApi.undo(item.id);
    if (sessionUser.value?.id !== owner) return;
    if (result.error) {
      error.value = result.error;
      return;
    }
    items.value = items.value.filter((entry) => entry.id !== item.id);
    emit('changed');
    await load();
    uni.showToast({ title: '已撤销', icon: 'none' });
  } finally {
    busy.value = false;
  }
}

function startEdit(item) {
  if (busy.value) return;
  error.value = '';
  editing.value = item;
}

function closeEditor({ resync } = {}) {
  editing.value = null;
  if (resync) {
    emit('changed');
    load();
  }
}

function editFailed(message) {
  editing.value = null;
  emit('changed');
  load();
  uni.showToast({ title: message || '保存失败，请重试', icon: 'none' });
}

async function editSaved(data) {
  const moved = data.channel !== props.row.channel;
  editing.value = null;
  error.value = '';
  emit('changed');
  await load();
  uni.showToast({ title: moved ? `已移至${channelLabel[data.channel]}` : '已保存', icon: moved ? 'none' : 'success' });
}

watch(() => props.row.updatedAt, () => { if (!checking.value) load(); });
onMounted(() => load());
</script>

<template>
  <view class="items-panel">
    <view class="items-head">
      <text>逐笔明细</text>
      <wd-button size="small" variant="soft" :disabled="busy" @click="startCheck">核对渠道总额</wd-button>
    </view>
    <view v-for="item in items" :key="item.id" class="item-line">
      <view class="item-name">
        <text class="item-amount">{{ formatMoney(item.amountCents / 100) }}</text>
        <text v-if="item.productName">{{ item.productName }}</text>
        <text class="muted">{{ new Date(item.createdAt).toTimeString().slice(0, 5) }} · {{ item.profitCents === null ? '毛利未填' : '毛利 ' + formatMoney(item.profitCents / 100) + ' · 毛利率 ' + profitRate(item.profitCents, item.amountCents) }}</text>
      </view>
      <view class="item-actions">
        <wd-button size="small" variant="text" :disabled="busy" @click="startEdit(item)">编辑</wd-button>
        <wd-button size="small" variant="text" :disabled="busy" @click="undo(item)">撤销</wd-button>
      </view>
    </view>
    <text v-if="ready && !items.length && !loading" class="muted">暂无逐笔明细</text>
    <wd-button v-if="hasMore" size="small" variant="text" :loading="loading" :disabled="busy" @click="load(items.length)">加载更多</wd-button>
    <text v-if="loading && !items.length" class="muted">正在加载…</text>
    <view v-if="error && !checking">
      <text class="error">{{ error }}</text>
      <wd-button v-if="!ready" size="small" variant="text" @click="load(0)">重试</wd-button>
    </view>
    <wd-popup :model-value="checking" position="bottom" root-portal round safe-area-inset-bottom :z-index="950" :close-on-click-modal="false">
      <view class="reconcile-sheet">
        <view class="items-head">
          <text>核对渠道总额</text>
          <wd-button size="small" variant="text" :disabled="busy" @click="checking = false">关闭</wd-button>
        </view>
        <text class="muted">{{ row.period }} · {{ channelLabel[row.channel] }} · 包含当天已记明细</text>
        <text class="item-label">该渠道全天金额</text>
        <wd-input type="digit" v-model="amount" :disabled="busy || !!pending" />
        <text class="item-label">该渠道全天笔数</text>
        <wd-input type="number" v-model="people" :disabled="busy || !!pending" />
        <text v-if="error" class="error">{{ error }}</text>
        <wd-button block :loading="busy" :disabled="busy" @click="reconcile">{{ pending ? '重试确认' : '确认渠道总额' }}</wd-button>
      </view>
    </wd-popup>
    <receipt-item-editor v-if="editing" :item="editing" :row="row"
      @close="closeEditor" @saved="editSaved" @failed="editFailed" />
  </view>
</template>

<style scoped>
.items-panel { margin: 0 24rpx; padding: 16rpx 0; border-top: 1px solid #dde8e5; }
.items-head, .item-line { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.items-head { font-weight: 700; }
.item-line { padding: 14rpx 0; border-bottom: 1px solid #edf2f1; }
.item-name { display: grid; gap: 4rpx; min-width: 0; overflow-wrap: anywhere; }
.item-actions { display: flex; align-items: center; flex-shrink: 0; }
.item-actions :deep(.wd-button) { padding: 0 8rpx; }
.item-amount { font-weight: 700; }
.reconcile-sheet { padding: 28rpx 34rpx; display: grid; gap: 16rpx; }
.item-label { font-weight: 600; }
</style>
