<script setup>
import { onUnmounted, ref, shallowRef, watch } from 'vue';
import { createReceiptRequestId } from '../../../shared/receipt-api.js';
import ReceiptItemEditor from './ReceiptItemEditor.vue';
import { receiptItemsApi, sessionUser } from '../services/merchant.js';
import { channelLabel, formatMoney } from '../services/period.js';
import ReceiptItemSummary from './ReceiptItemSummary.vue';
import { useReceiptItemPages } from '../services/use-receipt-item-pages.js';

const props = defineProps({
  row: { type: Object, required: true },
  refreshVersion: { type: Number, default: 0 }
});
const emit = defineEmits(['changed', 'close']);
const { items, loading, hasMore, pageError, reset, reload, loadMore, retry } = useReceiptItemPages(
  receiptItemsApi.read, () => props.row.id, () => sessionUser.value?.id
);
const busy = ref(false);
const error = ref('');
const checking = ref(false);
const amount = ref('');
const people = ref('');
const expectedUpdatedAt = ref('');
const pending = shallowRef(null);
const editing = shallowRef(null);
const openedItemId = ref(null);

function nextPage() {
  if (busy.value || checking.value || editing.value || loading.value || !hasMore.value || pageError.value) return;
  openedItemId.value = null;
  return loadMore();
}

function refreshAfterWrite() {
  openedItemId.value = null;
  emit('changed');
  return reload();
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
        refreshAfterWrite();
      }
      return;
    }
    pending.value = null;
    checking.value = false;
    refreshAfterWrite();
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
    error.value = '';
    refreshAfterWrite();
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

// 阻止弹窗内的滑动继续冒泡到底层页面，避免滚动穿透。
function noop() {}

function closeEditor({ resync } = {}) {
  editing.value = null;
  if (resync) refreshAfterWrite();
}

function editFailed(message) {
  editing.value = null;
  refreshAfterWrite();
  uni.showToast({ title: message || '保存失败，请重试', icon: 'none' });
}

function editSaved(data) {
  const moved = data.channel !== props.row.channel;
  editing.value = null;
  error.value = '';
  refreshAfterWrite();
  uni.showToast({ title: moved ? `已移至${channelLabel[data.channel]}` : '已保存', icon: moved ? 'none' : 'success' });
}

watch([() => props.row.id, () => sessionUser.value?.id, () => props.refreshVersion], () => {
  openedItemId.value = null;
  reload();
}, { immediate: true });
onUnmounted(reset);
</script>

<template>
  <view class="items-sheet">
    <view class="items-sheet-head">
      <view class="items-title">
        <view class="items-heading-row">
          <text class="items-heading">逐笔明细</text>
          <text class="items-channel-tag">{{ channelLabel[row.channel] }}</text>
        </view>
        <text class="items-meta muted">{{ row.period }} · {{ channelLabel[row.channel] }}</text>
      </view>
      <wd-button size="small" variant="text" :disabled="busy" @click="emit('close')">关闭</wd-button>
    </view>
    <view class="items-summary">
      <view class="items-metric">
        <text class="items-metric-label">收款金额</text>
        <text class="items-metric-value">{{ formatMoney(row.amount) }}</text>
      </view>
      <view class="items-metric">
        <text class="items-metric-label">收款笔数</text>
        <text class="items-metric-value">{{ row.people }} 笔</text>
      </view>
      <view class="items-metric">
        <text class="items-metric-label">渠道毛利</text>
        <text class="items-metric-value">{{ row.itemProfitCents == null ? '—' : formatMoney(row.itemProfitCents / 100) }}</text>
      </view>
    </view>
    <view class="items-toolbar">
      <text class="items-hint receipt-hint">左滑每笔可编辑或撤销</text>
      <wd-button size="small" variant="soft" custom-style="border-radius: 16rpx;" :disabled="busy" @click="startCheck">核对渠道总额</wd-button>
    </view>
    <scroll-view scroll-y class="items-scroll" @scrolltolower="nextPage">
      <view v-for="item in items" :key="item.id" class="item-swipe">
        <wd-swipe-action :disabled="busy" :model-value="openedItemId === item.id ? 'right' : 'close'"
          @update:model-value="changeItemSwipe(item.id, $event)">
          <receipt-item-summary :item="item" />
          <template #right>
            <view class="item-actions">
              <view class="item-action edit" role="button" hover-class="pressed" @tap.stop="startEdit(item)">编辑</view>
              <view class="item-action delete" role="button" hover-class="pressed" @tap.stop="undo(item)">撤销</view>
            </view>
          </template>
        </wd-swipe-action>
      </view>
      <view v-if="error && !checking" class="items-error error">{{ error }}</view>
      <view class="items-footer">
        <text v-if="loading" class="muted">正在加载…</text>
        <view v-else-if="pageError" class="items-error">
          <text class="error">{{ pageError }}</text>
          <wd-button size="small" variant="text" :disabled="busy" @click="retry">重试</wd-button>
        </view>
        <template v-else>
          <view v-if="items.length" class="items-progress muted">
            已加载 {{ items.length }}{{ Number(row.people) >= items.length && Number.isFinite(Number(row.people)) ? ' / ' + row.people : '' }} 笔
          </view>
          <wd-button v-if="hasMore" size="small" variant="text" :disabled="busy" @click="nextPage">加载更多</wd-button>
          <text v-else class="muted">{{ items.length ? '已全部加载' : '暂无逐笔明细' }}</text>
        </template>
      </view>
    </scroll-view>
    <wd-popup :model-value="checking" position="bottom" root-portal round safe-area-inset-bottom :z-index="960" :close-on-click-modal="false">
      <view class="reconcile-popup-body" @touchmove.stop.prevent="noop">
      <view class="reconcile-sheet">
        <view class="items-head">
          <text>核对渠道总额</text>
          <wd-button size="small" variant="text" :disabled="busy" @click="checking = false">关闭</wd-button>
        </view>
        <text class="muted">{{ row.period }} · {{ channelLabel[row.channel] }}</text>
        <text class="receipt-hint">包含当天已记明细</text>
        <text class="item-label">该渠道全天金额</text>
        <wd-input type="digit" v-model="amount" :disabled="busy || !!pending" />
        <text class="item-label">该渠道全天笔数</text>
        <wd-input type="number" v-model="people" :disabled="busy || !!pending" />
        <text v-if="error" class="error">{{ error }}</text>
        <wd-button block :loading="busy" :disabled="busy" @click="reconcile">{{ pending ? '重试确认' : '确认渠道总额' }}</wd-button>
      </view>
      </view>
    </wd-popup>
    <receipt-item-editor v-if="editing" :item="editing" :row="row"
      @close="closeEditor" @saved="editSaved" @failed="editFailed" />
  </view>
</template>

<style scoped>
.items-sheet { display: flex; flex-direction: column; padding: 24rpx 28rpx 24rpx; max-height: 82vh; }
.items-sheet-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12rpx; }
.items-title { display: grid; gap: 6rpx; min-width: 0; }
.items-heading-row { display: flex; align-items: center; gap: 16rpx; }
.items-heading { color: var(--app-text); font-size: 36rpx; font-weight: 700; }
.items-channel-tag { padding: 4rpx 16rpx; border-radius: 10rpx; background: var(--app-tint-bg); color: var(--app-text-green); font-size: 26rpx; font-weight: 600; }
.items-meta { font-size: 26rpx; }
.items-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin-top: 18rpx; padding: 18rpx 20rpx; border-radius: 20rpx; background: var(--app-tint-bg); border: 1rpx solid var(--app-tint-border); }
.items-metric { display: flex; flex-direction: column; gap: 6rpx; padding-left: 20rpx; border-left: 1rpx solid var(--app-tint-border); }
.items-metric:first-child { padding-left: 0; border-left: none; }
.items-metric-label { color: var(--app-text-3); font-size: 26rpx; }
.items-metric-value { color: var(--app-text-green); font-size: 30rpx; font-weight: 700; font-variant-numeric: tabular-nums; }
.items-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin: 18rpx 0 8rpx; }
.items-hint { min-width: 0; font-size: 26rpx; font-weight: 600; padding: 8rpx 12rpx; background: var(--app-warn-bg); border-radius: 10rpx; }
.items-scroll { height: 48vh; max-height: 480px; overscroll-behavior: contain; }
.items-scroll :deep(.uni-scroll-view) { overscroll-behavior: contain; }
.item-swipe { border-bottom: 1rpx solid var(--app-border-light); }
.item-actions { display: flex; align-items: stretch; height: 100%; }
.item-action { display: flex; align-items: center; justify-content: center; width: 112rpx; color: var(--app-white); font-size: 28rpx; font-weight: 600; }
.item-action.edit { background: var(--app-brand-btn); }
.item-action.delete { background: var(--app-delete); }
.item-action.pressed { opacity: .8; }
.items-footer { padding: 20rpx 0; font-size: 28rpx; text-align: center; }
.items-progress { margin-bottom: 8rpx; font-size: 26rpx; }
.items-error { padding: 12rpx 0; }
.reconcile-popup-body { display: flex; flex-direction: column; }
.reconcile-sheet { padding: 28rpx 34rpx; display: grid; gap: 16rpx; }
.items-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; color: var(--app-text); font-weight: 700; }
.item-label { font-weight: 600; }
</style>
