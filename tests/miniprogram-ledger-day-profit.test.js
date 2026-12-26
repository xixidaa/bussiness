import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupDayRecords } from '../miniprogram/src/services/ledger.js';

const page = readFileSync(new URL('../miniprogram/src/pages/ledger/index.vue', import.meta.url), 'utf8');
const row = (channel, itemProfitCents) => ({
  id: channel, period: '2026-12-23', channel, amount: 100, people: 1, remark: '', itemProfitCents
});

test('按天聚合汇总已录入渠道毛利，并区分部分与完整', () => {
  const partial = groupDayRecords([
    row('wechat', 1200), row('alipay', 300), row('cash', null)
  ])[0];
  assert.equal(partial.profitCents, 1500);
  assert.equal(partial.profitCount, 2);
  assert.equal(partial.profitPartial, true);
  const complete = groupDayRecords([
    row('wechat', 1200), row('alipay', 300)
  ])[0];
  assert.equal(complete.profitCents, 1500);
  assert.equal(complete.profitPartial, false);
});

test('零毛利计入汇总，全部未录为 null', () => {
  const zero = groupDayRecords([row('wechat', 0)])[0];
  assert.equal(zero.profitCents, 0);
  assert.equal(zero.profitCount, 1);
  assert.equal(zero.profitPartial, false);
  const missing = groupDayRecords([row('wechat', null), row('alipay', undefined)])[0];
  assert.equal(missing.profitCents, null);
  assert.equal(missing.profitCount, 0);
  assert.equal(missing.profitPartial, false);
});

test('按天卡片与日历单日明细都展示当日毛利及部分已录提示', () => {
  assert.match(page, /class="day-sub"[\s\S]*class="day-profit-chip"[\s\S]*当日毛利[\s\S]*group\.profitCents/);
  assert.match(page, /group\.profitPartial[\s\S]*部分已录/);
  assert.match(page, /selectedDayGroup\.profitCents/);
  assert.match(page, /class="sel-day-profit-row"[\s\S]*当日毛利/);
});

test('渠道简称与收款笔数同组，右侧展示当日毛利', () => {
  const topStart = page.indexOf('<view class="day-head-top">');
  const subStart = page.indexOf('<view class="day-sub">', topStart);
  const headEnd = page.indexOf('class="channel-list"', subStart);
  assert.ok(topStart >= 0 && subStart > topStart && headEnd > subStart);
  const topBlock = page.slice(topStart, subStart);
  const subBlock = page.slice(subStart, headEnd);
  assert.match(topBlock, /class="day-date"[\s\S]*class="day-total"/);
  assert.doesNotMatch(topBlock, /mini-tags/);
  assert.match(subBlock, /class="day-receipts">\s*<text class="day-sub-count"[^<]*<\/text>\s*<view [^>]*class="mini-tags"[\s\S]*class="day-profit-chip"/);
  assert.match(page, /\.day-receipts\s*\{[^}]*white-space: nowrap/);
});
