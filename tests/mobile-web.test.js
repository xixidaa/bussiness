import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequest } from '../functions/api/_middleware.js';
import { issueUserSession } from '../shared/user-session.js';
import { mobileHome } from '../shared/web-view.js';
import { browserRequest, sessionCookie } from '../shared/web-session.js';
import { pendingWrites, isUncertain } from '../shared/pending-write.js';
import { createEntrySession } from '../client/src/utils/entry-session.js';

const origin = 'https://example.test';
const mobile = 'Mozilla/5.0 (Linux; Android 15) Mobile MicroMessenger/8';
const desktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605';
const route = (url, ua, mode, auto) => mobileHome(new URL(url, origin), ua, mode, auto);

test('网站仅对首页做设备识别，手动选择优先且保留旧书签', () => {
  for (const ua of [mobile, 'iPhone Safari', 'iPhone MicroMessenger']) {
    assert.equal(route('/', ua), true);
    assert.equal(route('/', ua, 'desktop'), false);
    assert.equal(route('/', ua, null, false), false);
  }
  assert.equal(route('/', desktop), false);
  assert.equal(route('/', desktop, 'mobile'), true);
  for (const url of ['/#ledger', '/#import', '/#register', '/m/', '/m/#/pages/dashboard/index', '/api/health', '/?preview=1']) {
    assert.equal(route(url, mobile, 'mobile'), false);
  }
});

async function webLogin() {
  const session = await issueUserSession('A', async () => {});
  const request = new Request(origin + '/api/users/login', {
    method: 'POST', headers: { 'X-Receipt-Web': '1', Origin: origin }
  });
  const response = await onRequest({ request, next: () => Response.json({ code: 0, data: { id: 'A', ...session } }) });
  const cookie = response.headers.get('set-cookie');
  const { data } = await response.json();
  return { data, cookie, session, headers: {
    Cookie: cookie.split(';')[0], Origin: origin, 'X-Receipt-Web': '1', 'X-Receipt-Session': data.sessionId
  } };
}

test('网页登录 7 天，凭据只通过同站安全 Cookie 返回，退出时撤销并过期', async () => {
  const { data, cookie, session, headers } = await webLogin();
  assert.ok(data.expiresAt - Date.now() <= 604800000);
  assert.ok(data.expiresAt - Date.now() > 604790000);
  assert.match(cookie, /^__Host-receipt=.+; Max-Age=604(799|800); Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  assert.ok(data.sessionId && !JSON.stringify(data).includes(session.token));
  const request = new Request(origin + '/api/users/logout', { method: 'POST', headers });
  const response = await onRequest({ request, next: r => {
    assert.equal(r.headers.get('authorization'), 'Bearer ' + session.token);
    return Response.json({ code: 0, data: null });
  } });
  assert.match(response.headers.get('set-cookie'), /Max-Age=0;/);
});

test('旧标签页、跨站请求和凭据混用不能执行网页写入，旧小程序独立使用 Bearer', async () => {
  const a = await webLogin();
  const b = await webLogin();
  const attempt = (h, method = 'POST') => browserRequest({ url: new URL('/api/receipts', origin), method, headers: new Headers(h) });
  assert.equal((await attempt({ ...a.headers, Cookie: b.headers.Cookie })).status, 401);
  assert.equal((await attempt({ ...a.headers, 'X-Receipt-Session': '' })).status, 401);
  assert.equal((await attempt({ ...a.headers, Origin: 'https://other.test' })).status, 403);
  assert.equal((await attempt({ ...a.headers, Authorization: 'Bearer x' })).status, 403);
  assert.equal((await attempt({ ...a.headers, 'Sec-Fetch-Site': 'cross-site' }, 'GET')).status, 403);
  assert.equal(await attempt({ Authorization: 'Bearer token' }), null);
  const original = new Request(origin + '/api/users/me', { headers: { Cookie: a.headers.Cookie } });
  await onRequest({ request: original, next: () => {
    assert.equal(original.headers.has('authorization'), false);
    return new Response('OK');
  } });
});

function memory() {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) };
}

test('刷新保留原提交编号，过期响应不能清掉新的收款或费用', () => {
  for (const kind of ['entry', 'cost', 'settings']) {
    const storage = memory();
    const first = pendingWrites(storage, kind);
    first.set('A', { payload: { requestId: 'first' } });
    const second = pendingWrites(storage, kind);
    assert.equal(second.get('A').payload.requestId, 'first');
    assert.equal(second.get('B'), null);
    assert.throws(() => second.set('A', { payload: { requestId: 'other' } }));
    second.remove('A', 'first');
    second.set('A', { payload: { requestId: 'next' } });
    first.remove('A', 'first');
    assert.equal(second.get('A').payload.requestId, 'next');
  }
  assert.deepEqual([0, 408, 503, 400, 409].map(isUncertain), [true, true, true, false, false]);
});

test('手机版和电脑版同时录入时，旧标签页不能覆盖或清掉新草稿', () => {
  const options = { storage: memory(), userId: 'A', defaults: { granularity: 'day', period: '2026-12-17', channel: 'cash' } };
  const mobile = createEntrySession(options), pc = createEntrySession(options);
  const draft = { ...pc.restore().form, amount: 15, people: 1 };
  assert.ok(mobile.saveDraft(draft));
  assert.equal(pc.hasConflict(), true);
  assert.equal(pc.saveDraft({ ...draft, amount: 25 }), false);
  pc.clearDraft();
  assert.equal(pc.restore().form.amount, 15);
  assert.equal(pc.hasConflict(), false);
});

test('两个网页入口和微信登录页不预填凭据，保留旧导入列名', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const page of ['client/src/App.vue', 'miniprogram/src/pages/login/index.vue']) {
    assert.doesNotMatch(read(page), /DEFAULT_(LOGIN_)?(ACCOUNT|PASSWORD)/);
  }
  assert.match(read('client/src/App.vue'), /'收款笔数', '收款人数', '笔数', '人数', 'people', 'count'/);
  assert.match(read('client/public/receipt-import-template.csv'), /收款笔数/);
  assert.equal(JSON.parse(read('miniprogram/src/manifest.json')).h5.router.base, '/m/');
});

test('网页 Cookie 以签发时间固定计时，重算剩余时间不会续期', async (t) => {
  const now = Date.UTC(2026, 11, 26);
  const clock = t.mock.method(Date, 'now', () => now);
  const session = await issueUserSession('A', async () => {});
  assert.equal(session.expiresAt, now + 7 * 86400000);
  clock.mock.mockImplementation(() => session.expiresAt - 1000);
  assert.match(sessionCookie(session.token, session.expiresAt), /Max-Age=1;/);
  clock.mock.mockImplementation(() => session.expiresAt);
  assert.match(sessionCookie(session.token, session.expiresAt), /Max-Age=0;/);
});

test('异常的待确认记录不会被覆盖，也不会作为新请求重发', () => {
  const storage = memory();
  const writes = pendingWrites(storage, 'entry');
  storage.setItem('receipt-pending:entry:A', '{');
  assert.throws(() => writes.get('A'), /核对账本/);
  assert.throws(() => writes.set('A', { payload: { requestId: 'new' } }), /核对账本/);
  assert.equal(storage.getItem('receipt-pending:entry:A'), '{');
  assert.equal(writes.get('B'), null);
});
