import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, nextTick, shallowRef, watch } from '../miniprogram/node_modules/vue/index.mjs';

const source = (await readFile(new URL('../miniprogram/src/services/network.js', import.meta.url), 'utf8'))
  .replace(/^import .+;\s*$/gm, '').replace(/^export /gm, '');
const hookSource = (await readFile(new URL('../miniprogram/src/services/use-network-recovery.js', import.meta.url), 'utf8'))
  .replace(/^import .+;\s*$/gm, '').replace(/^export /gm, '');

function monitor() {
  const timers = new Map();
  const logs = [];
  let listener, initial, registrations = 0, timerId = 0;
  const uni = {
    onNetworkStatusChange(fn) { listener = fn; registrations++; },
    getNetworkType({ success }) { initial = success; }
  };
  const execute = new Function('shallowRef', 'uni', 'appendLog', 'setTimeout', 'clearTimeout',
    source + '\nreturn { networkState, networkRecovery, startNetworkMonitor };');
  const state = execute(shallowRef, uni, (...args) => logs.push(args),
    (fn) => { timers.set(++timerId, fn); return timerId; }, (id) => timers.delete(id));
  return { ...state, logs, timers, change: (event) => listener(event),
    initial: (type) => initial({ networkType: type }), registrations: () => registrations,
    flush() { for (const fn of timers.values()) fn(); timers.clear(); } };
}

test('监听只注册一次，切网事件防抖并拒绝过期的初始网络快照', () => {
  const m = monitor();
  m.startNetworkMonitor(); m.startNetworkMonitor();
  assert.equal(m.registrations(), 1);
  m.change({ isConnected: false, networkType: 'none' });
  m.change({ isConnected: true, networkType: '4g' });
  m.initial('wifi');
  assert.equal(m.networkState.value.type, '4g');
  assert.equal(m.networkState.value.switching, true);
  assert.equal(m.timers.size, 1);
  m.change({ isConnected: true, networkType: '4g' });
  m.flush();
  assert.equal(m.networkRecovery.value, 1);
  assert.equal(m.networkState.value.switching, false);
  assert.ok(m.networkState.value.changedAt);
});

test('恢复前再次断网时不刷新，当前可见页面订阅在隐藏和卸载后清理', async () => {
  const m = monitor(), hooks = {}, calls = [];
  const use = new Function('computed', 'watch', 'onShow', 'onHide', 'onUnload',
    'networkRecovery', 'networkState', 'startNetworkMonitor',
    hookSource + '\nreturn useNetworkRecovery;')(
    computed, watch, (fn) => hooks.show = fn, (fn) => hooks.hide = fn, (fn) => hooks.unload = fn,
    m.networkRecovery, m.networkState, m.startNetworkMonitor);
  const message = use(() => calls.push('refresh'));
  hooks.show();
  m.initial('wifi');
  m.change({ isConnected: true, networkType: '4g' });
  m.change({ isConnected: false, networkType: 'none' });
  m.flush(); await nextTick();
  assert.equal(calls.length, 0);
  assert.match(message.value, /断开/);
  m.change({ isConnected: true, networkType: '4g' });
  m.flush(); await nextTick();
  assert.equal(calls.length, 1);
  hooks.hide();
  m.change({ isConnected: true, networkType: 'wifi' });
  m.flush(); await nextTick();
  assert.equal(calls.length, 1);
  hooks.show(); hooks.unload();
  m.change({ isConnected: true, networkType: '4g' });
  m.flush(); await nextTick();
  assert.equal(calls.length, 1);
});

test('冷启动网络失败保留重新连接入口，重连成功进入看板，401 才显示登录', async () => {
  const file = await readFile(new URL('../miniprogram/src/pages/login/index.vue', import.meta.url), 'utf8');
  const script = file.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '')
    .replace(/import\.meta\.env/g, 'env');
  let result = { status: 0, error: '网络连接失败' }, recover, onLoad, navigated = 0;
  const deps = {
    ref: shallowRef,
    env: { DEV: true, MODE: 'development' },
    onLoad: (fn) => onLoad = fn,
    createTripleTap: () => () => {}, openDebugLog() {},
    hasSessionToken: () => true,
    restoreSession: async () => result,
    useNetworkRecovery: (fn) => { recover = fn; return shallowRef(''); },
    uni: { switchTab: ({ complete }) => { navigated++; complete(); } }
  };
  const page = new Function(...Object.keys(deps), script + '\nreturn { recoveryError, booting };')(...Object.values(deps));
  await onLoad();
  assert.equal(page.booting.value, false);
  assert.equal(page.recoveryError.value, '网络连接失败');
  assert.match(file, /v-else-if="recoveryError"/);
  result = { data: { id: 'admin' } };
  await recover();
  assert.equal(navigated, 1);
  result = { status: 401 };
  await recover();
  assert.equal(page.recoveryError.value, '');
});

test('登录页仅开发模式和体验版构建预填管理员账号密码，正式版留空', async () => {
  const file = await readFile(new URL('../miniprogram/src/pages/login/index.vue', import.meta.url), 'utf8');
  const script = file.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '')
    .replace(/import\.meta\.env/g, 'env');
  const render = (env) => {
    const deps = {
      ref: shallowRef, env, onLoad() {},
      createTripleTap: () => () => {}, openDebugLog() {},
      hasSessionToken: () => false,
      restoreSession: async () => ({ status: 401 }),
      useNetworkRecovery: () => shallowRef(''),
      uni: { switchTab() {} }
    };
    return new Function(...Object.keys(deps), script + '\nreturn { account, password };')(...Object.values(deps));
  };
  for (const env of [{ DEV: true, MODE: 'development' }, { DEV: false, MODE: 'experience' }]) {
    const page = render(env);
    assert.equal(page.account.value, 'admin');
    assert.equal(page.password.value, 'Pass123456');
  }
  const production = render({ DEV: false, MODE: 'production' });
  assert.equal(production.account.value, '');
  assert.equal(production.password.value, '');
});
