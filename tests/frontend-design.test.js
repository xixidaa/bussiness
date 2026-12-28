import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chartPalette } from '../miniprogram/src/services/theme.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const desktop = read('client/src/styles.css');
const phone = read('miniprogram/src/App.vue');
const readme = read('README.md');

function tokens(css) {
  return Object.fromEntries(Array.from(css.matchAll(/--([\w-]+):\s*([^;]+);/g), m => [m[1], m[2]]));
}
const light = tokens(phone.split('@media')[0]);
const dark = tokens(phone);
const pc = tokens(desktop);

function luminance(hex) {
  assert.match(hex, /^#[\da-f]{6}$/i);
  const channels = hex.slice(1).match(/../g).map(part => {
    const n = parseInt(part, 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

test('电脑、手机、图表与 README 采用相同方向色，风险和涨跌独立', () => {
  for (const key of ['ui-up', 'ui-down', 'ui-risk', 'ui-warning', 'ui-explain']) {
    assert.equal(pc[key], light[key]);
    for (const theme of [light, dark]) assert.ok(readme.includes(theme[key].toUpperCase()));
  }
  for (const theme of [light, dark]) {
    const palette = chartPalette(theme === dark);
    assert.equal(palette.up, theme['ui-up']);
    assert.equal(palette.down, theme['ui-down']);
    assert.notEqual(palette.up, palette.down);
    assert.notEqual(theme['ui-explain'], theme['ui-warning']);
  }
  const waterfall = read('miniprogram/src/components/business-analysis/RevenueWaterfallChart.vue');
  assert.match(waterfall, /bar.end > bar.start \? palette.up : bar.end < bar.start \? palette.down : palette.axis/);
});

test('浅色、深色下的涨跌、说明、警告及风险文字与常用底色对比度至少为 4.5', () => {
  for (const theme of [light, dark, pc]) {
    const pairs = {
      'ui-up': 'ui-up-bg', 'ui-down': 'ui-down-bg',
      'ui-warning': theme === pc ? 'ui-warning-bg' : 'app-warn-bg',
      'ui-risk': theme === pc ? 'ui-risk-bg' : 'app-danger-bg',
      'ui-explain': theme === pc ? 'bg' : 'app-warn-bg-2'
    };
    for (const [key, bg] of Object.entries(pairs)) {
      for (const surface of [bg, theme === pc ? 'panel' : 'app-card', theme === pc ? 'panel-soft' : 'app-surface']) {
        const a = luminance(theme[key]);
        const b = luminance(theme[surface]);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        assert.ok(ratio >= 4.5, key + ' / ' + surface + ' = ' + ratio);
      }
    }
  }
});

test('标准文字和区块间距保留跨端设计基准', () => {
  for (const theme of [light, pc]) {
    assert.equal(theme['ui-body'], '14px');
    assert.equal(theme['ui-note'], '13px');
    assert.equal(theme['ui-weight-bold'], '700');
  }
  assert.equal(light['ui-title'], '17px');
  assert.equal(pc['ui-title'], '20px');
  assert.equal(light['ui-gutter'], '24rpx');
  assert.equal(light['ui-gap'], '24rpx');
  assert.equal(pc['ui-gap'], '16px');
});
