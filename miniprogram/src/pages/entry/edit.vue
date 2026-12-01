<script setup>
import { ref, shallowRef } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import ReceiptEditor from '../../components/ReceiptEditor.vue';
import { receiptApi, requireUser, sessionUser } from '../../services/merchant.js';
import { selectReceiptInLedger } from '../../services/period.js';

const record = shallowRef(null);
const error = ref('');
const loading = ref(false);
let selection;

async function load() {
  loading.value = true;
  error.value = '';
  const session = await requireUser();
  if (session.data) {
    const { id, granularity, period, channel } = selection;
    const result = await receiptApi.single({ granularity, period, channel });
    if (result.error) error.value = result.error;
    else {
      const match = result.data.find((item) => item.id === id);
      if (match) record.value = match;
      else error.value = '记录已变更，请返回台账重新打开';
    }
  } else if (session.status !== 401) error.value = session.error;
  loading.value = false;
}

onLoad((options) => {
  selection = options;
  load();
});

function openLedger(record, saved = false) {
  if (record) selectReceiptInLedger(record, { saved });
  uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/ledger/index' }) });
}
</script>

<template>
  <view class="screen">
    <receipt-editor v-if="record && sessionUser" :record="record" :user-id="sessionUser.id"
      @saved="openLedger($event, true)" @view-ledger="openLedger" />
    <view v-else-if="loading" class="loading-notice muted notice">
      <wd-loading size="16" /><text>正在加载记录…</text>
    </view>
    <wd-card v-else-if="error" custom-class="wot-panel" custom-content-class="wot-panel-content">
      <view class="error notice">{{ error }}</view>
      <view class="actions">
        <wd-button variant="soft" :round="false" block @click="openLedger()">返回台账</wd-button>
        <wd-button variant="soft" :round="false" block @click="load">重试</wd-button>
      </view>
    </wd-card>
  </view>
</template>
