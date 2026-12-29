<script setup>
// #ifdef H5
import { rememberLedgerView } from '../../services/browser-ledger.js';
// #endif
import { computed, nextTick, reactive, ref, shallowRef } from 'vue';
import { onHide, onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import { useDialog, useToast } from '@wot-ui/ui';
import LedgerTotals from '../../components/LedgerTotals.vue';
import LedgerReceiptItems from '../../components/LedgerReceiptItems.vue';
import ReceiptPeriodPicker from '../../components/ReceiptPeriodPicker.vue';
import {
  ALL_CHANNEL_VALUES, buildMonthCalendar, filterLedgerRows, groupChannelTotals, groupDayRecords, ledgerQuery,
  parseLedgerFilters, quickRangeDates, requiredMonthScopes, shiftMonth, sumLedgerProfit, sumLedgerRows
} from '../../services/ledger.js';
import { getMutationCount, getSessionToken, receiptApi, requireUser, sessionUser } from '../../services/merchant.js';
import { channelLabel, formatMoney, takeLedgerFilter, todayPeriod } from '../../services/period.js';
import { systemTheme } from '../../services/theme.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

const networkMessage = useNetworkRecovery(load);

const today = ref(todayPeriod());
// Remix Icon 4.6.0，支付标识、人民币和更多图标本地着色后导出。
const channelIcons = {
  wechat: '/static/channels/wechat.png',
  alipay: '/static/channels/alipay.png',
  cash: '/static/channels/cash.png',
  other: '/static/channels/other.png'
};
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
const filterSheetZIndex = 945;
const filterDatePicker = ref(null);
const dateField = shallowRef('start');
const filterError = ref('');
const sourceRows = shallowRef(null);
const sourceOwner = ref(null);
const loading = ref(false);
const error = ref('');
const limit = ref(20);
const selectedDate = ref('');
// 用 ref 持有不可变映射并整体替换，保证模板与 computed 100% 追踪到展开状态变化。
const expandedDays = ref(null);
let pendingScrollDate = '';
// #ifdef H5
if (typeof window !== 'undefined') {
  rememberLedgerView(getSessionToken(), today.value, {
    granularity, parentPeriod, selectedChannels, viewMode, quickRange, applied, selectedDate
  });
}
// #endif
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
const filteredProfit = computed(() => sumLedgerProfit(filtered.value?.records || []));
const calendarRows = computed(() => (filtered.value?.records || []).filter(
  (row) => row.period.slice(0, 7) === parentPeriod.value
));
const calendarMonthTotal = computed(() => sumLedgerRows(calendarRows.value).amount);
const calendarProfit = computed(() => sumLedgerProfit(calendarRows.value));
const monthChannelTotals = computed(() => groupChannelTotals(calendarRows.value));
const monthFiltered = computed(() => dateFilterActive.value || Boolean(filters.value.remark)
  || filters.value.min !== null || filters.value.max !== null);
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

function scrollToFocusDay() {
  if (!pendingScrollDate) return;
  const target = pendingScrollDate;
  pendingScrollDate = '';
  nextTick(() => {
    setTimeout(() => {
      if (typeof uni !== 'undefined' && uni.pageScrollTo) {
        uni.pageScrollTo({ selector: '#day-' + target, duration: 200, fail: () => {} });
      }
    }, 50);
  });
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
  scrollToFocusDay();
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
      scrollToFocusDay();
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
  expandedDays.value = null;
}

function applyFilter() {
  openedId.value = null;
  detailReceiptId.value = null;
  limit.value = 20;
  pendingScrollDate = '';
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

function onNativePeriodChange(event) {
  const value = String(event?.detail?.value || '');
  if (value && value !== parentPeriod.value) changePeriod(value);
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
  const map = expandedDays.value;
  return map ? Boolean(map[period]) : period === defaultExpandedDay.value;
}

function toggleDay(period) {
  const base = expandedDays.value ? { ...expandedDays.value } : { [defaultExpandedDay.value]: true };
  base[period] = !isDayExpanded(period);
  expandedDays.value = base;
}

function setViewMode(mode) {
  viewMode.value = mode;
  if (mode === 'calendar') selectedDate.value = '';
}

function selectCalendarDay(cell) {
  if (!cell.inMonth || cell.future) return;
  selectedDate.value = cell.period;
}

function restoreMonthView() {
  selectedDate.value = '';
  if (quickRange.value !== 'month' || dateFilterActive.value) applyQuickRange('month');
  else applyFilter();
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

const filterDateTitle = computed(() => {
  const part = draft.dateMode === 'single' ? '指定' : dateField.value === 'start' ? '开始' : '结束';
  return '选择' + part + (isDaily.value ? '日期' : '月份');
});

async function openFilterDate(field) {
  dateField.value = field;
  await nextTick();
  filterDatePicker.value?.open();
}

function setFilterDate(period) {
  draft[dateField.value] = period;
  filterError.value = '';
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
  // 明细会实时读取逐笔数据；同时强制刷新按天列表，避免缓存中的汇总与明细不一致。
  return load({ force: true, fromDetail: true });
}

function closeDetail() {
  detailReceiptId.value = null;
}

// 阻止弹窗内的滑动继续冒泡到底层页面，避免滚动穿透。
function noop() {}

// 明细内部使用 scroll-view；H5 仅阻止冒泡以保留滚动，小程序继续 catchtouchmove。
function handleDetailTouchMove(event) {
  // #ifndef H5
  event?.preventDefault?.();
  // #endif
}

function handleDetailVisibility(value) {
  if (!value) closeDetail();
}

onHide(() => { openedId.value = null; detailReceiptId.value = null; });
onShow(() => {
  navigating = false;
  today.value = todayPeriod();
  const filter = takeLedgerFilter();
  if (filter && filter.expandDate) {
    granularity.value = 'day';
    viewMode.value = 'list';
    parentPeriod.value = filter.expandDate.slice(0, 7);
    selectedChannels.value = [...ALL_CHANNEL_VALUES];
    quickRange.value = filter.expandDate === today.value ? 'today' : 'custom';
    applied.value = { ...blankFilters(), start: filter.expandDate, end: filter.expandDate };
    Object.assign(draft, applied.value);
    detailReceiptId.value = null;
    filterSheetOpen.value = false;
    filterError.value = '';
    selectedDate.value = filter.expandDate;
    expandedDays.value = { [filter.expandDate]: true };
    pendingScrollDate = filter.expandDate;
    sourceRows.value = null;
  } else {
    pendingScrollDate = '';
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
  }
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
          <picker mode="date" class="step-picker" :fields="isDaily ? 'month' : 'year'" :value="parentPeriod" @change="onNativePeriodChange">
            <view class="step-label">
              <text>{{ stepperLabel }}</text>
              <wd-icon name="down" size="20rpx" color="var(--app-text-muted)" />
            </view>
          </picker>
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
        <view class="sum-head">
          <text class="sum-label">筛选合计</text>
          <text v-if="isDaily && viewMode === 'calendar'" class="sum-amount">{{ formatMoney(filtered.amount) }}</text>
          <text class="sum-side">{{ filtered.people }} 笔 · {{ filtered.records.length }} 条</text>
        </view>
        <view v-if="!isDaily || viewMode === 'list'" class="sum-metrics">
          <ledger-totals :amount="filtered.amount" :profit="filteredProfit" />
        </view>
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
      <view v-if="!visibleDayGroups.length && !loading" class="panel muted">
        {{ quickRange === 'today' ? '今天暂无符合筛选条件的收款记录' : '当前筛选范围暂无收款记录' }}
      </view>
      <view v-for="group in visibleDayGroups" :id="'day-' + group.period" :key="group.period" class="day-card" :class="{ open: isDayExpanded(group.period) }">
        <view class="day-head" role="button" @tap="toggleDay(group.period)">
          <view class="day-head-top">
            <view class="day-date"><text>{{ group.label }}</text><text class="day-week">{{ group.weekday }}</text></view>
            <view class="day-total">
              <text>{{ formatMoney(group.amount) }}</text>
              <wd-icon :name="isDayExpanded(group.period) ? 'up' : 'down'" size="24rpx" color="var(--app-text-muted)" />
            </view>
          </view>
          <view class="day-sub">
            <view class="day-receipts">
              <text class="day-sub-count">{{ group.people }} 笔收款</text>
              <view v-if="group.channels.length" class="mini-tags">
                <image v-for="ch in group.channels" :key="ch" class="mini-tag" mode="aspectFit"
                  :src="channelIcons[ch]" :aria-label="channelLabel[ch]" :alt="channelLabel[ch]" />
              </view>
            </view>
            <view class="day-profit-chip" :class="{ 'day-profit-chip--empty': group.profitCents == null }">
              <text class="day-profit-label">当日毛利</text>
              <text class="day-profit-value" :class="{ loss: group.profitCents < 0 }">{{ group.profitCents == null ? '—' : formatMoney(group.profitCents / 100) }}</text>
              <text v-if="group.profitPartial" class="day-profit-partial">部分已录</text>
            </view>
          </view>
        </view>
        <view v-if="isDayExpanded(group.period)" class="channel-list">
          <wd-swipe-action v-for="row in group.rows" :key="row.id" class="ch-swipe" :disabled="row.derivedFrom === 'day'"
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
              </view>
            </view>
            <template v-if="row.derivedFrom !== 'day'" #right>
              <view class="record-actions">
                <template v-if="row.hasItems">
                  <view class="record-action detail" role="button" hover-class="pressed" @tap.stop="openDetail(row)">明细</view>
                </template>
                <template v-else>
                  <view class="record-action edit" role="button" hover-class="pressed" @tap.stop="edit(row)">编辑</view>
                  <view class="record-action delete" role="button" hover-class="pressed" @tap.stop="removeReceipt(row)">删除</view>
                </template>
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

      <view class="sel-head">
        <view class="sel-title">
          <text>{{ selectedDate ? selectedDayTitle : `${Number(parentPeriod.slice(5, 7))}月各渠道汇总` }}</text>
          <text v-if="selectedDate && !allSelected" class="filter-pill">已筛选 {{ selectedChannels.length }} 个渠道</text>
          <text v-if="!selectedDate" class="month-pill">{{ monthFiltered ? '月内筛选' : '整月' }}</text>
        </view>
        <view v-if="selectedDate || dateFilterActive" class="restore-month-btn" role="button" @tap="restoreMonthView">恢复整月</view>
        <text v-else class="month-state-hint">{{ monthFiltered ? '按筛选条件汇总' : '当前为整月' }}</text>
      </view>

      <!-- 单日明细态 -->
      <template v-if="selectedDate">
        <view v-if="selectedDayGroup" class="sel-card">
          <view class="sel-day-total">当天合计 <text>{{ formatMoney(selectedDayGroup.amount) }}</text></view>
          <view class="sel-day-profit-row">
            <text class="sel-day-profit-label">当日毛利</text>
            <text class="sel-day-profit-value" :class="{ 'sel-day-profit-value--empty': selectedDayGroup.profitCents == null, loss: selectedDayGroup.profitCents < 0 }">
              {{ selectedDayGroup.profitCents == null ? '—' : formatMoney(selectedDayGroup.profitCents / 100) }}
            </text>
            <text v-if="selectedDayGroup.profitPartial" class="sel-day-profit-partial">部分已录</text>
          </view>
          <wd-swipe-action v-for="row in selectedDayGroup.rows" :key="row.id" class="ch-swipe" :disabled="row.derivedFrom === 'day'"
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
              </view>
            </view>
            <template v-if="row.derivedFrom !== 'day'" #right>
              <view class="record-actions">
                <template v-if="row.hasItems">
                  <view class="record-action detail" role="button" hover-class="pressed" @tap.stop="openDetail(row)">明细</view>
                </template>
                <template v-else>
                  <view class="record-action edit" role="button" hover-class="pressed" @tap.stop="edit(row)">编辑</view>
                  <view class="record-action delete" role="button" hover-class="pressed" @tap.stop="removeReceipt(row)">删除</view>
                </template>
              </view>
            </template>
          </wd-swipe-action>
          <view v-if="!allSelected && selectedDayHidden.people > 0" class="hidden-note">
            <text>{{ hiddenChannelNames }}（{{ formatMoney(selectedDayHidden.amount) }}）已被筛选隐藏</text>
            <text class="link-btn" role="button" @tap="selectAllChannels">显示全部 ›</text>
          </view>
        </view>
        <view v-else class="panel muted">当天暂无已选渠道收款</view>
      </template>

      <!-- 整月汇总态 -->
      <template v-else>
        <view v-if="monthChannelTotals.length" class="sel-card month-card">
          <view class="month-metrics">
            <ledger-totals :amount="calendarMonthTotal" :profit="calendarProfit" :month="!monthFiltered" />
          </view>
          <view v-for="item in monthChannelTotals" :key="item.channel" class="ch-row">
            <view class="ch-left">
              <wd-tag size="small" :round="false" :color="tagColors[item.channel].text"
                :bg-color="tagColors[item.channel].background">{{ channelLabel[item.channel] }}</wd-tag>
              <text class="ch-sub">收款 {{ item.people }} 笔</text>
            </view>
            <text class="ch-amount">{{ formatMoney(item.amount) }}</text>
          </view>
          <view class="month-tip">点上方日期查看当天明细</view>
        </view>
        <view v-else class="panel muted">当前筛选范围暂无收款记录</view>
      </template>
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
                  渠道毛利 <text class="record-profit" :class="{ loss: row.itemProfitCents < 0 }">{{ formatMoney(row.itemProfitCents / 100) }}</text>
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

    <!-- 逐笔明细弹层 -->
    <wd-popup :model-value="!!detailRow" v-if="detailRow" position="bottom" root-portal round safe-area-inset-bottom :z-index="940"
      :close-on-click-modal="true" @update:model-value="handleDetailVisibility">
      <view class="detail-popup-body" @touchmove.stop="handleDetailTouchMove">
        <ledger-receipt-items v-if="detailRow" :row="detailRow" :refresh-version="detailRefresh"
          @changed="load({ force: true, fromDetail: true })" @close="closeDetail" />
      </view>
    </wd-popup>

    <!-- 底部高级筛选抽屉（样式类在顶层定义，避免 root-portal 脱离 .ledger-c 祖先） -->
    <wd-popup :model-value="filterSheetOpen" v-if="filterSheetOpen" position="bottom" root-portal round safe-area-inset-bottom :z-index="filterSheetZIndex"
      :close-on-click-modal="true" @update:model-value="handleFilterSheetVisibility">
      <view class="filter-sheet" @touchmove.stop.prevent="noop">
        <view class="fs-head">
          <text class="fs-title">筛选</text>
          <view class="fs-close" role="button" @tap="closeFilterSheet">关闭</view>
        </view>

        <view class="fs-block">
          <view class="fs-label-row">
            <text class="field-label">日期范围</text>
            <text v-if="draft.start || draft.end" class="fs-link" role="button" @tap="clearDraftDates">清空日期</text>
          </view>
          <view class="fs-modes">
            <view v-for="option in modeOptions" :key="option.value" class="fs-mode" :class="{ on: draft.dateMode === option.value }"
              role="button" @tap="setDraftDateMode(option.value)">{{ option.label }}</view>
          </view>
          <view :class="{ 'fs-grid2': draft.dateMode === 'range' }">
            <view class="fs-grid-cell">
              <text v-if="draft.dateMode === 'range'" class="fs-sub-label">{{ isDaily ? '开始日期' : '开始月份' }}</text>
              <wd-cell :value="draft.start" :placeholder="isDaily ? '请选择日期' : '请选择月份'" value-align="left"
                custom-class="picker-trigger" is-link center ellipsis arrow-direction="down" @click="openFilterDate('start')" />
            </view>
            <view v-if="draft.dateMode === 'range'" class="fs-grid-cell">
              <text class="fs-sub-label">{{ isDaily ? '结束日期' : '结束月份' }}</text>
              <wd-cell :value="draft.end" :placeholder="isDaily ? '请选择日期' : '请选择月份'" value-align="left"
                custom-class="picker-trigger" is-link center ellipsis arrow-direction="down" @click="openFilterDate('end')" />
            </view>
          </view>
        </view>

        <view class="fs-block">
          <text class="field-label">备注关键词</text>
          <wd-input v-model="draft.remark" custom-class="receipt-input" placeholder="搜索备注" confirm-type="search"
            :maxlength="200" @confirm="applyAdvanced" />
        </view>

        <view class="fs-block">
          <text class="field-label">金额范围</text>
          <view class="receipt-control-grid">
            <wd-input v-model="draft.min" type="digit" custom-class="receipt-input" placeholder="最低金额" />
            <wd-input v-model="draft.max" type="digit" custom-class="receipt-input" placeholder="最高金额" />
          </view>
        </view>

        <view class="fs-tip">渠道多选在页面顶部勾选，默认全选、即时生效。</view>
        <text v-if="filterError" class="fs-error error" role="alert">{{ filterError }}</text>

        <view class="fs-actions">
          <view class="fs-reset" role="button" @tap="resetFilterFields">重置</view>
          <view class="fs-apply" role="button" @tap="applyAdvanced">应用筛选</view>
        </view>
      </view>
    </wd-popup>
    <!-- 独立于筛选抽屉，避免滚轮被抽屉遮挡或拦截滑动。 -->
    <receipt-period-picker v-if="filterSheetOpen" ref="filterDatePicker" :trigger="false"
      :model-value="draft[dateField]" :precision="isDaily ? 'day' : 'month'" :today="today"
      :title="filterDateTitle" :z-index="filterSheetZIndex + 1" @update:model-value="setFilterDate" />
  </view>
</template>

<style scoped lang="scss">
.detail-popup-body { display: flex; flex-direction: column; overscroll-behavior: contain; }
.detail-popup-body :deep(.uni-scroll-view) { overscroll-behavior: contain; }

/* 抽屉样式全部顶层定义：root-portal 弹层不在 .ledger-c 内，不能依赖 .ledger-c 祖先选择器 */
.filter-sheet {
  box-sizing: border-box;
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  padding: 32rpx 32rpx 28rpx;
  background: var(--app-card);
  color: var(--app-text);
}
.fs-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8rpx; }
.fs-title { font-size: var(--ui-title); font-weight: var(--ui-weight-bold); color: var(--app-text); line-height: 1.3; }
.fs-close { display: flex; align-items: center; justify-content: center; padding: 10rpx 24rpx; border-radius: 14rpx; background: var(--app-field-bg); color: var(--app-link); font-size: 28rpx; font-weight: 600; }
.fs-block { margin-top: 20rpx; }
.fs-label-row { display: flex; align-items: center; justify-content: space-between; }
.fs-link { font-size: 28rpx; color: var(--app-link); font-weight: 600; padding: 4rpx 8rpx; }
.fs-modes { display: flex; align-items: center; gap: 16rpx; margin-bottom: 16rpx; }
.fs-mode { display: flex; align-items: center; justify-content: center; height: 60rpx; padding: 0 26rpx; border-radius: 14rpx; background: var(--app-field-bg); color: var(--app-text-muted-2); font-size: 26rpx; font-weight: 500; box-sizing: border-box; }
.fs-mode.on { background: var(--app-brand-bg); color: var(--app-brand-strong); font-weight: 700; border: 1rpx solid var(--app-primary-4); }
.fs-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16rpx; width: 100%; }
.fs-grid-cell { min-width: 0; }
.fs-sub-label { display: block; margin-bottom: 8rpx; font-size: 26rpx; color: var(--app-label); font-weight: 600; }
.fs-tip { margin-top: 22rpx; font-size: 26rpx; line-height: 1.5; color: var(--ui-explain); }
.fs-error { display: block; margin-top: 14rpx; font-size: 26rpx; }
.fs-actions { display: flex; align-items: center; gap: 20rpx; margin-top: 28rpx; padding-top: 20rpx; border-top: 1rpx solid var(--app-border); }
.fs-reset { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 200rpx; height: 76rpx; border-radius: 999rpx; background: var(--app-field-bg); color: var(--app-text); font-size: 28rpx; font-weight: 600; }
.fs-apply { display: flex; align-items: center; justify-content: center; flex: 1; min-width: 0; height: 76rpx; border-radius: 999rpx; background: var(--app-brand-btn); color: #ffffff; font-size: 30rpx; font-weight: 700; }

.ledger-c {
  font-size: 30rpx;
  .filter-top { margin-bottom: 4rpx; }
  .topbar { display: flex; align-items: center; justify-content: space-between; height: 64rpx; }
  .ctabs { display: flex; align-items: center; gap: 44rpx; height: 100%; }
  .ctab { position: relative; line-height: 64rpx; font-size: 30rpx; color: var(--app-text-muted); font-weight: 500; }
  .ctab.active { color: var(--app-brand-strong); font-weight: 700; font-size: 32rpx; }
  .ctab.active::after { content: ""; position: absolute; left: 50%; bottom: 0; transform: translateX(-50%); width: 44rpx; height: 6rpx; border-radius: 4rpx; background: var(--app-brand); }
  .tools { display: flex; align-items: center; gap: 20rpx; }
  .history-link { display: inline-flex; align-items: center; gap: 6rpx; font-size: 26rpx; color: var(--app-text-muted-2); font-weight: 500; }
  .filter-trigger {
    position: relative; display: inline-flex; align-items: center; gap: 8rpx; height: 64rpx; padding: 0 22rpx;
    border-radius: 16rpx; background: var(--app-card); border: 2rpx dashed var(--app-brand); color: var(--app-brand-strong); font-size: 28rpx; font-weight: 600;
  }
  .filter-trigger.active { background: var(--app-brand-bg); }
  .f-badge { min-width: 34rpx; height: 34rpx; padding: 0 8rpx; border-radius: 8rpx; background: var(--app-brand-btn); color: #fff; font-size: 22rpx; line-height: 34rpx; text-align: center; }

  .row2 { display: flex; align-items: center; justify-content: space-between; margin-top: 16rpx; height: 62rpx; }
  .stepper { display: flex; align-items: center; gap: 16rpx; }
  .step-arrow { display: flex; align-items: center; justify-content: center; width: 48rpx; height: 48rpx; color: var(--app-text-muted-2); }
  .step-arrow.disabled { opacity: .3; }
  .step-picker { display: inline-flex; }
  .step-label { display: flex; align-items: center; gap: 6rpx; font-size: 30rpx; font-weight: 700; color: var(--app-text); }
  .view-switch { display: flex; align-items: center; height: 62rpx; padding: 4rpx; border-radius: 18rpx; background: var(--app-surface-3); }
  .vs-item { display: inline-flex; align-items: center; gap: 6rpx; height: 52rpx; padding: 0 20rpx; border-radius: 14rpx; font-size: 26rpx; color: var(--app-text-muted-2); font-weight: 500; }
  .vs-item.on { background: var(--app-card); color: var(--app-brand-strong); font-weight: 700; box-shadow: 0 2rpx 6rpx rgba(16, 36, 58, .1); }

  .quick-row { display: flex; align-items: center; gap: 12rpx; margin-top: 20rpx; }
  .q-lbl { font-size: 26rpx; color: var(--app-text-muted); flex-shrink: 0; }
  .quick-chips { display: flex; align-items: center; gap: 10rpx; flex: 1; min-width: 0; }
  .q-tag { display: inline-flex; align-items: center; height: 58rpx; padding: 0 18rpx; border-radius: 14rpx; background: var(--app-card); border: 1rpx solid var(--app-border); color: var(--app-text-muted-2); font-size: 26rpx; font-weight: 500; white-space: nowrap; }
  .q-tag.on { background: var(--app-brand-bg); border-color: var(--app-brand-border-3); color: var(--app-brand-strong); font-weight: 600; }
  .clear-link { font-size: 26rpx; color: var(--app-text-muted); text-decoration: underline; text-underline-offset: 4rpx; padding: 0 6rpx; }

  .ch-head { display: flex; align-items: center; justify-content: space-between; margin-top: 18rpx; margin-bottom: 12rpx; }
  .ch-head-links { display: flex; align-items: center; gap: 20rpx; }
  .default-hint { font-size: 26rpx; color: var(--app-text-muted); }
  .link-btn { color: var(--app-link); font-size: 28rpx; font-weight: 600; }
  .muted-link { color: var(--app-text-muted); font-weight: 400; text-decoration: underline; }
  .ch-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12rpx; }
  .m-chip { display: flex; align-items: center; justify-content: center; gap: 8rpx; height: 64rpx; border-radius: 14rpx; background: var(--app-field-bg); border: 1rpx solid transparent; color: var(--app-text-muted); font-size: 26rpx; font-weight: 500; }
  .m-chip .sq { display: inline-flex; align-items: center; justify-content: center; width: 26rpx; height: 26rpx; border-radius: 6rpx; border: 2rpx solid var(--app-border-input); background: var(--app-card); font-size: 22rpx; line-height: 1; color: inherit; }
  .m-chip.on { font-weight: 600; }
  .m-chip.on .sq { border-color: transparent; background: transparent; color: inherit; font-weight: 700; }

  .sum-bar { margin-top: 20rpx; padding: 16rpx 24rpx; border-radius: 20rpx; background: var(--app-tint-bg); border: 1rpx solid var(--app-tint-border); }
  .sum-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6rpx 16rpx; }
  .sum-metrics { margin-top: 12rpx; padding-top: 12rpx; border-top: 1rpx solid var(--app-tint-border); }
  .month-metrics { padding: 16rpx 4rpx; border-bottom: 1rpx solid var(--app-border-light); }
  .sum-label { font-size: 26rpx; color: var(--app-text-3); font-weight: 600; }
  .sum-amount { font-size: 32rpx; font-weight: 700; color: var(--app-text-green); font-variant-numeric: tabular-nums; }
  .sum-side { margin-left: auto; font-size: 26rpx; color: var(--app-text-3); font-variant-numeric: tabular-nums; }
  .filter-note { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4rpx 12rpx; margin-top: 10rpx; padding: 0 4rpx; font-size: 26rpx; color: var(--ui-explain); }

  .list-sec-head { display: flex; align-items: center; justify-content: space-between; margin: 20rpx 4rpx 14rpx; }
  .sec-title { font-size: var(--ui-title); font-weight: var(--ui-weight-bold); color: var(--app-label); }
  .sec-sub { font-size: 26rpx; color: var(--ui-explain); }

  .day-card { margin-bottom: var(--ui-gap); border: 1rpx solid var(--app-border); border-radius: var(--ui-radius); background: var(--app-card); overflow: hidden; }
  .day-card.open { border-color: var(--app-primary-3); }
  .day-head { padding: 20rpx 24rpx 16rpx; }
  .day-card.open .day-head { background: linear-gradient(90deg, var(--app-tint-bg) 0%, var(--app-card) 100%); border-left: 6rpx solid var(--app-brand); padding-left: 22rpx; }
  .day-head-top { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
  .day-date { display: flex; align-items: baseline; gap: 12rpx; font-size: 32rpx; font-weight: 700; color: var(--app-text); }
  .day-week { font-size: 26rpx; font-weight: 400; color: var(--app-text-muted); }
  .day-total { display: flex; align-items: center; gap: 10rpx; flex-shrink: 0; font-size: 34rpx; font-weight: 700; color: var(--app-text-green); font-variant-numeric: tabular-nums; }
  .day-sub { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6rpx 10rpx; margin-top: 8rpx; font-size: 26rpx; color: var(--app-text-muted); }
  .day-receipts { display: flex; align-items: center; gap: 12rpx; white-space: nowrap; }
  .day-profit-chip { display: inline-flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 6rpx; flex-shrink: 0; max-width: 100%; margin-left: auto; padding: 4rpx 12rpx; border: 1rpx solid var(--app-brand-border); border-radius: 10rpx; background: var(--app-brand-bg); color: var(--app-brand-strong); font-size: 24rpx; line-height: 1.35; }
  .day-profit-chip--empty { border-color: var(--app-border); background: var(--app-surface); color: var(--app-text-muted); }
  .day-profit-label { flex-shrink: 0; color: inherit; font-size: 24rpx; }
  .day-profit-value { color: inherit; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .day-profit-partial { flex-shrink: 0; padding: 2rpx 7rpx; border-radius: 6rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: 22rpx; font-weight: 600; }
  .mini-tags { display: inline-flex; align-items: center; gap: 6rpx; }
  .mini-tag { display: block; width: 34rpx; height: 34rpx; border-radius: 8rpx; }

  .channel-list { border-top: 1rpx solid var(--app-border-light); padding: 0 20rpx; }
  .ch-swipe { display: block; }
  .ch-row { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; padding: 18rpx 4rpx; border-bottom: 1rpx solid var(--app-border-light); background: var(--app-card); }
  .ch-swipe:last-child .ch-row { border-bottom: none; }
  .ch-left { display: flex; align-items: center; gap: 16rpx; min-width: 0; }
  .ch-meta { display: flex; flex-direction: column; min-width: 0; gap: 4rpx; }
  .ch-sub { font-size: 26rpx; color: var(--app-text-muted); white-space: nowrap; }
  .ch-remark { max-width: 250rpx; font-size: 26rpx; color: var(--app-text-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ch-right { display: flex; align-items: center; gap: 16rpx; flex-shrink: 0; }
  .ch-amount { font-size: 32rpx; font-weight: 700; color: var(--app-text); font-variant-numeric: tabular-nums; }
  .ch-amount.amount-long { font-size: 28rpx; }
  .ch-link { font-size: 26rpx; color: var(--app-link); font-weight: 600; padding-left: 16rpx; border-left: 1rpx solid var(--app-border-light); white-space: nowrap; }

  .cal-card { margin-top: 20rpx; background: var(--app-card); border: 1rpx solid var(--app-border); border-radius: var(--ui-radius); padding: 22rpx 24rpx 20rpx; }
  .cal-top { display: flex; align-items: center; justify-content: space-between; }
  .cal-title { font-size: 30rpx; font-weight: 700; color: var(--app-text); }
  .legend { display: flex; align-items: center; gap: 6rpx; font-size: 24rpx; color: var(--app-text-muted); }
  .lg-sq { width: 24rpx; height: 16rpx; border-radius: 4rpx; }
  .week-row, .cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
  .week-row { margin-top: 16rpx; margin-bottom: 8rpx; }
  .week-row text { text-align: center; font-size: 24rpx; color: var(--app-text-muted); line-height: 36rpx; }
  .cal-grid { gap: 8rpx; }
  .cal-cell { display: flex; align-items: center; justify-content: center; height: 74rpx; border-radius: 14rpx; background: var(--app-field-bg); font-size: 28rpx; font-weight: 500; color: var(--app-text); }
  .cal-cell.cell-blank { background: transparent; }
  .cal-cell.future { background: transparent; color: var(--app-border-input); font-weight: 400; }
  .cal-cell.sel { background: var(--app-brand-btn) !important; color: #fff; font-weight: 700; box-shadow: 0 0 0 4rpx var(--app-primary-3); }
  .cal-foot { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8rpx 16rpx; margin-top: 16rpx; padding-top: 16rpx; border-top: 1rpx solid var(--app-border-light); }
  .cal-sum { font-size: 26rpx; color: var(--app-text-3); }
  .cal-sum-num { color: var(--app-text-green); font-size: 28rpx; font-weight: 700; margin-left: 6rpx; font-variant-numeric: tabular-nums; }
  .cal-tip { font-size: 24rpx; color: var(--ui-explain); }

  .sel-head { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; margin: 24rpx 4rpx 16rpx; }
  .sel-title { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; min-width: 0; flex: 1; font-size: 32rpx; font-weight: 700; color: var(--app-text); }
  .filter-pill { background: var(--app-warn-bg); color: var(--receipt-hint-color); font-size: 24rpx; font-weight: 600; padding: 4rpx 12rpx; border-radius: 10rpx; }
  .month-pill { background: var(--app-brand-bg); color: var(--app-brand-strong); font-size: 24rpx; font-weight: 600; padding: 4rpx 12rpx; border-radius: 10rpx; }
  .restore-month-btn { display: flex; align-items: center; justify-content: center; flex-shrink: 0; height: 60rpx; padding: 0 28rpx; border-radius: 999rpx; background: var(--app-brand-btn); color: #ffffff; font-size: 28rpx; font-weight: 700; box-shadow: 0 4rpx 12rpx rgba(15, 118, 110, .18); }
  .month-state-hint { flex-shrink: 0; font-size: 26rpx; color: var(--ui-explain); }
  .sel-day-total { display: flex; align-items: center; justify-content: space-between; padding: 14rpx 4rpx 12rpx; border-bottom: 1rpx solid var(--app-border-light); font-size: 28rpx; color: var(--app-text-2); }
  .sel-day-total text { font-size: 32rpx; font-weight: 700; color: var(--app-text-green); font-variant-numeric: tabular-nums; }
  .sel-day-profit-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx 10rpx; padding: 12rpx 4rpx; border-bottom: 1rpx solid var(--app-border-light); color: var(--app-text-muted); font-size: 26rpx; }
  .sel-day-profit-label { flex-shrink: 0; }
  .sel-day-profit-value { color: var(--app-brand-strong); font-size: 30rpx; font-weight: 700; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .sel-day-profit-value--empty { color: var(--app-text-muted); font-weight: 500; }
  .sel-day-profit-partial { padding: 2rpx 8rpx; border-radius: 6rpx; background: var(--app-warn-bg); color: var(--app-warn-text); font-size: 22rpx; font-weight: 600; }
  .month-tip { padding: 16rpx 0 8rpx; text-align: center; font-size: 26rpx; color: var(--ui-explain); }

  .sel-card { background: var(--app-card); border: 1rpx solid var(--app-border); border-radius: 24rpx; padding: 0 24rpx 8rpx; overflow: hidden; }
  .hidden-note { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8rpx; padding: 16rpx 0 10rpx; border-top: 1rpx dashed var(--app-border); font-size: 26rpx; color: var(--ui-explain); }

  .record { margin-bottom: 20rpx; overflow: hidden; border: 1rpx solid var(--app-border); border-radius: var(--wot-card-radius); background: var(--wot-card-bg); }
  .record-body { padding: var(--receipt-panel-padding); line-height: 1.5; }
  .record-summary, .record-expand, .record-heading { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; }
  .record-info { min-width: 0; }
  .record-identity { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx 12rpx; }
  .record-expand { margin: 0 var(--receipt-panel-padding); border-top: 1rpx solid var(--app-border); min-height: 44px; color: var(--app-link); font-size: 28rpx; &.pressed { opacity: .75; } }
  .record-label { font-weight: 600; font-size: 32rpx; white-space: nowrap; }
  .record-details { margin-top: 10rpx; font-size: 26rpx; }
  .record-profit { color: var(--app-text-2); font-variant-numeric: tabular-nums; }
  .amount { font-weight: 700; color: var(--app-text-green); }
  .record-summary .amount { flex-shrink: 0; max-width: 62%; font-size: 42rpx; line-height: 1.2; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; &.amount-long { font-size: 36rpx; } &.amount-extra-long { font-size: 30rpx; } }
  .remark { margin-top: 12rpx; font-size: 26rpx; overflow-wrap: anywhere; }
  .record-actions { display: flex; align-items: stretch; height: 100%; }
  .record-action { display: flex; align-items: center; justify-content: center; width: 136rpx; font-size: 28rpx; color: var(--app-white); font-weight: 600; &.edit, &.detail { background: var(--app-brand-btn); } &.delete { background: var(--app-delete); } &.pressed { opacity: .8; } }
}
.day-profit-value.loss, .sel-day-profit-value.loss, .record-profit.loss { color: var(--ui-risk); }
</style>
