import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthCalendar, filterLedgerRows, groupChannelTotals, groupDayRecords, quickRangeDates, requiredMonthScopes, shiftMonth
} from '../miniprogram/src/services/ledger.js';

const baseFilters = { start: '', end: '', remark: '', min: null, max: null };

test('filterLedgerRows 仅在传入 channels 时按渠道过滤', () => {
  const rows = [
    { id: 'w', period: '2026-12-23', channel: 'wechat', amount: 20, people: 2, remark: '' },
    { id: 'a', period: '2026-12-23', channel: 'alipay', amount: 30, people: 3, remark: '' }
  ];
  assert.equal(filterLedgerRows(rows, baseFilters).records.length, 2);
  assert.deepEqual(filterLedgerRows(rows, { ...baseFilters, channels: ['wechat'] }), {
    records: [rows[0]], amount: 20, people: 2
  });
});

test('快捷日期与月份偏移计算本地日期', () => {
  assert.deepEqual(quickRangeDates('today', '2026-12-23'), { dateMode: 'single', start: '2026-12-23', end: '2026-12-23' });
  assert.deepEqual(quickRangeDates('yesterday', '2026-12-23'), { dateMode: 'single', start: '2026-12-22', end: '2026-12-22' });
  assert.deepEqual(quickRangeDates('7d', '2026-12-23'), { dateMode: 'range', start: '2026-12-17', end: '2026-12-23' });
  assert.deepEqual(quickRangeDates('month', '2026-12-23'), { dateMode: 'single', start: '', end: '' });
  assert.deepEqual(quickRangeDates('7d', '2026-12-03'), { dateMode: 'range', start: '2026-11-27', end: '2026-12-03' });
  assert.equal(shiftMonth('2026-12', -12), '2025-12');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.deepEqual(requiredMonthScopes('2026-11-28', '2026-12-03'), ['2026-11', '2026-12']);
  assert.deepEqual(requiredMonthScopes('', ''), []);
});

test('按天聚合排序、渠道顺序与分位精度正确', () => {
  const groups = groupDayRecords([
    { id: '2', period: '2026-12-22', channel: 'wechat', amount: 50, people: 5, remark: '' },
    { id: '3', period: '2026-12-23', channel: 'cash', amount: 0.2, people: 1, remark: '' },
    { id: '1', period: '2026-12-23', channel: 'wechat', amount: 0.1, people: 1, remark: '' },
    { id: '4', period: '2026-12-23', channel: 'alipay', amount: 10, people: 2, remark: '' }
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].period, '2026-12-23');
  assert.equal(groups[0].label, '12月23日');
  assert.equal(groups[0].weekday, '周三');
  assert.deepEqual(groups[0].rows.map((row) => row.channel), ['wechat', 'alipay', 'cash']);
  assert.deepEqual(groups[0].channels, ['wechat', 'alipay', 'cash']);
  assert.equal(groups[0].amount, 10.3);
  assert.equal(groups[0].people, 4);
});

test('整月各渠道汇总按固定渠道顺序且金额精确', () => {
  const totals = groupChannelTotals([
    { channel: 'cash', amount: 0.2, people: 1 },
    { channel: 'alipay', amount: 20, people: 2 },
    { channel: 'wechat', amount: 0.1, people: 1 },
    { channel: 'cash', amount: 0.1, people: 2 }
  ]);
  assert.deepEqual(totals, [
    { channel: 'wechat', amount: 0.1, people: 1 },
    { channel: 'alipay', amount: 20, people: 2 },
    { channel: 'cash', amount: 0.3, people: 3 }
  ]);
  assert.deepEqual(groupChannelTotals([]), []);
});

test('月历周首周一、相对热力分档与未来日期规则', () => {
  const { cells } = buildMonthCalendar('2026-12', {
    '2026-12-01': 100,
    '2026-12-04': 500,
    '2026-12-05': 200,
    '2026-12-23': 800
  }, '2026-12-23');
  assert.equal(cells.length % 7, 0);
  assert.equal(cells[0].inMonth, false, '12月1日周二，周一首格为补位空格');
  assert.equal(cells[1].period, '2026-12-01');
  assert.equal(cells.find((cell) => cell.day === 23).period, '2026-12-23');

  const levels = Object.fromEntries(cells.filter((cell) => cell.inMonth).map((cell) => [cell.day, cell.level]));
  assert.equal(levels[23], 5, '最大金额日为最高档');
  assert.equal(levels[4], 4, '达到 0.625 落在 0.8 档');
  assert.equal(levels[5], 2, '0.25 落在 0.4 档');
  assert.equal(levels[1], 1, '0.125 落在 0.2 档');
  assert.equal(levels[2], 0, '无收款日期为 0 档');
  assert.equal(levels[24], 0, '未来日期不着色');
  assert.equal(cells.find((cell) => cell.day === 24).future, true);
  assert.equal(cells.find((cell) => cell.day === 23).future, false);
});
