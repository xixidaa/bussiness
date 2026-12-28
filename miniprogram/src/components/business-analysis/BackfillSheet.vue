<script setup>
import { computed, ref, watch } from 'vue';
import { businessAnalysisApi, sessionUser } from '../../services/merchant.js';
import { naturalDays, dateInMonth } from '../../services/business-analysis/settings.js';
import { formatMoneyCents, parseMoneyInput, formatSignedMoneyCents } from '../../services/business-analysis/money.js';

const props = defineProps({ source: { type: Object, required: true }, today: String });
const emit = defineEmits(['close', 'saved']);
const { month, channel, label, originalCents, originalPeople } = props.source;
const userId = sessionUser.value.id;
const key = ['analysis-backfill', userId, month, channel].join(':');
const draft = uni.getStorageSync(key);
const saving = ref(false);
const error = ref('');
const rows = ref(Array.from({ length: naturalDays(month) }, (_, i) => {
  const period = dateInMonth(month, i + 1);
  const saved = draft?.rows?.find(item => item.period === period);
  return { period, amount: saved?.amount || '', people: saved?.people || '' };
}).filter(row => row.period <= props.today));
function newRequestId() {
  return 'backfill-' + Date.now() + '-' + Math.random().toString(36).slice(2);
}
let requestId = draft?.requestId || newRequestId();
watch(rows, () => {
  requestId = newRequestId();
  try {
    uni.setStorageSync(key, { rows: rows.value, requestId });
    error.value = '';
  } catch {
    error.value = '草稿保存失败，关闭前请检查设备空间';
  }
}, { deep: true });
const totals = computed(() => {
  const days = [];
  let cents = 0;
  let people = 0;
  let invalid = '';
  for (const row of rows.value) {
    if (row.amount === '' && row.people === '') continue;
    const amountCents = parseMoneyInput(row.amount);
    if (!amountCents || !/^\d+$/.test(row.people) || !Number.isSafeInteger(Number(row.people))) {
      invalid ||= row.period;
      continue;
    }
    cents += amountCents;
    people += Number(row.people);
    days.push({ period: row.period, amountCents, people: Number(row.people) });
  }
  return { days, cents, people, invalid, mismatch: cents !== originalCents || people !== originalPeople };
});
function confirm(title, content) {
  return new Promise(resolve => uni.showModal({
    title, content, confirmText: '确认', success: res => resolve(res.confirm), fail: () => resolve(false)
  }));
}
async function submit() {
  if (saving.value) return;
  const { days, cents, people, invalid, mismatch } = totals.value;
  if (!days.length || invalid) {
    error.value = invalid ? invalid + ' 请填写正金额和整数笔数' : '请先录入日明细';
    return;
  }
  saving.value = true;
  try {
    if (!await confirm('确认已补齐？', month + ' ' + label + ' 共 ' + days.length + ' 天。未填日期按无收款处理，确认后按日明细汇总。')) return;
    if (mismatch && !await confirm('与原月汇总不一致', '金额差额 ' + formatSignedMoneyCents(cents - originalCents)
        + '，笔数差额 ' + (people - originalPeople) + ' 笔。保留原记录并切换统计来源？')) return;
    if (userId !== sessionUser.value?.id) {
      error.value = '账号已切换，请重新打开';
      return;
    }
    const result = await businessAnalysisApi.backfill({
      month, channel, originalCents, originalPeople, days, confirmed: true, acceptDifference: mismatch, requestId
    });
    if (result.error) {
      error.value = result.error;
      return;
    }
    uni.removeStorageSync(key);
    emit('saved');
    uni.showToast({ title: '已切换日明细汇总', icon: 'none' });
  } catch {
    error.value = '提交结果待确认，请刷新后核对';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <wd-popup :model-value="true" position="bottom" round root-portal safe-area-inset-bottom :close-on-click-modal="false">
    <view class="backfill">
      <view class="line title"><text>{{ month }} · {{ label }}补录</text><text class="link" @tap="!saving && $emit('close')">关闭</text></view>
      <view class="line"><text>原月汇总</text><text>{{ formatMoneyCents(originalCents) }} · {{ originalPeople }} 笔</text></view>
      <view class="line"><text>已填 {{ totals.days.length }} 天</text><text>{{ formatMoneyCents(totals.cents) }} · {{ totals.people }} 笔</text></view>
      <view class="notice">差额 {{ formatSignedMoneyCents(totals.cents - originalCents) }} · {{ totals.people - originalPeople }} 笔。草稿仅存本机，确认前保留原汇总。</view>
      <scroll-view scroll-y class="dates">
        <view v-for="row in rows" :key="row.period" class="line">
          <text>{{ row.period.slice(8) }} 日</text>
          <input v-model="row.amount" type="digit" placeholder="金额（元）" :disabled="saving" />
          <input v-model="row.people" type="number" placeholder="笔数" :disabled="saving" />
        </view>
      </scroll-view>
      <text v-if="error" class="error">{{ error }}</text>
      <view class="submit" role="button" @tap="submit">{{ saving ? '核对中…' : '核对并切换日明细' }}</view>
    </view>
  </wd-popup>
</template>

<style scoped>
.backfill { padding:28rpx; background:var(--app-card); color:var(--app-text); font-size:16px; }
.line { display:flex; gap:16rpx; align-items:center; justify-content:space-between; padding:10rpx 0; }
.title { font-weight:700; font-size:19px; }
.link { color:var(--app-link); }
.notice { padding:14rpx; background:var(--app-warn-bg); color:var(--ui-warning); border-radius:14rpx; }
.dates { height:40vh; }
.line input { width:35%; border-radius:10rpx; background:var(--app-surface-2); padding:14rpx; }
.error { color:var(--app-danger); }
.submit { text-align:center; background:#0f766e; color:white; padding:22rpx; margin-top:14rpx; border-radius:16rpx; }
</style>
