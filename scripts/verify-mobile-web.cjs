// Exercise the real, local Pages API. Drop only the response to the first receipt write.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL(process.env.QA_BASE_URL || 'http://127.0.0.1:8798');
if (process.env.QA_ISOLATED_ENV !== '1' || !['127.0.0.1', 'localhost'].includes(base.hostname)) {
  throw new Error('请使用本机的独立测试数据库，并设置 QA_ISOLATED_ENV=1');
}

async function verify(browser) {
  const ctx = await browser.newContext({
    baseURL: base.origin, viewport: { width: 390, height: 844 }, deviceScaleFactor: 4,
    isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
  });
  // Capture the browser's drawing coordinates after uni-app has applied its DPI scaling.
  await ctx.addInitScript(() => {
    const { clearRect, fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      delete this.canvas.dataset.dateLabelFits;
      return clearRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (/^\d{2}-\d{2}$/.test(text)) {
        const { a, d, e, f } = this.getTransform();
        const center = a * x + e;
        const halfText = a * this.measureText(text).width / 2;
        const baseline = d * y + f;
        const { width, height, dataset } = this.canvas;
        dataset.dateLabelFits = String(center - halfText >= 0 && center + halfText <= width
          && baseline > height * 0.8 && baseline < height);
      }
      return fillText.call(this, text, x, y, ...rest);
    };
  });
  await ctx.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  const name = 'qa-' + randomUUID().slice(0, 12);
  const password = randomUUID();
  const registered = await ctx.request.post('/api/users', { data: { name, password }, maxRedirects: 0 });
  assert.equal(registered.status(), 200, '无法创建临时测试账号');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  const visibleText = text => page.getByText(text, { exact: true }).filter({ visible: true }).first();
  const tap = text => visibleText(text).click();
  const inputs = page.locator('input:visible');
  await page.goto('/');
  await page.waitForURL('**/m/**');
  await inputs.nth(0).fill(name);
  await inputs.nth(1).fill(password);
  await tap('登录');
  await visibleText('今日明细 ›').waitFor();
  const cookie = (await ctx.cookies()).find(c => c.name === '__Host-receipt');
  assert(cookie?.httpOnly && cookie.secure && cookie.sameSite === 'Lax');
  assert(Math.abs(cookie.expires - Date.now() / 1000 - 604800) < 30);
  const sessionId = await page.evaluate(() => localStorage.getItem('receipt-web-account-v1'));
  assert(sessionId && !sessionId.includes(cookie.value));

  await tap('切换电脑版');
  await visibleText('切换手机版').waitFor();
  await page.goto('/');
  await tap('切换手机版');
  await tap('今日明细 ›');
  await page.locator('.q-tag.on').getByText('今天').waitFor();
  await page.reload();
  await page.locator('.q-tag.on').getByText('今天').waitFor();
  await tap('筛选');
  for (const [index, title] of ['选择指定日期', '选择结束日期'].entries()) {
    if (index) await tap('日期区间');
    await page.locator('.fs-grid-cell .picker-trigger').nth(index).click();
    await visibleText(title).waitFor();
    const picker = page.locator('.wd-datetime-picker__popup:visible').last();
    await picker.getByText('2020年', { exact: true }).first().waitFor();
    await picker.getByText('取消', { exact: true }).click();
  }
  await tap('关闭');
  await tap('录入');
  await inputs.nth(0).fill('107.85');
  await inputs.nth(1).fill('3');
  await page.locator('textarea:visible').first().fill('QA');
  await page.waitForFunction(() => Object.keys(localStorage).some(k =>
    k.startsWith('merchant-receipt-draft-v3:') && localStorage.getItem(k).includes('107.85')));
  await page.reload();
  await visibleText('已恢复草稿').waitFor();
  assert.equal(await inputs.nth(0).inputValue(), '107.85');

  const writes = [];
  let firstStatus;
  await page.route('**/api/receipts', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    writes.push(route.request().postDataJSON());
    if (writes.length > 1) return route.continue();
    const response = await route.fetch({ maxRedirects: 0 });
    firstStatus = response.status();
    await route.abort();
  });
  await tap('保存');
  await visibleText('重试保存').waitFor();
  assert.equal(firstStatus, 200);
  await page.reload();
  await tap('重试保存');
  await page.waitForFunction(() => !Object.keys(localStorage).some(k => k.startsWith('receipt-pending:entry:')));
  assert.equal(writes.length, 2);
  assert(writes[0].requestId);
  assert.deepEqual(writes[0], writes[1]);
  const { granularity, period, channel } = writes[0];
  const result = await ctx.request.get('/api/receipts/single', {
    params: { granularity, period, channel }, maxRedirects: 0,
    headers: { 'X-Receipt-Web': '1', 'X-Receipt-Session': sessionId }
  });
  const { data } = await result.json();
  assert.equal(data.length, 1);
  assert.equal(data[0].amount, 107.85);
  assert.equal(data[0].people, 3);

  // Exercise the old mini program's bearer contract separately from the browser cookie.
  const miniLogin = await ctx.request.post('/api/users/login', {
    data: { account: name, password }, maxRedirects: 0
  });
  const { data: mini } = await miniLogin.json();
  assert(mini.token && !mini.sessionId);
  const headers = { Authorization: 'Bearer ' + mini.token };
  const updated = await ctx.request.put('/api/receipts/' + data[0].id, {
    headers, maxRedirects: 0,
    data: { ...writes[0], requestId: randomUUID(), amount: 109.65, expectedUpdatedAt: data[0].updatedAt }
  });
  assert.equal(updated.status(), 200);
  await tap('台账');
  await page.getByText('109.65', { exact: false }).first().waitFor();
  const savedProfit = await ctx.request.post('/api/daily-profits', {
    headers, maxRedirects: 0,
    data: { action: 'save', period, profit: '12.50', expectedUpdatedAt: null, requestId: randomUUID() }
  });
  assert.equal(savedProfit.status(), 200);
  await page.goto('/m/#/pages/dashboard/index');
  await page.reload();
  await tap('毛利');
  await visibleText('毛利趋势').waitFor();
  await page.locator('.receipt-chart__canvas canvas[data-date-label-fits="true"]').first().waitFor();
  await page.goto('/#import');
  await visibleText('切换手机版').waitFor();
  assert.equal(new URL(page.url()).hash, '#import');
  const other = await ctx.newPage();
  await other.goto('/m/');
  await other.getByText('注销', { exact: true }).first().click();
  await visibleText('登录系统').waitFor();
  assert(!(await ctx.cookies()).some(c => c.name === cookie.name));
  const miniProfile = await ctx.request.get('/api/users/me', { headers, maxRedirects: 0 });
  assert.equal((await miniProfile.json()).data.id, mini.id);
  const miniLogout = await ctx.request.post('/api/users/logout', { headers, maxRedirects: 0 });
  assert.equal(miniLogout.status(), 200);
  assert.deepEqual(errors, []);
  console.log('手机与电脑共享登录、今日筛选、日期选择、草稿、同编号重试、实际入账、微信接口回写、高分屏毛利轴标签、跨页退出及会话独立性通过');
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE });
  try { await verify(browser); } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
