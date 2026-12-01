<script setup>
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import ReceiptEditor from '../../components/ReceiptEditor.vue';
import { requireUser, sessionUser } from '../../services/merchant.js';
import { selectReceiptInLedger } from '../../services/period.js';

const error = ref('');

async function load() {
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
    <receipt-editor v-if="sessionUser" :key="sessionUser.id" :user-id="sessionUser.id" @view-ledger="openLedger" />
    <wd-card v-else-if="error" custom-class="wot-panel" custom-content-class="wot-panel-content">
      <view class="error notice">{{ error }}</view>
      <wd-button variant="soft" :round="false" block @click="load">重试</wd-button>
    </wd-card>
  </view>
</template>
