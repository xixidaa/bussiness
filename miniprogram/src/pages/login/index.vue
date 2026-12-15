<script setup>
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { createTripleTap, openDebugLog } from '../../services/debug-log.js';
import { hasSessionToken, restoreSession, signIn } from '../../services/merchant.js';
import { useNetworkRecovery } from '../../services/use-network-recovery.js';

// 仅开发模式与体验版构建预填管理员账号，正式版留空。
const prefillLogin = import.meta.env.DEV || import.meta.env.MODE === 'experience';
const DEFAULT_ACCOUNT = prefillLogin ? 'admin' : '';
const DEFAULT_PASSWORD = prefillLogin ? 'Pass123456' : '';
const onTitleTap = createTripleTap(openDebugLog);
const account = ref(DEFAULT_ACCOUNT);
const password = ref(DEFAULT_PASSWORD);
const error = ref('');
const loading = ref(false);
// 冷启动先遮住登录表单，避免有会话时表单一闪而过
const booting = ref(true);
const recoveryError = ref('');
const networkMessage = useNetworkRecovery(() => hasSessionToken() ? recoverSession() : undefined);

function openDashboard() {
  return new Promise((resolve) => {
    uni.switchTab({ url: '/pages/dashboard/index', complete: resolve });
  });
}

async function recoverSession() {
  if (loading.value) return;
  loading.value = true;
  recoveryError.value = '';
  const session = await restoreSession({ refreshProfile: true });
  loading.value = false;
  if (session.data) {
    await openDashboard();
    return;
  }
  booting.value = false;
  if (session.status !== 401) recoveryError.value = session.error;
}

onLoad(recoverSession);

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
    <view v-if="networkMessage" class="notice muted" role="status">{{ networkMessage }}</view>
    <view v-if="booting" class="booting">
      <wd-loading size="24" />
      <text>正在进入…</text>
    </view>
    <wd-card v-else-if="recoveryError" custom-class="wot-panel" custom-content-class="wot-panel-content">
      <view class="title login-title" @tap="onTitleTap">连接失败</view>
      <view class="error notice">{{ recoveryError }}</view>
      <wd-button :round="false" block :loading="loading" :disabled="loading" @click="recoverSession">重新连接</wd-button>
    </wd-card>
    <wd-card v-else custom-class="wot-panel" custom-content-class="wot-panel-content">
      <view class="title login-title" @tap="onTitleTap">登录收款台账</view>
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
.booting {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14rpx;
  min-height: 50vh;
  color: #667789;
  font-size: 26rpx;
}
.login-title { margin-bottom: 36rpx; }
.login-field { margin-bottom: 24rpx; }
</style>
