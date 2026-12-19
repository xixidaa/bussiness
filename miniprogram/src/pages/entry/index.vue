<script setup>
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import ReceiptEditor from '../../components/ReceiptEditor.vue';
import { requireUser, sessionUser } from '../../services/merchant.js';
import { selectReceiptInLedger } from '../../services/period.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

const networkMessage = useNetworkRecovery(load);

const error = ref('');
const refresh = ref(0);

async function load() {
  refresh.value += 1;
  const result = await requireUser();
  error.value = result.status !== 401 && result.error ? result.error : '';
}

onShow(load);

function openLedger(record) {
  selectReceiptInLedger(record);
  uni.switchTab({ url: '/pages/ledger/index' });
}
</script>

<template>
  <view class="screen">
    <view v-if="networkMessage" class="receipt-hint receipt-hint-box" role="status">{{ networkMessage }}</view>
    <receipt-editor v-if="sessionUser" :key="sessionUser.id" :user-id="sessionUser.id" :refresh="refresh" @view-ledger="openLedger" />
    <wd-card v-else-if="error" custom-class="wot-panel" custom-content-class="wot-panel-content">
      <view class="error notice">{{ error }}</view>
      <wd-button variant="soft" :round="false" block @click="load">重试</wd-button>
    </wd-card>
  </view>
</template>
