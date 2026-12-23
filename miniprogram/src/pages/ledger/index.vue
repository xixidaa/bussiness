<script setup>
import { computed, nextTick, reactive, ref, shallowRef } from 'vue';
import { onHide, onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import { useDialog, useToast } from '@wot-ui/ui';
import LedgerReceiptItems from '../../components/LedgerReceiptItems.vue';
import ReceiptPeriodPicker from '../../components/ReceiptPeriodPicker.vue';
import {
  ALL_CHANNEL_VALUES, buildMonthCalendar, filterLedgerRows, groupDayRecords, ledgerQuery,
  parseLedgerFilters, quickRangeDates, requiredMonthScopes, shiftMonth, sumLedgerRows
} from '../../services/ledger.js';
import { getMutationCount, getSessionToken, receiptApi, requireUser, sessionUser } from '../../services/merchant.js';
import { channelLabel, formatMoney, takeLedgerFilter, todayPeriod } from '../../services/period.js';
import { systemTheme } from '../../services/theme.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

const networkMessage = useNetworkRecovery(load);

const today = ref(todayPeriod());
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
const calPalette = computed(() => systemTheme.value === 'dark'
  ? ['#1d2a31', '#1d3b36', '#254c45', '#2f6258', '#3d8b7b', '#3fc4b2']
  : ['#f3f6f5', '#e4f2ed', '#cde7dc', '#a8d8c6', '#76c2aa', '#3d9c8b']);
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
const viewMode = ref('list');
const selectedChannels = ref([...ALL_CHANNEL_VALUES]);
const quickRange = ref('month');
const draft = reactive(blankFilters());
const applied = shallowRef(blankFilters());
const filterSheetOpen = ref(false);
const filterError = ref('');
const sourceRows = shallowRef(null);
const sourceOwner = ref(null);
const loading = ref(false);
const error = ref('');
const limit = ref(20);
const periodPicker = ref(null);
const selectedDate = ref('');
const expandedDays = reactive({});
const filters = computed(() => parseLedgerFilters(applied.value));
// 网络查询固定查全部渠道，渠道多选在前端过滤，共享同一份列表缓存。
const query = computed(() => {
  const params = ledgerQuery({ granularity: granularity.value, parentPeriod: parentPeriod.value, ...filters.value });
  if (granularity.value === 'month') params.includeDerived = 1;
  return params;
});
// 跨月区间按月度 parentPeriod 拆分查询，避免后端无 parentPeriod 时返回全部历史。
const requestQueries = computed(() => {
  const { start, end } = filters.value;
  if (granularity.value === 'day' && start && end && start.slice(0, 7) !== end.slice(0, 7)) {
    return requiredMonthScopes(start, end).map((month) => ({ granularity: 'day', parentPeriod: month }));
  }
  return [query.value];
});
const requestKey = computed(() => requestQueries.value.length === 1
  ? JSON.stringify(requestQueries.value[0]) : JSON.stringify(requestQueries.value));
const isDaily = computed(() => granularity.value === 'day');
const quickOptions = [
  { value: 'today', label: '今天' },
  { value: 'yesterday', label: '昨天' },
  { value: '7d', label: '近7天' },
  { value: 'month', label: '本月' }
];
const channelOptions = computed(() => ALL_CHANNEL_VALUES.map((value) => ({ value, label: channelLabel[value] })));
const modeOptions = computed(() => isDaily.value
  ? [{ value: 'single', label: '指定日期' }, { value: 'range', label: '日期区间' }]
  : [{ value: 'single', label: '指定月份' }, { value: 'range', label: '月份区间' }]);
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const allSelected = computed(() => selectedChannels.value.length === ALL_CHANNEL_VALUES.length);
const selectedChannelText = computed(() => selectedChannels.value.map((ch) => channelLabel[ch]).join('、'));
const hiddenChannelNames = computed(() => ALL_CHANNEL_VALUES.filter((ch) => !selectedChannels.value.includes(ch)).map((ch) => channelLabel[ch]).join('、'));
const dateScope = computed(() => {
  const { start, end } = filters.value;
  if (start && end) return start === end ? start : `${start} 至 ${end}`;
  if (start) return `${start} 起`;
  return end ? `截至 ${end}` : '';
});
const dateFilterActive = computed(() => Boolean(dateScope.value));
const filterCount = computed(() => [
  dateFilterActive.value, Boolean(filters.value.remark), filters.value.min !== null || filters.value.max !== null, !allSelected.value
].filter(Boolean).length);
const baseFiltered = computed(() => sourceRows.value && sourceOwner.value === sessionUser.value?.id
  ? filterLedgerRows(sourceRows.value, filters.value) : null);
const filtered = computed(() => baseFiltered.value
  ? filterLedgerRows(baseFiltered.value.records, {
    start: '', end: '', remark: '', min: null, max: null, channels: selectedChannels.value
  }) : null);
const visibleMonthRecords = computed(() => filtered.value ? filtered.value.records.slice(0, limit.value) : []);
const dayGroups = computed(() => isDaily.value && filtered.value ? groupDayRecords(filtered.value.records) : []);
const visibleDayGroups = computed(() => dayGroups.value.slice(0, limit.value));
const defaultExpandedDay = computed(() => dayGroups.value[0]?.period || '');
const dayAmountMap = computed(() => Object.fromEntries(dayGroups.value.map((group) => [group.period, group.amount])));
const calendarData = computed(() => buildMonthCalendar(parentPeriod.value, dayAmountMap.value, today.value));
const calendarMonthTotal = computed(() => sumLedgerRows(
  dayGroups.value.filter((group) => group.period.startsWith(parentPeriod.value)).flatMap((group) => group.rows)
).amount);
const selectedDayGroup = computed(() => dayGroups.value.find((group) => group.period === selectedDate.value) || null);
const selectedDayHidden = computed(() => sumLedgerRows((baseFiltered.value?.records || []).filter(
  (row) => row.period === selectedDate.value && !selectedChannels.value.includes(row.channel)
)));
const selectedDayTitle = computed(() => {
  if (!selectedDate.value) return '未选择日期';
  const [year, month, day] = selectedDate.value.split('-').map(Number);
  const week = `周${'日一二三四五六'[new Date(year, month - 1, day).getDay()]}`;
  return `${month}月${day}日 · ${week}`;
});
const stepperLabel = computed(() => isDaily.value
  ? `${parentPeriod.value.slice(0, 4)}年${parentPeriod.value.slice(5, 7)}月` : `${parentPeriod.value}年`);
const periodPrecision = computed(() => isDaily.value ? 'month' : 'year');
const periodTitle = computed(() => isDaily.value ? '选择月份' : '选择年份');
const canPrevPeriod = computed(() => parentPeriod.value > (isDaily.value ? '2020-01' : '2020'));
const canNextPeriod = computed(() => parentPeriod.value < (isDaily.value ? today.value.slice(0, 7) : today.value.slice(0, 4)));
const detailRow = computed(() => detailReceiptId.value && sourceRows.value
  ? sourceRows.value.find((row) => row.id === detailReceiptId.value && row.hasItems) || null
  : null);
const recordAmount = (row) => row.effectiveAmount ?? row.amount;
const recordPeople = (row) => row.effectivePeople ?? row.people;
let sequence = 0;
let activeQuery = '';
const LEDGER_CACHE_TTL = 30_000;
const LEDGER_CACHE_LIMIT = 8;
const ledgerCache = new Map();

function cachedRows(userId, token, queryKey) {
  const cached = ledgerCache.get(userId + '|' + queryKey);
  return cached && cached.token === token && cached.mutation === getMutationCount()
    && Date.now() - cached.at < LEDGER_CACHE_TTL ? cached.rows : null;
}

function storeRows(rows, userId, key, fromDetail, token, mutation) {
  const previous = detailRow.value;
  sourceOwner.value = userId;
  sourceRows.value = rows;
  if (!fromDetail && previous && previous.updatedAt !== detailRow.value?.updatedAt) detailRefresh.value++;
  limit.value = 20;
  if (!ledgerCache.has(key) && ledgerCache.size >= LEDGER_CACHE_LIMIT) {
    ledgerCache.delete(ledgerCache.keys().next().value);
  }
  ledgerCache.set(key, { rows, at: Date.now(), mutation, token });
  ensureSelectedDate();
}

async function load({ force = false, fromDetail = false } = {}) {
  openedId.value = null;
  const version = ++sequence;
  const paramsList = requestQueries.value;
  const queryKey = requestKey.value;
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
      ensureSelectedDate();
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

    if (paramsList.length === 1) {
      const result = await receiptApi.list(paramsList[0]);
      if (version !== sequence || sessionUser.value?.id !== session.data.id
        || token !== getSessionToken() || mutation !== getMutationCount()) return;
      if (result.error) error.value = result.error;
      else storeRows(result.data, session.data.id, userId + '|' + queryKey, fromDetail, token, mutation);
    } else {
      const results = await Promise.all(paramsList.map((params) => receiptApi.list(params)));
      if (version !== sequence || sessionUser.value?.id !== session.data.id
        || token !== getSessionToken() || mutation !== getMutationCount()) return;
      const failed = results.find((item) => item.error);
      if (failed) error.value = failed.error;
      else storeRows(results.flatMap((item) => item.data || []), session.data.id, userId + '|' + queryKey, fromDetail, token, mutation);
    }
  } catch (failure) {
    if (version !== sequence) return;
    console.error('加载收款台账失败', failure);
    error.value = '加载台账失败，请重试';
  } finally {
    if (version === sequence) loading.value = false;
  }
}

function clearExpanded() {
  for (const key of Object.keys(expandedDays)) delete expandedDays[key];
}

function resetSelectedDate() {
  const start = applied.value.start;
  if (start && applied.value.end === start) selectedDate.value = start;
  else if (dayGroups.value[0]?.period) selectedDate.value = dayGroups.value[0].period;
  else selectedDate.value = today.value.slice(0, 7) === parentPeriod.value ? today.value : `${parentPeriod.value}-01`;
}

function ensureSelectedDate() {
  if (selectedDate.value && selectedDate.value === applied.value.start && applied.value.start === applied.value.end) return;
  if (!selectedDayGroup.value) resetSelectedDate();
}

function applyFilter() {
  openedId.value = null;
  detailReceiptId.value = null;
  limit.value = 20;
  ensureSelectedDate();
  if (activeQuery !== requestKey.value || (!loading.value && (!filtered.value || error.value))) load();
}

function changeGranularity(value) {
  if (value === granularity.value) return;
  const month = today.value.slice(5, 7);
  parentPeriod.value = value === 'day' ? `${parentPeriod.value}-${month}` : parentPeriod.value.slice(0, 4);
  granularity.value = value;
  quickRange.value = 'month';
  applied.value = { ...applied.value, start: '', end: '' };
  Object.assign(draft, applied.value);
  filterError.value = '';
  filterSheetOpen.value = false;
  selectedDate.value = '';
  clearExpanded();
  applyFilter();
}

function changePeriod(value) {
  parentPeriod.value = value;
  quickRange.value = 'month';
  applied.value = { ...applied.value, start: '', end: '' };
  Object.assign(draft, applied.value);
  selectedDate.value = '';
  clearExpanded();
  applyFilter();
}

function openPeriodPicker() {
  periodPicker.value?.open();
}

function stepPeriod(delta) {
  if (delta < 0 && !canPrevPeriod.value) return;
  if (delta > 0 && !canNextPeriod.value) return;
  const next = isDaily.value ? shiftMonth(parentPeriod.value, delta) : String(Number(parentPeriod.value) + delta);
  changePeriod(next);
}

function applyQuickRange(key) {
  quickRange.value = key;
  const range = quickRangeDates(key, today.value);
  applied.value = { ...applied.value, ...range };
  Object.assign(draft, applied.value);
  if (range.end && isDaily.value) parentPeriod.value = range.end.slice(0, 7);
  filterError.value = '';
  selectedDate.value = '';
  clearExpanded();
  applyFilter();
}

function channelChipStyle(channel) {
  const palette = tagColors.value[channel];
  return {
    backgroundColor: palette.background,
    color: palette.text,
    borderColor: palette.text
  };
}

function toggleChannel(value) {
  const index = selectedChannels.value.indexOf(value);
  if (index >= 0) {
    if (selectedChannels.value.length <= 1) {
      uni.showToast({ title: '至少保留一个收款渠道', icon: 'none' });
      return;
    }
    selectedChannels.value = selectedChannels.value.filter((item) => item !== value);
  } else {
    selectedChannels.value = ALL_CHANNEL_VALUES.filter((item) => item === value || selectedChannels.value.includes(item));
  }
}

function selectAllChannels() {
  selectedChannels.value = [...ALL_CHANNEL_VALUES];
}

function isDayExpanded(period) {
  return Object.prototype.hasOwnProperty.call(expandedDays, period) ? expandedDays[period] : period === defaultExpandedDay.value;
}

function toggleDay(period) {
  expandedDays[period] = !isDayExpanded(period);
}

function setViewMode(mode) {
  viewMode.value = mode;
  if (mode === 'calendar') ensureSelectedDate();
}

function selectCalendarDay(cell) {
  if (!cell.inMonth || cell.future) return;
  selectedDate.value = cell.period;
}

function channelMetaText(row) {
  const profit = row.itemProfitCents === undefined || row.itemProfitCents === null ? '' : ` · 毛利 ${formatMoney(row.itemProfitCents / 100)}`;
  return `收款 ${recordPeople(row)} 笔${profit}`;
}

function openFilterSheet() {
  Object.assign(draft, applied.value);
  filterError.value = '';
  filterSheetOpen.value = true;
}

function closeFilterSheet() {
  filterSheetOpen.value = false;
}

function handleFilterSheetVisibility(value) {
  if (!value) filterSheetOpen.value = false;
}

function setDraftDateMode(value) {
  draft.dateMode = value;
}

function clearDraftDates() {
  draft.start = '';
  draft.end = '';
}

function applyAdvanced() {
  const next = parseLedgerFilters(draft);
  if (next.error) {
    filterError.value = next.error;
    return;
  }
  const scopeStart = draft.start;
  const scopeEnd = draft.dateMode === 'single' ? draft.start : (draft.end || draft.start);
  const months = scopeStart ? requiredMonthScopes(scopeStart, scopeEnd) : [];
  if (months.length > 12) {
    filterError.value = '单次日期区间最多覆盖 12 个月';
    return;
  }
  applied.value = { ...draft };
  Object.assign(draft, applied.value);
  quickRange.value = next.start || next.end ? 'custom' : 'month';
  if (scopeStart) parentPeriod.value = isDaily.value ? scopeStart.slice(0, 7) : scopeStart.slice(0, 4);
  filterError.value = '';
  filterSheetOpen.value = false;
  selectedDate.value = '';
  clearExpanded();
  applyFilter();
}

function resetFilterFields() {
  applied.value = blankFilters();
  Object.assign(draft, applied.value);
  quickRange.value = 'month';
  filterError.value = '';
  filterSheetOpen.value = false;
  selectedDate.value = '';
  clearExpanded();
  applyFilter();
}

function clearAllFilters() {
  selectedChannels.value = [...ALL_CHANNEL_VALUES];
  resetFilterFields();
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
    selectedChannels.value = [...ALL_CHANNEL_VALUES];
    viewMode.value = 'list';
    const nextFilters = { ...blankFilters(), start: filter.period || '' };
    applied.value = nextFilters;
    Object.assign(draft, nextFilters);
    quickRange.value = filter.period ? 'custom' : 'month';
    detailReceiptId.value = filter.receiptId || null;
    filterSheetOpen.value = false;
    filterError.value = '';
    selectedDate.value = filter.period || '';
    clearExpanded();
    sourceRows.value = null;
    if (filter.saved) nextTick(() => {
      if (sessionUser.value) toast.success('已保存');
    });
  }
  ensureSelectedDate();
  load();
});
onPullDownRefresh(async () => {
  try { await load({ force: true }); }
  finally { uni.stopPullDownRefresh(); }
});
</script>

<template>
  <view class="screen ledger-c">
    <view v-if="networkMessage" class="receipt-hint receipt-hint-box" role="status">{{ networkMessage }}</view>
    <wd-toast selector="receipt-ledger-toast" />
    <wd-dialog selector="receipt-delete-dialog" />

    <!-- 顶部筛选与视图控制（方案 C） -->
    <view class="filter-top">
      <view class="topbar">
        <view class="ctabs">
          <text class="ctab" :class="{ active: isDaily }" @tap="changeGranularity('day')">日记录</text>
          <text class="ctab" :class="{ active: !isDaily }" @tap="changeGranularity('month')">月记录</text>
        </view>
        <view class="tools">
          <view class="history-link" role="button" @tap="openReports">
            <wd-icon name="history" size="26rpx" color="var(--app-text-muted-2)" />
            <text>历史概览</text>
          </view>
          <view class="filter-trigger" :class="{ active: filterCount || filterSheetOpen }" role="button" @tap="openFilterSheet">
            <wd-icon name="filter" size="26rpx" color="var(--app-brand)" />
            <text>筛选</text>
            <text v-if="filterCount" class="f-badge">{{ filterCount }}</text>
          </view>
        </view>
      </view>

      <view class="row2">
        <view class="stepper">
          <view class="step-arrow" :class="{ disabled: !canPrevPeriod }" role="button" @tap="stepPeriod(-1)">
            <wd-icon name="left" size="28rpx" />
          </view>
          <view class="step-label" role="button" @tap="openPeriodPicker">
            <text>{{ stepperLabel }}</text>
            <wd-icon name="down" size="20rpx" color="var(--app-text-muted)" />
          </view>
          <view class="step-arrow" :class="{ disabled: !canNextPeriod }" role="button" @tap="stepPeriod(1)">
            <wd-icon name="right" size="28rpx" />
          </view>
        </view>
        <view v-if="isDaily" class="view-switch">
          <view class="vs-item" :class="{ on: viewMode === 'list' }" role="button" @tap="setViewMode('list')">
            <wd-icon name="unordered-list" size="24rpx" />
            <text>列表</text>
          </view>
          <view class="vs-item" :class="{ on: viewMode === 'calendar' }" role="button" @tap="setViewMode('calendar')">
            <wd-icon name="calendar-line" size="24rpx" />
            <text>日历</text>
          </view>
        </view>
      </view>
      <view class="hidden-picker">
        <receipt-period-picker ref="periodPicker" :model-value="parentPeriod" :precision="periodPrecision"
          :today="today" :title="periodTitle" :trigger="false" @update:model-value="changePeriod" />
      </view>

      <view v-if="isDaily" class="quick-row">
        <text class="q-lbl">日期</text>
        <view class="quick-chips">
          <view v-for="option in quickOptions" :key="option.value" class="q-tag" :class="{ on: quickRange === option.value }"
            role="button" @tap="applyQuickRange(option.value)">
            <text v-if="quickRange === option.value">✓ </text><text>{{ option.label }}</text>
          </view>
        </view>
        <text v-if="filterCount" class="clear-link" role="button" @tap="clearAllFilters">清除</text>
      </view>

      <view class="ch-head">
        <text class="q-lbl">渠道</text>
        <view class="ch-head-links">
          <text v-if="!isDaily && filterCount" class="link-btn muted-link" role="button" @tap="clearAllFilters">清除</text>
          <text v-if="!allSelected" class="link-btn" role="button" @tap="selectAllChannels">全选</text>
          <text v-else class="default-hint">已全选</text>
        </view>
      </view>
      <view class="ch-grid">
        <view v-for="option in channelOptions" :key="option.value" class="m-chip"
          :class="{ on: selectedChannels.includes(option.value) }"
          :style="selectedChannels.includes(option.value) ? channelChipStyle(option.value) : {}"
          role="button" @tap="toggleChannel(option.value)">
          <text class="sq">{{ selectedChannels.includes(option.value) ? '✓' : '' }}</text>
          <text>{{ option.label }}</text>
        </view>
      </view>

      <view v-if="filtered" class="sum-bar">
        <view class="sum-main">
          <text class="sum-label">筛选合计</text>
          <text class="sum-amount">{{ formatMoney(filtered.amount) }}</text>
        </view>
        <text class="sum-side">{{ filtered.people }} 笔 · {{ filtered.records.length }} 条</text>
      </view>
      <view v-if="!allSelected" class="filter-note">
        <text>当前显示：{{ selectedChannelText }}</text>
        <text class="link-btn" role="button" @tap="selectAllChannels">显示全部 ›</text>
      </view>
    </view>

    <!-- 错误与加载提示 -->
    <view v-if="error" class="panel">
      <view class="error notice">{{ error }}</view>
      <wd-button variant="soft" :round="false" block :disabled="loading" @click="load({ force: true })">重试</wd-button>
    </view>
    <view v-if="loading" class="loading-notice muted notice">
      <wd-loading size="16" /><text>正在加载台账…</text>
    </view>

    <!-- 日记录：按天列表视图 -->
    <template v-if="filtered && !error && isDaily && viewMode === 'list'">
      <view class="list-sec-head">
        <text class="sec-title">按天查看</text>
        <text class="sec-sub">点击日期展开当天渠道</text>
      </view>
      <view v-if="!visibleDayGroups.length && !loading" class="panel muted">当前筛选范围暂无收款记录</view>
      <view v-for="group in visibleDayGroups" :key="group.period" class="day-card" :class="{ open: isDayExpanded(group.period) }">
        <view class="day-head" role="button" @tap="toggleDay(group.period)">
          <view class="day-head-top">
            <view class="day-date"><text>{{ group.label }}</text><text class="day-week">{{ group.weekday }}</text></view>
            <view class="day-total">
              <text>{{ formatMoney(group.amount) }}</text>
              <wd-icon :name="isDayExpanded(group.period) ? 'up' : 'down'" size="24rpx" color="var(--app-text-muted)" />
            </view>
          </view>
          <view class="day-sub">
            <text>{{ group.channels.length }} 个渠道 · {{ group.people }} 笔收款</text>
            <view class="mini-tags">
              <text v-for="ch in group.channels" :key="ch" class="mini-tag"
                :style="{ color: tagColors[ch].text, backgroundColor: tagColors[ch].background }">{{ channelLabel[ch].slice(0, 1) }}</text>
            </view>
          </view>
        </view>
        <view v-if="isDayExpanded(group.period)" class="channel-list">
          <wd-swipe-action v-for="row in group.rows" :key="row.id" class="ch-swipe" :disabled="!!row.hasItems || row.derivedFrom === 'day'"
            :model-value="openedId === row.id ? 'right' : 'close'" @update:model-value="changeSwipe(row.id, $event)">
            <view class="ch-row">
              <view class="ch-left">
                <wd-tag size="small" :round="false" :color="tagColors[row.channel].text"
                  :bg-color="tagColors[row.channel].background">{{ channelLabel[row.channel] }}</wd-tag>
                <view class="ch-meta">
                  <text class="ch-sub">{{ channelMetaText(row) }}</text>
                  <text v-if="row.remark" class="ch-remark">{{ row.remark }}</text>
                </view>
              </view>
              <view class="ch-right">
                <text class="ch-amount" :class="{ 'amount-long': recordAmount(row) >= 100000 }">{{ formatMoney(recordAmount(row)) }}</text>
                <text v-if="row.hasItems" class="ch-link" role="button" @tap.stop="openDetail(row)">明细 ›</text>
                <text v-else-if="row.derivedFrom !== 'day'" class="ch-link" role="button" @tap.stop="edit(row)">编辑 ›</text>
              </view>
            </view>
            <template v-if="!row.hasItems && row.derivedFrom !== 'day'" #right>
              <view class="record-actions">
                <view class="record-action edit" role="button" hover-class="pressed" @tap.stop="edit(row)">编辑</view>
                <view class="record-action delete" role="button" hover-class="pressed" @tap.stop="removeReceipt(row)">删除</view>
              </view>
            </template>
          </wd-swipe-action>
        </view>
      </view>
      <wd-button v-if="limit < dayGroups.length" variant="soft" :round="false" block @click="limit += 20">
        加载更多（已显示 {{ visibleDayGroups.length }} / {{ dayGroups.length }} 天）
      </wd-button>
    </template>

    <!-- 日记录：日历热力视图 -->
    <template v-if="filtered && !error && isDaily && viewMode === 'calendar'">
      <view class="cal-card">
        <view class="cal-top">
          <text class="cal-title">{{ Number(parentPeriod.slice(5, 7)) }}月收款日历</text>
          <view class="legend">
            <text>少</text>
            <view v-for="(color, index) in calPalette.slice(1)" :key="index" class="lg-sq" :style="{ backgroundColor: color }"></view>
            <text>多</text>
          </view>
        </view>
        <view class="week-row">
          <text v-for="day in weekdays" :key="day">{{ day }}</text>
        </view>
        <view class="cal-grid">
          <template v-for="cell in calendarData.cells" :key="cell.key">
            <view v-if="!cell.inMonth" class="cal-cell cell-blank"></view>
            <view v-else class="cal-cell" :class="{ future: cell.future, sel: selectedDate === cell.period }"
              :style="cell.future || cell.level === 0 ? {} : { backgroundColor: calPalette[cell.level] }" @tap="selectCalendarDay(cell)">
              <text>{{ cell.day }}</text>
            </view>
          </template>
        </view>
        <view class="cal-foot">
          <text class="cal-sum">已选渠道合计 <text class="cal-sum-num">{{ formatMoney(calendarMonthTotal) }}</text></text>
          <text class="cal-tip">点日期查看当天渠道明细</text>
        </view>
      </view>

      <view v-if="selectedDate" class="sel-head">
        <view class="sel-title">
          <text>{{ selectedDayTitle }}</text>
          <text v-if="!allSelected" class="filter-pill">已筛选 {{ selectedChannels.length }} 个渠道</text>
        </view>
        <text class="sel-total">{{ formatMoney(selectedDayGroup ? selectedDayGroup.amount : 0) }}</text>
      </view>
      <view v-if="selectedDayGroup" class="sel-card">
        <wd-swipe-action v-for="row in selectedDayGroup.rows" :key="row.id" class="ch-swipe" :disabled="!!row.hasItems || row.derivedFrom === 'day'"
          :model-value="openedId === row.id ? 'right' : 'close'" @update:model-value="changeSwipe(row.id, $event)">
          <view class="ch-row">
            <view class="ch-left">
              <wd-tag size="small" :round="false" :color="tagColors[row.channel].text"
                :bg-color="tagColors[row.channel].background">{{ channelLabel[row.channel] }}</wd-tag>
              <view class="ch-meta">
                <text class="ch-sub">{{ channelMetaText(row) }}</text>
                <text v-if="row.remark" class="ch-remark">{{ row.remark }}</text>
              </view>
            </view>
            <view class="ch-right">
              <text class="ch-amount" :class="{ 'amount-long': recordAmount(row) >= 100000 }">{{ formatMoney(recordAmount(row)) }}</text>
              <text v-if="row.hasItems" class="ch-link" role="button" @tap.stop="openDetail(row)">明细 ›</text>
              <text v-else-if="row.derivedFrom !== 'day'" class="ch-link" role="button" @tap.stop="edit(row)">编辑 ›</text>
            </view>
          </view>
          <template v-if="!row.hasItems && row.derivedFrom !== 'day'" #right>
            <view class="record-actions">
              <view class="record-action edit" role="button" hover-class="pressed" @tap.stop="edit(row)">编辑</view>
              <view class="record-action delete" role="button" hover-class="pressed" @tap.stop="removeReceipt(row)">删除</view>
            </view>
          </template>
        </wd-swipe-action>
        <view v-if="!allSelected && selectedDayHidden.people > 0" class="hidden-note">
          <text>{{ hiddenChannelNames }}（{{ formatMoney(selectedDayHidden.amount) }}）已被筛选隐藏</text>
          <text class="link-btn" role="button" @tap="selectAllChannels">显示全部 ›</text>
        </view>
      </view>
      <view v-else-if="selectedDate && !loading" class="panel muted">当天暂无已选渠道收款</view>
    </template>

    <!-- 月记录列表（保留原有月卡片） -->
    <template v-if="filtered && !error && !isDaily">
      <view v-if="!visibleMonthRecords.length && !loading" class="panel muted">当前筛选范围暂无收款记录</view>
      <view v-for="row in visibleMonthRecords" :key="row.id" class="record">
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
                <view v-if="row.itemProfitCents !== undefined && row.itemProfitCents !== null" class="record-details muted">
                  渠道毛利 <text class="record-profit">{{ formatMoney(row.itemProfitCents / 100) }}</text>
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
        <view v-if="row.hasItems" class="record-expand" role="button" hover-class="pressed" @tap="openDetail(row)">
          <text>逐笔明细与核对</text>
          <wd-icon name="arrow-right" size="30rpx" />
        </view>
      </view>
      <wd-button v-if="limit < filtered.records.length" variant="soft" :round="false" block @click="limit += 20">加载更多</wd-button>
    </template>

    <!-- 底部高级筛选抽屉 -->
    <wd-popup :model-value="filterSheetOpen" position="bottom" root-portal round safe-area-inset-bottom :z-index="945"
      :close-on-click-modal="false" @update:model-value="handleFilterSheetVisibility">
      <view class="sheet-body" @touchmove.stop.prevent="noop">
        <view class="sheet-head">
          <view class="sheet-title">筛选</view>
          <view class="sheet-close" role="button" @tap="closeFilterSheet"><wd-icon name="close" size="30rpx" /></view>
        </view>

        <view class="sheet-block">
          <view class="sheet-label-row">
            <text class="field-label">日期范围</text>
            <text v-if="draft.start || draft.end" class="link-btn" role="button" @tap="clearDraftDates">清空日期</text>
          </view>
          <view class="mode-chips">
            <view v-for="option in modeOptions" :key="option.value" class="mode-chip" :class="{ on: draft.dateMode === option.value }"
              role="button" @tap="setDraftDateMode(option.value)">{{ option.label }}</view>
          </view>
          <view v-if="draft.dateMode === 'single'" class="drawer-picker">
            <receipt-period-picker v-model="draft.start" :precision="isDaily ? 'day' : 'month'" :today="today"
              :title="isDaily ? '选择指定日期' : '选择指定月份'" />
          </view>
          <view v-else class="receipt-control-grid drawer-picker">
            <view>
              <text class="field-label">{{ isDaily ? '开始日期' : '开始月份' }}</text>
              <receipt-period-picker v-model="draft.start" :precision="isDaily ? 'day' : 'month'" :today="today" title="选择起始时间" />
            </view>
            <view>
              <text class="field-label">{{ isDaily ? '结束日期' : '结束月份' }}</text>
              <receipt-period-picker v-model="draft.end" :precision="isDaily ? 'day' : 'month'" :today="today" title="选择结束时间" />
            </view>
          </view>
        </view>

        <view class="sheet-block">
          <text class="field-label">备注关键词</text>
          <wd-input v-model="draft.remark" custom-class="receipt-input" placeholder="搜索备注" confirm-type="search"
            :maxlength="200" @confirm="applyAdvanced" />
        </view>

        <view class="sheet-block">
          <text class="field-label">金额范围</text>
          <view class="receipt-control-grid">
            <wd-input v-model="draft.min" type="digit" custom-class="receipt-input" placeholder="最低金额" />
            <wd-input v-model="draft.max" type="digit" custom-class="receipt-input" placeholder="最高金额" />
          </view>
        </view>

        <view class="sheet-hint">渠道多选在页面顶部直接勾选，默认全选，改动即时生效。</view>
        <text v-if="filterError" class="error sheet-error" role="alert">{{ filterError }}</text>

        <view class="sheet-footer">
          <text class="reset-text" role="button" @tap="resetFilterFields">重置</text>
          <view class="apply-wrap">
            <wd-button custom-style="height: 72rpx; border-radius: 999rpx; font-size: 28rpx;" block size="large" @click="applyAdvanced">应用筛选</wd-button>
          </view>
        </view>
      </view>
    </wd-popup>

    <!-- 逐笔明细弹层 -->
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

.ledger-c {
  .filter-top { margin-bottom: 4rpx; }
  .topbar { display: flex; align-items: center; justify-content: space-between; height: 64rpx; }
  .ctabs { display: flex; align-items: center; gap: 44rpx; height: 100%; }
  .ctab { position: relative; line-height: 64rpx; font-size: 30rpx; color: var(--app-text-muted); font-weight: 500; }
  .ctab.active { color: var(--app-brand-strong); font-weight: 700; font-size: 32rpx; }
  .ctab.active::after { content: ""; position: absolute; left: 50%; bottom: 0; transform: translateX(-50%); width: 44rpx; height: 6rpx; border-radius: 4rpx; background: var(--app-brand); }
  .tools { display: flex; align-items: center; gap: 20rpx; }
  .history-link { display: inline-flex; align-items: center; gap: 6rpx; font-size: 24rpx; color: var(--app-text-muted-2); font-weight: 500; }
  .filter-trigger {
    position: relative; display: inline-flex; align-items: center; gap: 8rpx; height: 60rpx; padding: 0 20rpx;
    border-radius: 16rpx; background: var(--app-card); border: 2rpx dashed var(--app-brand); color: var(--app-brand-strong); font-size: 26rpx; font-weight: 600;
  }
  .filter-trigger.active { background: var(--app-brand-bg); }
  .f-badge { min-width: 32rpx; height: 32rpx; padding: 0 8rpx; border-radius: 8rpx; background: var(--app-brand-btn); color: #fff; font-size: 20rpx; line-height: 32rpx; text-align: center; }

  .row2 { display: flex; align-items: center; justify-content: space-between; margin-top: 16rpx; height: 56rpx; }
  .stepper { display: flex; align-items: center; gap: 16rpx; }
  .step-arrow { display: flex; align-items: center; justify-content: center; width: 48rpx; height: 48rpx; color: var(--app-text-muted-2); }
  .step-arrow.disabled { opacity: .3; }
  .step-label { display: flex; align-items: center; gap: 6rpx; font-size: 28rpx; font-weight: 700; color: var(--app-text); }
  .view-switch { display: flex; align-items: center; height: 56rpx; padding: 4rpx; border-radius: 18rpx; background: var(--app-surface-3); }
  .vs-item { display: inline-flex; align-items: center; gap: 6rpx; height: 48rpx; padding: 0 20rpx; border-radius: 14rpx; font-size: 24rpx; color: var(--app-text-muted-2); font-weight: 500; }
  .vs-item.on { background: var(--app-card); color: var(--app-brand-strong); font-weight: 700; box-shadow: 0 2rpx 6rpx rgba(16, 36, 58, .1); }
  .hidden-picker { position: absolute; width: 0; height: 0; overflow: hidden; }

  .quick-row { display: flex; align-items: center; gap: 12rpx; margin-top: 20rpx; }
  .q-lbl { font-size: 22rpx; color: var(--app-text-muted); flex-shrink: 0; }
  .quick-chips { display: flex; align-items: center; gap: 12rpx; flex: 1; min-width: 0; }
  .q-tag { display: inline-flex; align-items: center; height: 52rpx; padding: 0 20rpx; border-radius: 14rpx; background: var(--app-card); border: 1rpx solid var(--app-border); color: var(--app-text-muted-2); font-size: 24rpx; font-weight: 500; white-space: nowrap; }
  .q-tag.on { background: var(--app-brand-bg); border-color: var(--app-brand-border-3); color: var(--app-brand-strong); font-weight: 600; }
  .clear-link { font-size: 24rpx; color: var(--app-text-muted); text-decoration: underline; text-underline-offset: 4rpx; padding: 0 6rpx; }

  .ch-head { display: flex; align-items: center; justify-content: space-between; margin-top: 18rpx; margin-bottom: 12rpx; }
  .ch-head-links { display: flex; align-items: center; gap: 20rpx; }
  .default-hint { font-size: 22rpx; color: var(--app-text-muted); }
  .link-btn { color: var(--app-link); font-size: 24rpx; font-weight: 600; }
  .muted-link { color: var(--app-text-muted); font-weight: 400; text-decoration: underline; }
  .ch-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12rpx; }
  .m-chip { display: flex; align-items: center; justify-content: center; gap: 8rpx; height: 60rpx; border-radius: 14rpx; background: var(--app-field-bg); border: 1rpx solid transparent; color: var(--app-text-muted); font-size: 24rpx; font-weight: 500; }
  .m-chip .sq { display: inline-flex; align-items: center; justify-content: center; width: 24rpx; height: 24rpx; border-radius: 6rpx; border: 2rpx solid var(--app-border-input); background: var(--app-card); font-size: 18rpx; line-height: 1; color: inherit; }
  .m-chip.on { font-weight: 600; border-color: currentColor; }
  .m-chip.on .sq { border-color: transparent; background: transparent; color: inherit; font-weight: 700; }

  .sum-bar { display: flex; align-items: center; justify-content: space-between; margin-top: 20rpx; padding: 16rpx 24rpx; border-radius: 20rpx; background: var(--app-tint-bg); border: 1rpx solid var(--app-tint-border); }
  .sum-main { display: flex; align-items: baseline; gap: 16rpx; }
  .sum-label { font-size: 22rpx; color: var(--app-text-3); font-weight: 600; }
  .sum-amount { font-size: 32rpx; font-weight: 700; color: var(--app-text-green); font-variant-numeric: tabular-nums; }
  .sum-side { font-size: 22rpx; color: var(--app-text-3); font-variant-numeric: tabular-nums; }
  .filter-note { display: flex; align-items: center; justify-content: space-between; margin-top: 10rpx; padding: 0 4rpx; font-size: 22rpx; color: var(--app-text-muted); }

  .list-sec-head { display: flex; align-items: center; justify-content: space-between; margin: 20rpx 4rpx 14rpx; }
  .sec-title { font-size: 25rpx; font-weight: 700; color: var(--app-label); }
  .sec-sub { font-size: 21rpx; color: var(--app-text-muted); }

  .day-card { margin-bottom: 20rpx; border: 1rpx solid var(--app-border); border-radius: 24rpx; background: var(--app-card); overflow: hidden; }
  .day-card.open { border-color: var(--app-primary-3); }
  .day-head { padding: 20rpx 24rpx 16rpx; }
  .day-card.open .day-head { background: linear-gradient(90deg, var(--app-tint-bg) 0%, var(--app-card) 100%); border-left: 6rpx solid var(--app-brand); padding-left: 22rpx; }
  .day-head-top { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
  .day-date { display: flex; align-items: baseline; gap: 12rpx; font-size: 30rpx; font-weight: 700; color: var(--app-text); }
  .day-week { font-size: 22rpx; font-weight: 400; color: var(--app-text-muted); }
  .day-total { display: flex; align-items: center; gap: 10rpx; font-size: 34rpx; font-weight: 700; color: var(--app-text-green); font-variant-numeric: tabular-nums; }
  .day-sub { display: flex; align-items: center; justify-content: space-between; margin-top: 8rpx; font-size: 22rpx; color: var(--app-text-muted); }
  .mini-tags { display: inline-flex; align-items: center; gap: 8rpx; }
  .mini-tag { font-size: 20rpx; padding: 2rpx 10rpx; border-radius: 8rpx; font-weight: 600; }

  .channel-list { border-top: 1rpx solid var(--app-border-light); padding: 0 20rpx; }
  .ch-swipe { display: block; }
  .ch-row { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; padding: 18rpx 4rpx; border-bottom: 1rpx solid var(--app-border-light); background: var(--app-card); }
  .ch-swipe:last-child .ch-row { border-bottom: none; }
  .ch-left { display: flex; align-items: center; gap: 16rpx; min-width: 0; }
  .ch-meta { display: flex; flex-direction: column; min-width: 0; gap: 4rpx; }
  .ch-sub { font-size: 22rpx; color: var(--app-text-muted); white-space: nowrap; }
  .ch-remark { max-width: 300rpx; font-size: 21rpx; color: var(--app-text-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ch-right { display: flex; align-items: center; gap: 16rpx; flex-shrink: 0; }
  .ch-amount { font-size: 30rpx; font-weight: 700; color: var(--app-text); font-variant-numeric: tabular-nums; }
  .ch-amount.amount-long { font-size: 26rpx; }
  .ch-link { font-size: 23rpx; color: var(--app-link); font-weight: 600; padding-left: 16rpx; border-left: 1rpx solid var(--app-border-light); white-space: nowrap; }

  .cal-card { margin-top: 20rpx; background: var(--app-card); border: 1rpx solid var(--app-border); border-radius: 24rpx; padding: 22rpx 24rpx 20rpx; }
  .cal-top { display: flex; align-items: center; justify-content: space-between; }
  .cal-title { font-size: 26rpx; font-weight: 700; color: var(--app-text); }
  .legend { display: flex; align-items: center; gap: 6rpx; font-size: 20rpx; color: var(--app-text-muted); }
  .lg-sq { width: 24rpx; height: 16rpx; border-radius: 4rpx; }
  .week-row, .cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
  .week-row { margin-top: 16rpx; margin-bottom: 8rpx; }
  .week-row text { text-align: center; font-size: 22rpx; color: var(--app-text-muted); line-height: 32rpx; }
  .cal-grid { gap: 8rpx; }
  .cal-cell { display: flex; align-items: center; justify-content: center; height: 64rpx; border-radius: 14rpx; background: var(--app-field-bg); font-size: 24rpx; font-weight: 500; color: var(--app-text); }
  .cal-cell.cell-blank { background: transparent; }
  .cal-cell.future { background: transparent; color: var(--app-border-input); font-weight: 400; }
  .cal-cell.sel { background: var(--app-brand-btn) !important; color: #fff; font-weight: 700; box-shadow: 0 0 0 4rpx var(--app-primary-3); }
  .cal-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 16rpx; padding-top: 16rpx; border-top: 1rpx solid var(--app-border-light); }
  .cal-sum { font-size: 22rpx; color: var(--app-text-3); }
  .cal-sum-num { color: var(--app-text-green); font-size: 25rpx; font-weight: 700; margin-left: 6rpx; font-variant-numeric: tabular-nums; }
  .cal-tip { font-size: 20rpx; color: var(--app-text-muted); }

  .sel-head { display: flex; align-items: center; justify-content: space-between; margin: 24rpx 4rpx 14rpx; }
  .sel-title { display: flex; align-items: center; gap: 12rpx; font-size: 28rpx; font-weight: 700; color: var(--app-text); }
  .filter-pill { background: var(--app-warn-bg); color: var(--receipt-hint-color); font-size: 20rpx; font-weight: 600; padding: 4rpx 12rpx; border-radius: 10rpx; }
  .sel-total { font-size: 32rpx; font-weight: 700; color: var(--app-text-green); font-variant-numeric: tabular-nums; }
  .sel-card { background: var(--app-card); border: 1rpx solid var(--app-border); border-radius: 24rpx; padding: 4rpx 24rpx 8rpx; overflow: hidden; }
  .hidden-note { display: flex; align-items: center; justify-content: space-between; padding: 16rpx 0 10rpx; border-top: 1rpx dashed var(--app-border); font-size: 21rpx; color: var(--app-text-muted); }

  .record { margin-bottom: 20rpx; overflow: hidden; border: 1rpx solid var(--app-border); border-radius: var(--wot-card-radius); background: var(--wot-card-bg); }
  .record-body { padding: var(--receipt-panel-padding); line-height: 1.5; }
  .record-summary, .record-expand, .record-heading { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; }
  .record-info { min-width: 0; }
  .record-identity { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx 12rpx; }
  .record-expand { margin: 0 var(--receipt-panel-padding); border-top: 1rpx solid var(--app-border); min-height: 44px; color: var(--app-link); font-size: 27rpx; &.pressed { opacity: .75; } }
  .record-label { font-weight: 600; white-space: nowrap; }
  .record-details { margin-top: 10rpx; }
  .record-profit { color: var(--app-text-2); font-variant-numeric: tabular-nums; }
  .amount { font-weight: 700; color: var(--app-text-green); }
  .record-summary .amount { flex-shrink: 0; max-width: 62%; font-size: 42rpx; line-height: 1.2; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; &.amount-long { font-size: 36rpx; } &.amount-extra-long { font-size: 30rpx; } }
  .remark { margin-top: 12rpx; overflow-wrap: anywhere; }
  .record-actions { display: flex; align-items: stretch; height: 100%; }
  .record-action { display: flex; align-items: center; justify-content: center; width: 136rpx; color: var(--app-white); font-weight: 600; &.edit { background: var(--app-brand-btn); } &.delete { background: var(--app-delete); } &.pressed { opacity: .8; } }

  /* 筛选抽屉 */
  .sheet-body { padding: 28rpx 32rpx 20rpx; }
  .sheet-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20rpx; }
  .sheet-title { font-size: 34rpx; font-weight: 700; color: var(--app-text); }
  .sheet-close { display: flex; align-items: center; justify-content: center; width: 52rpx; height: 52rpx; border-radius: 50%; background: var(--app-field-bg); color: var(--app-text-muted-2); }
  .sheet-block { margin-top: 20rpx; }
  .sheet-label-row { display: flex; align-items: center; justify-content: space-between; }
  .mode-chips { display: flex; gap: 14rpx; margin-bottom: 14rpx; }
  .mode-chip { height: 56rpx; padding: 0 24rpx; border-radius: 14rpx; background: var(--app-field-bg); color: var(--app-text-muted-2); font-size: 24rpx; font-weight: 500; display: flex; align-items: center; }
  .mode-chip.on { background: var(--app-brand-bg); color: var(--app-brand-strong); font-weight: 600; box-shadow: inset 0 0 0 1rpx var(--app-primary-4); }
  .drawer-picker { margin-top: 4rpx; }
  .sheet-hint { margin-top: 22rpx; font-size: 22rpx; color: var(--app-text-muted); line-height: 1.5; }
  .sheet-error { display: block; margin-top: 14rpx; font-size: 24rpx; }
  .sheet-footer { display: flex; align-items: center; justify-content: space-between; gap: 24rpx; margin-top: 28rpx; padding-top: 20rpx; border-top: 1rpx dashed var(--app-border); }
  .reset-text { font-size: 28rpx; color: var(--app-text-muted); padding: 12rpx 16rpx; }
  .apply-wrap { flex: 1; max-width: 420rpx; }
}
</style>
