<script setup>
import { computed, nextTick, reactive, ref, shallowRef } from 'vue';
import { onHide, onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import { useDialog, useToast } from '@wot-ui/ui';
import LedgerReceiptItems from '../../components/LedgerReceiptItems.vue';
import ReceiptPeriodPicker from '../../components/ReceiptPeriodPicker.vue';
import { filterLedgerRows, ledgerQuery, parseLedgerFilters } from '../../services/ledger.js';
import { getMutationCount, getSessionToken, receiptApi, requireUser, sessionUser } from '../../services/merchant.js';
import { channelLabel, formatMoney, takeLedgerFilter, todayPeriod } from '../../services/period.js';
import { systemTheme } from '../../services/theme.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

const networkMessage = useNetworkRecovery(load);

const today = ref(todayPeriod());
const granularities = [{ value: 'day', payload: '日记录' }, { value: 'month', payload: '月记录' }];
const tagColors = computed(() => systemTheme.value === 'dark'
  ? {
    wechat: { text: '#7fe3a8', background: '#183a2a' },
    alipay: { text: '#8fb6ff', background: '#1b2c4d' },
    cash: { text: '#ffb26b', background: '#3d2a16' },
    other: { text: '#c3a0ff', background: '#2e2347' }
  }
  : {
    wechat: { text: '#17623a', background: '#e2f2e8' },
    alipay: { text: '#1c52ad', background: '#e8efff' },
    cash: { text: '#87490e', background: '#fcefdc' },
    other: { text: '#6433ae', background: '#f1eafe' }
  });
const blankFilters = () => ({ dateMode: 'single', start: '', end: '', remark: '', min: '', max: '' });
const toast = useToast('receipt-ledger-toast');
const dialog = useDialog('receipt-delete-dialog');
const openedId = ref(null);
const detailReceiptId = ref(null);
const detailRefresh = ref(0);
const deleting = ref(false);
let navigating = false;
const granularity = ref('day');
const parentPeriod = ref(today.value.slice(0, 7));
const draft = reactive(blankFilters());
const applied = shallowRef(blankFilters());
const advancedOpen = ref(false);
const filterError = ref('');
const sourceRows = shallowRef(null);
const sourceOwner = ref(null);
const loading = ref(false);
const error = ref('');
const limit = ref(20);
const filters = computed(() => parseLedgerFilters(applied.value));
// 小程序端不提供渠道筛选，台账固定查询全部渠道。
const query = computed(() => {
  const params = ledgerQuery({ granularity: granularity.value, parentPeriod: parentPeriod.value, ...filters.value });
  // 月记录同时展示仅有日记录的渠道月份，派生卡片只读。
  if (granularity.value === 'month') params.includeDerived = 1;
  return params;
});
const isDaily = computed(() => granularity.value === 'day');
const dateModes = computed(() => [
  { value: 'single', payload: isDaily.value ? '指定日期' : '指定月份' },
  { value: 'range', payload: isDaily.value ? '日期区间' : '月份区间' }
]);
const dateScope = computed(() => {
  const { start, end } = filters.value;
  if (start && end) return start === end ? start : `${start} 至 ${end}`;
  if (start) return `${start} 起`;
  return end ? `截至 ${end}` : '';
});
const filterCount = computed(() => {
  const { remark, min, max } = filters.value;
  return [Boolean(dateScope.value), Boolean(remark), min !== null || max !== null].filter(Boolean).length;
});
const filtered = computed(() => sourceRows.value && sourceOwner.value === sessionUser.value?.id
  ? filterLedgerRows(sourceRows.value, filters.value) : null);
const visible = computed(() => filtered.value?.records.slice(0, limit.value));
const detailRow = computed(() => detailReceiptId.value && sourceRows.value
  ? sourceRows.value.find((row) => row.id === detailReceiptId.value && row.hasItems) || null
  : null);
// 月记录有日明细时按日汇总值展示，与合计、看板口径一致。
const recordAmount = (row) => row.effectiveAmount ?? row.amount;
const recordPeople = (row) => row.effectivePeople ?? row.people;
let sequence = 0;
let activeQuery = '';
// 同账号、同查询且没有本地写入时，短时间内复用最近一次成功列表。
const LEDGER_CACHE_TTL = 30_000;
const LEDGER_CACHE_LIMIT = 8;
const ledgerCache = new Map();

function cachedRows(userId, token, queryKey) {
  const cached = ledgerCache.get(userId + '|' + queryKey);
  return cached && cached.token === token && cached.mutation === getMutationCount()
    && Date.now() - cached.at < LEDGER_CACHE_TTL ? cached.rows : null;
}

async function load({ force = false, fromDetail = false } = {}) {
  openedId.value = null;
  const version = ++sequence;
  const params = query.value;
  const queryKey = JSON.stringify(params);
  const token = getSessionToken();
  const mutation = getMutationCount();
  const userId = sessionUser.value?.id;
  if (force && userId) ledgerCache.delete(userId + '|' + queryKey);
  if (activeQuery !== queryKey) sourceRows.value = null;
  activeQuery = queryKey;

  if (!force && userId && token) {
    const rows = cachedRows(userId, token, queryKey);
    if (rows) {
      sourceOwner.value = userId;
      sourceRows.value = rows;
      limit.value = 20;
      error.value = '';
      loading.value = false;
      return;
    }
  }

  loading.value = true;
  error.value = '';
  try {
    const session = await requireUser();
    if (version !== sequence) return;
    if (!session.data) {
      if (session.status !== 401) error.value = session.error;
      return;
    }
    if (token && token !== getSessionToken()) return;

    const result = await receiptApi.list(params);
    if (version !== sequence || sessionUser.value?.id !== session.data.id
      || token !== getSessionToken() || mutation !== getMutationCount()) return;
    if (result.error) error.value = result.error;
    else {
      const previous = detailRow.value;
      sourceOwner.value = session.data.id;
      sourceRows.value = result.data;
      // 逐笔写入时弹层已主动刷新，只有外部刷新导致的版本变动需要再次通知它。
      if (!fromDetail && previous && previous.updatedAt !== detailRow.value?.updatedAt) detailRefresh.value++;
      limit.value = 20;
      const key = session.data.id + '|' + queryKey;
      if (!ledgerCache.has(key) && ledgerCache.size >= LEDGER_CACHE_LIMIT) {
        ledgerCache.delete(ledgerCache.keys().next().value);
      }
      ledgerCache.set(key, { rows: result.data, at: Date.now(), mutation, token });
    }
  } catch (failure) {
    if (version !== sequence) return;
    console.error('加载收款台账失败', failure);
    error.value = '加载台账失败，请重试';
  } finally {
    if (version === sequence) loading.value = false;
  }
}

function applyFilter() {
  openedId.value = null;
  detailReceiptId.value = null;
  limit.value = 20;
  if (activeQuery !== JSON.stringify(query.value) || (!loading.value && (!filtered.value || error.value))) load();
}

function changeGranularity(value) {
  if (value === granularity.value) return;
  const month = today.value.slice(5, 7);
  parentPeriod.value = value === 'day' ? `${parentPeriod.value}-${month}` : parentPeriod.value.slice(0, 4);
  granularity.value = value;
  applied.value = { ...applied.value, start: '', end: '' };
  Object.assign(draft, applied.value);
  filterError.value = '';
  applyFilter();
}

function changePeriod(value) {
  parentPeriod.value = value;
  applyFilter();
}

function toggleAdvanced() {
  if (!advancedOpen.value) Object.assign(draft, applied.value);
  filterError.value = '';
  advancedOpen.value = !advancedOpen.value;
}

function applyAdvanced() {
  const next = parseLedgerFilters(draft);
  if (next.error) {
    filterError.value = next.error;
    return;
  }
  applied.value = { ...draft };
  filterError.value = '';
  advancedOpen.value = false;
  applyFilter();
}

function resetAdvanced() {
  applied.value = blankFilters();
  Object.assign(draft, applied.value);
  filterError.value = '';
  advancedOpen.value = false;
  applyFilter();
}

function changeSwipe(id, state) {
  if (state === 'right') openedId.value = id;
  else if (openedId.value === id) openedId.value = null;
}

function edit({ id, granularity, period, channel }) {
  if (navigating || deleting.value || loading.value) return;
  openedId.value = null;
  navigating = true;
  uni.navigateTo({
    url: `/pages/entry/edit?id=${encodeURIComponent(id)}&granularity=${granularity}&period=${period}&channel=${channel}`,
    fail: () => {
      navigating = false;
      toast.error('打开编辑失败，请重试');
    }
  });
}

async function removeReceipt(row) {
  const owner = sourceOwner.value;
  if (navigating || deleting.value || loading.value || !owner || owner !== sessionUser.value?.id) return;
  openedId.value = null;
  deleting.value = true;
  try {
    const confirmed = await dialog.confirm({
      title: '确认删除这条收款记录？',
      msg: `${row.period} · ${channelLabel[row.channel]} · ${formatMoney(row.amount)}\n删除后无法恢复。`,
      confirmButtonProps: { text: '删除', type: 'danger' }
    }).then(() => true, () => false);
    if (!confirmed || sessionUser.value?.id !== owner) return;
    const result = await receiptApi.remove(row.id);
    if (sessionUser.value?.id !== owner) return;
    if (result.error) {
      toast.error(result.error);
      if (result.status === 404) await load({ force: true });
      return;
    }
    toast.success('已删除');
    await load({ force: true });
  } finally {
    deleting.value = false;
  }
}

function openReports() {
  openedId.value = null;
  uni.navigateTo({ url: '/pages/reports/index' });
}

function openDetail(row) {
  openedId.value = null;
  detailReceiptId.value = row.id;
}

function closeDetail() {
  detailReceiptId.value = null;
}

// 阻止弹窗内的滑动继续冒泡到底层页面，避免滚动穿透。
function noop() {}

function handleDetailVisibility(value) {
  if (!value) closeDetail();
}

onHide(() => { openedId.value = null; detailReceiptId.value = null; });
onShow(() => {
  navigating = false;
  today.value = todayPeriod();
  const filter = takeLedgerFilter();
  if (filter) {
    granularity.value = filter.granularity;
    parentPeriod.value = filter.parentPeriod;
    applied.value = { ...blankFilters(), start: filter.period || '' };
    Object.assign(draft, applied.value);
    detailReceiptId.value = filter.receiptId || null;
    advancedOpen.value = false;
    sourceRows.value = null;
    if (filter.saved) nextTick(() => {
      if (sessionUser.value) toast.success('已保存');
    });
  }
  load();
});
onPullDownRefresh(async () => {
  try { await load({ force: true }); }
  finally { uni.stopPullDownRefresh(); }
});
</script>

<template>
  <view class="screen ledger">
    <view v-if="networkMessage" class="receipt-hint receipt-hint-box" role="status">{{ networkMessage }}</view>
    <wd-toast selector="receipt-ledger-toast" />
    <wd-dialog selector="receipt-delete-dialog" />
    <wd-card custom-class="wot-panel">
      <view class="filter-heading">
        <wd-segmented custom-class="receipt-segmented" :options="granularities" :value="granularity" @change="changeGranularity($event.value)">
          <template #label="{ option }">{{ option.payload }}</template>
        </wd-segmented>
        <wd-button custom-class="filter-toggle" :variant="advancedOpen || filterCount ? 'base' : 'soft'" :round="false" @click="toggleAdvanced">
          {{ advancedOpen ? '收起筛选' : filterCount ? `筛选 ${filterCount}` : '筛选' }}
        </wd-button>
      </view>
      <view class="filter-controls receipt-control-grid">
        <receipt-period-picker v-if="!dateScope" :model-value="parentPeriod" :precision="isDaily ? 'month' : 'year'"
          :today="today" :title="isDaily ? '选择月份' : '选择年份'" @update:model-value="changePeriod" />
        <text v-else class="date-scope">{{ dateScope }}</text>
        <wd-button custom-class="history-button" variant="soft" :round="false" block @click="openReports">历史概览</wd-button>
      </view>
      <view v-if="advancedOpen" class="advanced-filters">
        <wd-segmented custom-class="receipt-segmented" :options="dateModes" :value="draft.dateMode" @change="draft.dateMode = $event.value">
          <template #label="{ option }">{{ option.payload }}</template>
        </wd-segmented>
        <view v-if="draft.dateMode === 'single'">
          <receipt-period-picker v-model="draft.start" :precision="granularity" :today="today"
            :title="isDaily ? '选择指定日期' : '选择指定月份'" />
        </view>
        <view v-else class="receipt-control-grid">
          <view>
            <text class="field-label">{{ isDaily ? '开始日期' : '开始月份' }}</text>
            <receipt-period-picker v-model="draft.start" :precision="granularity" :today="today" title="选择起始时间" />
          </view>
          <view>
            <text class="field-label">{{ isDaily ? '结束日期' : '结束月份' }}</text>
            <receipt-period-picker v-model="draft.end" :precision="granularity" :today="today" title="选择结束时间" />
          </view>
        </view>
        <view>
          <text class="field-label">备注关键词</text>
          <wd-input v-model="draft.remark" custom-class="receipt-input" placeholder="搜索备注" confirm-type="search"
            :maxlength="200" @confirm="applyAdvanced" />
        </view>
        <view>
          <text class="field-label">金额范围</text>
          <view class="receipt-control-grid">
            <wd-input v-model="draft.min" type="digit" custom-class="receipt-input" placeholder="最低金额" />
            <wd-input v-model="draft.max" type="digit" custom-class="receipt-input" placeholder="最高金额" />
          </view>
        </view>
        <text v-if="filterError" class="error">{{ filterError }}</text>
        <view class="actions">
          <wd-button variant="soft" :round="false" block @click="resetAdvanced">重置</wd-button>
          <wd-button :round="false" block @click="applyAdvanced">应用筛选</wd-button>
        </view>
      </view>
    </wd-card>
    <wd-card v-if="error" custom-class="wot-panel">
      <view class="error notice">{{ error }}</view>
      <wd-button variant="soft" :round="false" block :disabled="loading" @click="load({ force: true })">重试</wd-button>
    </wd-card>
    <view v-if="loading" class="loading-notice muted notice">
      <wd-loading size="16" /><text>正在加载台账…</text>
    </view>
    <template v-if="filtered && !error">
      <view class="panel filter-totals">
        <view class="record-heading">
          <text class="record-label">筛选合计</text>
          <text class="muted">{{ filtered.records.length }} 条记录</text>
        </view>
        <view class="filter-metrics">
          <view><text class="muted">收款金额</text><text class="filter-metric amount">{{ formatMoney(filtered.amount) }}</text></view>
          <view><text class="muted">收款笔数</text><text class="filter-metric">{{ filtered.people }} 笔</text></view>
        </view>
      </view>
      <view v-if="!visible.length && !loading" class="panel muted">当前筛选范围暂无收款记录</view>
      <view v-for="row in visible" :key="row.id" class="record">
        <wd-swipe-action :disabled="!!row.hasItems || row.derivedFrom === 'day'" :model-value="openedId === row.id ? 'right' : 'close'"
          @update:model-value="changeSwipe(row.id, $event)">
          <view class="record-body">
            <view class="record-summary">
              <view class="record-info">
                <view class="record-identity">
                  <text class="record-label">{{ row.period }}</text>
                  <wd-tag size="small" :round="false" :color="tagColors[row.channel].text"
                    :bg-color="tagColors[row.channel].background">{{ channelLabel[row.channel] }}</wd-tag>
                </view>
                <view class="record-details muted">收款笔数 {{ recordPeople(row) }} 笔</view>
                <view v-if="row.itemProfitCents !== undefined" class="record-details muted">
                  渠道毛利 <text class="record-profit">{{ row.itemProfitCents === null ? '—' : formatMoney(row.itemProfitCents / 100) }}</text>
                </view>
              </view>
              <text class="amount" :class="{ 'amount-long': recordAmount(row) >= 100000, 'amount-extra-long': recordAmount(row) >= 10000000 }">
                {{ formatMoney(recordAmount(row)) }}
              </text>
            </view>
            <view v-if="row.isOverridden || row.derivedFrom === 'day'" class="receipt-hint">该月统计按日明细汇总</view>
            <view v-if="row.remark" class="remark">{{ row.remark }}</view>
          </view>
          <template v-if="!row.hasItems && row.derivedFrom !== 'day'" #right>
            <view class="record-actions">
              <view class="record-action edit" role="button" hover-class="pressed" @tap.stop="edit(row)">编辑</view>
              <view class="record-action delete" role="button" hover-class="pressed" @tap.stop="removeReceipt(row)">删除</view>
            </view>
          </template>
        </wd-swipe-action>
        <view v-if="row.hasItems" class="record-expand" role="button"
          hover-class="pressed" @tap="openDetail(row)">
          <text>逐笔明细与核对</text>
          <wd-icon name="arrow-right" size="30rpx" />
        </view>
      </view>
      <wd-button v-if="visible.length < filtered.records.length" variant="soft" :round="false" block @click="limit += 20">加载更多</wd-button>
    </template>
    <wd-popup :model-value="!!detailRow" position="bottom" root-portal round safe-area-inset-bottom :z-index="940"
      :close-on-click-modal="true" @update:model-value="handleDetailVisibility">
      <view class="detail-popup-body" @touchmove.stop.prevent="noop">
        <ledger-receipt-items v-if="detailRow" :row="detailRow" :refresh-version="detailRefresh"
          @changed="load({ force: true, fromDetail: true })" @close="closeDetail" />
      </view>
    </wd-popup>
  </view>
</template>

<style scoped lang="scss">
.detail-popup-body { display: flex; flex-direction: column; }
.ledger {
  .filter-heading {
    display: grid;
    grid-template-columns: minmax(0, 1fr) max-content;
    align-items: center;
    gap: var(--receipt-control-gap);

    :deep(.filter-toggle) {
      width: calc(4em + 2 * var(--receipt-control-padding));
      min-height: var(--receipt-control-height);
      padding: 0 var(--receipt-control-padding);
      font-size: var(--receipt-control-font-size);
      --wot-button-radius-main: var(--receipt-control-radius);
    }
  }
  .filter-controls {
    margin-top: var(--receipt-control-gap);
    align-items: center;

    :deep(.history-button) {
      min-height: var(--receipt-control-height);
      padding: 0 12rpx;
      font-size: var(--receipt-control-font-size);
      --wot-button-radius-main: var(--receipt-control-radius);
    }
  }
  .date-scope {
    display: block;
    color: var(--app-text-green);
    font-size: 25rpx;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .advanced-filters {
    display: flex;
    flex-direction: column;
    gap: 16rpx;
    margin-top: 20rpx;
    padding-top: 20rpx;
    border-top: 1rpx solid var(--app-border);
  }
  .filter-totals {
    background: var(--app-tint-bg);
    border-color: var(--app-tint-border);
    font-size: 25rpx;
  }
  .filter-metrics {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12rpx;
    margin-top: 14rpx;
  }
  .filter-metric {
    display: block;
    margin-top: 4rpx;
    font-size: 33rpx;
    font-weight: 700;
    text-align: left;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .record {
    margin-bottom: 20rpx;
    overflow: hidden;
    border: 1rpx solid var(--app-border);
    border-radius: var(--wot-card-radius);
    background: var(--wot-card-bg);
  }
  .record-body { padding: var(--receipt-panel-padding); line-height: 1.5; }
  .record-summary, .record-expand, .record-heading { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; }
  .record-info { min-width: 0; }
  .record-identity { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx 12rpx; }
  .record-expand {
    margin: 0 var(--receipt-panel-padding);
    border-top: 1rpx solid var(--app-border);
    min-height: 44px;
    color: var(--app-link);
    font-size: 27rpx;
    &.pressed { opacity: .75; }
  }
  .record-label { font-weight: 600; white-space: nowrap; }
  .record-details { margin-top: 10rpx; }
  .record-profit { color: var(--app-text-2); font-variant-numeric: tabular-nums; }
  .amount { font-weight: 700; color: var(--app-text-green); }
  .record-summary .amount {
    flex-shrink: 0;
    max-width: 62%;
    font-size: 42rpx;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    text-align: right;
    overflow-wrap: anywhere;
    &.amount-long { font-size: 36rpx; }
    &.amount-extra-long { font-size: 30rpx; }
  }
  .remark { margin-top: 12rpx; overflow-wrap: anywhere; }
  .record-actions { display: flex; align-items: stretch; height: 100%; }
  .record-action {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 136rpx;
    color: var(--app-white);
    font-weight: 600;

    &.edit { background: var(--app-brand-btn); }
    &.delete { background: var(--app-delete); }
    &.pressed { opacity: .8; }
  }
}
</style>
