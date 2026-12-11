import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computed, reactive, ref, shallowRef } from '../miniprogram/node_modules/vue/index.mjs';

const page = await readFile(new URL('../miniprogram/src/pages/dashboard/index.vue', import.meta.url), 'utf8');
const script = page.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .+;\s*$/gm, '');

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function createPage({ currentUser = { id: 'admin' } } = {}) {
  const sessionUser = shallowRef(currentUser);
  const pendingSession = deferred();
  const pendingDaily = deferred();
  const pendingDashboards = [];
  const state = { token: 'token-admin', mutation: 0 };
  const dependencies = {
    computed, reactive, ref, shallowRef,
    onShow() {}, onPullDownRefresh() {},
    channels: [], todayPeriod: () => '2026-12-11',
    getSessionToken: () => state.token, getMutationCount: () => state.mutation,
    sessionUser, requireUser: () => pendingSession.promise,
    receiptApi: { trends() {} }, createTrendBatcher: () => () => {},
    loadDashboard: (selection) => {
      const request = deferred();
      pendingDashboards.push({ selection, ...request });
      return request.promise;
    },
    loadDailyOverview: () => pendingDaily.promise
  };
  const execute = new Function(...Object.keys(dependencies), `${script}\nreturn { load, changeRange, dashboard, dailyOverview, loading };`);
  return { ...execute(...Object.values(dependencies)), state, sessionUser, pendingSession, pendingDaily, pendingDashboards };
}

test('已有会话时看板无需等待资料刷新或今日速览', async () => {
  const page = createPage();
  const loading = page.load({ refreshDaily: true });
  const result = { selection: page.pendingDashboards[0].selection };
  page.pendingDashboards[0].resolve({ data: result });
  await Promise.resolve();
  await Promise.resolve();
  assert.strictEqual(page.dashboard.value, result);
  assert.equal(page.loading.value, false);
  page.pendingDaily.resolve([]);
  page.pendingSession.resolve({ data: page.sessionUser.value });
  await loading;
});

test('首次恢复会话时，旧令牌的查询结果不能展示', async () => {
  const page = createPage({ currentUser: null });
  const loading = page.load({ refreshDaily: true });
  page.pendingDashboards[0].resolve({ data: { old: true } });
  page.state.token = 'token-other';
  page.sessionUser.value = { id: 'other' };
  page.pendingSession.resolve({ data: { id: 'admin' } });
  page.pendingDaily.resolve([]);
  await loading;
  assert.equal(page.dashboard.value, null);
});

test('切换筛选复用缓存，发生写入后重新请求', async () => {
  const page = createPage();
  const firstLoad = page.load({ refreshDaily: true });
  const first = { selection: page.pendingDashboards[0].selection };
  page.pendingDashboards[0].resolve({ data: first });
  page.pendingDaily.resolve([]);
  page.pendingSession.resolve({ data: page.sessionUser.value });
  await firstLoad;

  page.changeRange('last7');
  const second = { selection: page.pendingDashboards[1].selection };
  page.pendingDashboards[1].resolve({ data: second });
  await Promise.resolve();
  await Promise.resolve();
  page.changeRange('current');
  assert.strictEqual(page.dashboard.value, first);
  assert.equal(page.pendingDashboards.length, 2);

  page.state.mutation += 1;
  page.changeRange('last7');
  assert.equal(page.pendingDashboards.length, 3);
  page.pendingDashboards[2].resolve({ data: second });
});
