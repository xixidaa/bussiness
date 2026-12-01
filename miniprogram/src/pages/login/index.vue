<script setup>
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { restoreSession, signIn } from '../../services/merchant.js';

const account = ref('');
const password = ref('');
const error = ref('');
const loading = ref(false);

function openDashboard() {
  uni.switchTab({ url: '/pages/dashboard/index' });
}

onLoad(async () => {
  loading.value = true;
  const session = await restoreSession();
  loading.value = false;
  if (session.data) openDashboard();
  else if (session.status !== 401) error.value = session.error;
});

async function submit() {
  if (loading.value) return;
  if (!account.value.trim() || !password.value) {
    error.value = '请输入账号和密码';
    return;
  }
  error.value = '';
  loading.value = true;
  const result = await signIn(account.value.trim(), password.value);
  loading.value = false;
  if (result.error) error.value = result.error;
  else {
    password.value = '';
    openDashboard();
  }
}
</script>

<template>
  <view class="screen login-screen">
    <wd-card custom-class="wot-panel" custom-content-class="wot-panel-content">
      <view class="title login-title">登录收款台账</view>
      <view class="login-field">
        <text class="field-label">账号</text>
        <wd-input v-model="account" custom-class="receipt-input" placeholder="请输入账号" :disabled="loading" />
      </view>
      <view class="login-field">
        <text class="field-label">密码</text>
        <wd-input v-model="password" custom-class="receipt-input" show-password placeholder="请输入密码"
          :disabled="loading" confirm-type="done" @confirm="submit" />
      </view>
      <view v-if="error" class="error notice">{{ error }}</view>
      <wd-button :round="false" block :loading="loading" :disabled="loading" @click="submit">登录</wd-button>
    </wd-card>
  </view>
</template>

<style scoped>
.login-screen { padding-top: 80rpx; }
.login-title { margin-bottom: 36rpx; }
.login-field { margin-bottom: 24rpx; }
</style>
