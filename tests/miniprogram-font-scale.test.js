import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const dashboard = await readFile(new URL('../miniprogram/src/pages/dashboard/index.vue', import.meta.url), 'utf8');
const ledger = await readFile(new URL('../miniprogram/src/pages/ledger/index.vue', import.meta.url), 'utf8');
const ledgerItems = await readFile(new URL('../miniprogram/src/components/LedgerReceiptItems.vue', import.meta.url), 'utf8');

function styleOf(source) {
  return source.match(/<style[^>]*>([\s\S]*?)<\/style>/)[1];
}

function fontSizeOf(style, selector) {
  const escaped = selector.replace(/[.*]/g, '\\$&');
  const match = style.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
  assert.ok(match, `未找到选择器 ${selector}`);
  const size = match[1].match(/font-size:\s*([^;]+)/);
  return size ? size[1] : null;
}

test('台账页与首页共用同一套区块标题与链接按钮字阶', () => {
  const dashStyle = styleOf(dashboard);
  const ledgerStyle = styleOf(ledger);
  assert.equal(fontSizeOf(ledgerStyle, '.sec-title'), fontSizeOf(dashStyle, '.sec-title'));
  assert.equal(fontSizeOf(ledgerStyle, '.link-btn'), fontSizeOf(dashStyle, '.link-btn'));
  assert.equal(fontSizeOf(ledgerStyle, '.sec-title'), 'var(--ui-title)');
  assert.equal(fontSizeOf(ledgerStyle, '.link-btn'), '28rpx');
});

test('台账主页面与逐笔明细弹层不再使用小于 24rpx 的散落字号，统一收敛到首页标签字阶', () => {
  const ledgerStyle = styleOf(ledger);
  const sizes = [...ledgerStyle.matchAll(/font-size:\s*([0-9.]+)rpx/g)].map((m) => Number(m[1]));
  for (const size of sizes) {
    assert.ok(size >= 22, `台账字号过小: ${size}rpx`);
    assert.ok(![20, 21, 23, 25].includes(size), `非首页字阶的字号: ${size}rpx`);
  }
  assert.equal(fontSizeOf(ledgerStyle, '.sec-sub'), '26rpx');
  assert.equal(fontSizeOf(ledgerStyle, '.day-week'), '26rpx');
  assert.equal(fontSizeOf(ledgerStyle, '.ch-sub'), '26rpx');
  assert.equal(fontSizeOf(ledgerStyle, '.m-chip'), '26rpx');
  assert.equal(fontSizeOf(ledgerStyle, '.q-tag'), '26rpx');

  const itemStyle = styleOf(ledgerItems);
  const itemSizes = [...itemStyle.matchAll(/font-size:\s*([0-9.]+)rpx/g)].map((m) => Number(m[1]));
  assert.ok(itemSizes.every((size) => size >= 24), `明细弹层存在过小字号: ${itemSizes}`);
});

test('今昨实时卡采用方案 A 玻璃质感，文字与涨跌胶囊适配深色背景', () => {
  const dashStyle = styleOf(dashboard);
  const cardRule = dashStyle.match(/\.overlay-card\s*\{([^}]*)\}/)[1];
  assert.ok(cardRule.includes('rgba(255,255,255,.14)'), '今昨卡背景为半透明白雾渐变');
  assert.ok(!cardRule.includes('var(--app-card)'), '今昨卡不再使用米白卡片底色');
  assert.equal(fontSizeOf(dashStyle, '.dual-v').replace(/rpx/, '') >= 44, true);
  assert.ok(dashStyle.match(/\.dual-v\s*\{[^}]*color:\s*#ffffff/));
  assert.ok(dashStyle.match(/\.dual-delta--up\s*\{[^}]*#ffb0ba/));
  assert.ok(dashStyle.match(/\.dual-delta--down\s*\{[^}]*#8be8b0/));
  assert.match(dashboard, /class="dual-delta" :class="'dual-delta--' \+ trendClass\(dayChange\)"/);
});

test('今昨实时卡采用方案 A 玻璃质感，文字与涨跌胶囊适配深色背景', () => {
  const dashStyle = styleOf(dashboard);
  const cardRule = dashStyle.match(/\.overlay-card\s*\{([^}]*)\}/)[1];
  assert.ok(cardRule.includes('rgba(255,255,255,.14)'), '今昨卡背景为半透明白雾渐变');
  assert.ok(!cardRule.includes('var(--app-card)'), '今昨卡不再使用米白卡片底色');
  assert.equal(fontSizeOf(dashStyle, '.dual-v').replace(/rpx/, '') >= 44, true);
  assert.ok(dashStyle.match(/\.dual-v\s*\{[^}]*color:\s*#ffffff/));
  assert.ok(dashStyle.match(/\.dual-delta--up\s*\{[^}]*#ffb0ba/));
  assert.ok(dashStyle.match(/\.dual-delta--down\s*\{[^}]*#8be8b0/));
  assert.match(dashboard, /class="dual-delta" :class="'dual-delta--' \+ trendClass\(dayChange\)"/);
});
