<script setup>
import { ref, shallowRef } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import ReceiptEditor from '../../components/ReceiptEditor.vue';
import { receiptApi, requireUser, sessionUser } from '../../services/merchant.js';
import { selectReceiptInLedger } from '../../services/period.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

const record = shallowRef(null);
const owner = ref('');
const fromDashboard = ref(false);
const newPeriod = ref('');
const error = ref('');
const loading = ref(false);
const refresh = ref(0);
const networkMessage = useNetworkRecovery(() => !record.value && !newPeriod.value ? load() : undefined);
let selection;

async function load() {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const session = await requireUser();
    if (!session.data) {
      if (session.status !== 401) error.value = session.error;
      return;
    }
    owner.value = session.data.id;
    const { id, granularity, period, channel } = selection;
    if (fromDashboard.value && !id && !channel) {
      newPeriod.value = period;
      uni.setNavigationBarTitle({ title: '新建收款' });
      return;
    }
    const result = await receiptApi.single({ granularity, period, channel });
    if (sessionUser.value?.id !== owner.value) return;
    if (result.error) error.value = result.error;
    else {
      const match = result.data.find((item) => item.id === id);
      if (match) record.value = match;
      else error.value = '记录已变更，请返回重新打开';
    }
  } finally {
    loading.value = false;
  }
}

onLoad((options) => {
  selection = options;
  fromDashboard.value = options.from === 'dashboard';
  load();
});
onShow(() => { refresh.value += 1; });

function returnToSource(savedRecord) {
  if (savedRecord && !fromDashboard.value) selectReceiptInLedger(savedRecord, { saved: true });
  const url = fromDashboard.value ? '/pages/dashboard/index' : '/pages/ledger/index';
  uni.navigateBack({ fail: () => uni.switchTab({ url }) });
}

function openLedger(receipt) {
  selectReceiptInLedger(receipt);
  if (fromDashboard.value) uni.switchTab({ url: '/pages/ledger/index' });
  else returnToSource();
}
</script>

<template>
  <view class="screen">
    <view v-if="networkMessage" class="receipt-hint receipt-hint-box" role="status">{{ networkMessage }}</view>
    <receipt-editor v-if="(record || newPeriod) && sessionUser?.id === owner"
      :record="record" :new-period="newPeriod" :user-id="owner" :refresh="refresh"
      @saved="returnToSource" @view-ledger="openLedger" />
    <view v-else-if="loading" class="loading-notice muted notice">
      <wd-loading size="16" /><text>正在加载记录…</text>
    </view>
    <wd-card v-else-if="error" custom-class="wot-panel" custom-content-class="wot-panel-content">
      <view class="error notice">{{ error }}</view>
      <view class="actions">
        <wd-button variant="soft" :round="false" block @click="returnToSource()">{{ fromDashboard ? '返回看板' : '返回台账' }}</wd-button>
        <wd-button variant="soft" :round="false" block @click="load">重试</wd-button>
      </view>
    </wd-card>
  </view>
</template>
