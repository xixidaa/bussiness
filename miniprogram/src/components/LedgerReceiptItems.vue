<script setup>
import { onMounted, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import ReceiptItemEditor from './ReceiptItemEditor.vue';
import { receiptItemsApi, sessionUser } from '../services/merchant.js';
import { channelLabel, formatMoney } from '../services/period.js';
import { profitRate } from '../services/receipt-profit.js';

const props = defineProps({ row: { type: Object, required: true } });
const emit = defineEmits(['changed', 'close']);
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
const openedItemId = ref(null);

async function load(offset = 0) {
  const owner = sessionUser.value?.id;
  if (!owner || loading.value) return;
  openedItemId.value = null;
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

function changeItemSwipe(id, state) {
  if (state === 'right') openedItemId.value = id;
  else if (openedItemId.value === id) openedItemId.value = null;
}

function startCheck() {
  if (busy.value) return;
  openedItemId.value = null;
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
  openedItemId.value = null;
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
  openedItemId.value = null;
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
  <view class="items-sheet">
    <view class="items-sheet-head">
      <view class="items-title">
        <text class="items-heading">逐笔明细</text>
        <text class="items-meta muted">{{ row.period }} · {{ channelLabel[row.channel] }}</text>
      </view>
      <wd-button size="small" variant="text" :disabled="busy" @click="emit('close')">关闭</wd-button>
    </view>
    <view class="items-toolbar">
      <text class="items-hint muted">左滑每笔可编辑或撤销</text>
      <wd-button size="small" variant="soft" :disabled="busy" @click="startCheck">核对渠道总额</wd-button>
    </view>
    <scroll-view scroll-y class="items-scroll">
      <view v-for="item in items" :key="item.id" class="item-swipe">
        <wd-swipe-action :disabled="busy" :model-value="openedItemId === item.id ? 'right' : 'close'"
          @update:model-value="changeItemSwipe(item.id, $event)">
          <view class="item-line">
            <view class="item-name">
              <text class="item-amount">{{ formatMoney(item.amountCents / 100) }}</text>
              <text v-if="item.productName" class="item-product">{{ item.productName }}</text>
              <text class="muted item-meta">{{ new Date(item.createdAt).toTimeString().slice(0, 5) }} · {{ item.profitCents === null ? '毛利未填' : '毛利 ' + formatMoney(item.profitCents / 100) + ' · 毛利率 ' + profitRate(item.profitCents, item.amountCents) }}</text>
            </view>
            <wd-icon name="arrow-left" size="26rpx" color="#9aa9a6" />
          </view>
          <template #right>
            <view class="item-actions">
              <view class="item-action edit" role="button" hover-class="pressed" @tap.stop="startEdit(item)">编辑</view>
              <view class="item-action delete" role="button" hover-class="pressed" @tap.stop="undo(item)">撤销</view>
            </view>
          </template>
        </wd-swipe-action>
      </view>
      <view v-if="ready && !items.length && !loading" class="items-empty muted">暂无逐笔明细</view>
      <text v-if="loading && !items.length" class="muted">正在加载…</text>
      <wd-button v-if="hasMore" size="small" variant="text" :loading="loading" :disabled="busy" @click="load(items.length)">加载更多</wd-button>
      <view v-if="error && !checking" class="items-error">
        <text class="error">{{ error }}</text>
        <wd-button v-if="!ready" size="small" variant="text" @click="load(0)">重试</wd-button>
      </view>
    </scroll-view>
    <wd-popup :model-value="checking" position="bottom" root-portal round safe-area-inset-bottom :z-index="960" :close-on-click-modal="false">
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
.items-sheet { display: flex; flex-direction: column; padding: 24rpx 28rpx 24rpx; max-height: 82vh; }
.items-sheet-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12rpx; }
.items-title { display: grid; gap: 4rpx; min-width: 0; }
.items-heading { font-size: 34rpx; font-weight: 700; }
.items-meta { font-size: 23rpx; }
.items-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin: 14rpx 0 8rpx; }
.items-hint { font-size: 22rpx; }
.items-scroll { height: 56vh; max-height: 540px; }
.item-swipe { border-bottom: 1rpx solid #edf2f1; }
.item-line { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; padding: 16rpx 0; }
.item-name { display: grid; gap: 4rpx; min-width: 0; overflow-wrap: anywhere; }
.item-amount { font-size: 30rpx; font-weight: 700; }
.item-product { font-size: 24rpx; color: #33475a; }
.item-meta { font-size: 22rpx; }
.item-actions { display: flex; align-items: stretch; height: 100%; }
.item-action { display: flex; align-items: center; justify-content: center; width: 112rpx; color: #fff; font-size: 24rpx; font-weight: 600; }
.item-action.edit { background: #0f766e; }
.item-action.delete { background: #c63943; }
.item-action.pressed { opacity: .8; }
.items-empty { display: block; padding: 40rpx 0; text-align: center; }
.items-error { padding: 12rpx 0; }
.reconcile-sheet { padding: 28rpx 34rpx; display: grid; gap: 16rpx; }
.items-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; font-weight: 700; }
.item-label { font-weight: 600; }
</style>
