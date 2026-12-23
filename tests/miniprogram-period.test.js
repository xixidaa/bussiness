import test from 'node:test';
import assert from 'node:assert/strict';
import { formatLocalPeriod, openDayListInLedger, periodTimestamp, selectReceiptInLedger, takeLedgerFilter } from '../miniprogram/src/services/period.js';

test('Wot 日期选择值按本地日历往返日、月、年与闰日', () => {
  for (const [period, precision] of [
    ['2020-01-01', 'day'],
    ['2024-02-29', 'day'],
    ['2026-12', 'month'],
    ['2026', 'year']
  ]) {
    assert.equal(formatLocalPeriod(new Date(periodTimestamp(period)), precision), period);
  }
  const lastDay = new Date(2026, 11, 31, 23, 59);
  assert.equal(formatLocalPeriod(lastDay), '2026-12-31');
  assert.equal(periodTimestamp('2026-12-31'), new Date(2026, 11, 31).getTime());
});

test('编辑保存定位只消费一次成功提示，手动查看台账仅定位', () => {
  selectReceiptInLedger({ granularity: 'day', period: '2026-11-30', channel: 'wechat' }, { saved: true });
  assert.deepEqual(takeLedgerFilter(), { granularity: 'day', parentPeriod: '2026-11', channel: 'wechat', saved: true });
  assert.equal(takeLedgerFilter(), null);

  selectReceiptInLedger({ granularity: 'month', period: '2026-11', channel: 'cash' });
  assert.deepEqual(takeLedgerFilter(), { granularity: 'month', parentPeriod: '2026', channel: 'cash', saved: false });
});

test('今日入口定位到台账整月列表的指定展开日期且只消费一次', () => {
  openDayListInLedger('2026-12-23');
  assert.deepEqual(takeLedgerFilter(), { granularity: 'day', parentPeriod: '2026-12', expandDate: '2026-12-23' });
  assert.equal(takeLedgerFilter(), null);
});
