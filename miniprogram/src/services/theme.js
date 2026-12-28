import { ref } from 'vue';

function readSystemTheme() {
  try {
    const info = typeof wx !== 'undefined' && wx.getAppBaseInfo ? wx.getAppBaseInfo() : uni.getSystemInfoSync();
    return info && info.theme === 'dark' ? 'dark' : 'light';
  } catch (error) {
    return 'light';
  }
}

export const systemTheme = ref('light');
let started = false;

export function startThemeMonitor() {
  if (started) return;
  started = true;
  if (typeof window !== 'undefined' && window.matchMedia) {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => { systemTheme.value = query.matches ? 'dark' : 'light'; };
    update();
    query.addEventListener?.('change', update);
    return;
  }
  systemTheme.value = readSystemTheme();
  if (typeof wx !== 'undefined' && typeof wx.onThemeChange === 'function') {
    wx.onThemeChange(({ theme }) => {
      systemTheme.value = theme === 'dark' ? 'dark' : 'light';
    });
  }
}

export function chartPalette(dark) {
  if (dark) {
    return {
      up: '#ff7d8c', down: '#4cc97a',
      axis: '#8ea3ab',
      grid: '#26363e',
      guide: '#4a6069',
      areaTop: 'rgba(63,196,178,0.24)',
      areaBottom: 'rgba(63,196,178,0.03)',
      pointFill: '#172127'
    };
  }
  return {
    up: '#b42336', down: '#14753a',
    axis: '#5c6c7d',
    grid: '#e3ebe8',
    guide: '#a3b8b3',
    areaTop: 'rgba(15,118,110,0.19)',
    areaBottom: 'rgba(15,118,110,0.02)',
    pointFill: '#fffdf8'
  };
}

// 画布无法读取 CSS 变量，暗色下把图表和渠道颜色统一提亮。
const DARK_SERIES_COLORS = {
  '#0f766e': '#3fc4b2',
  '#0f625a': '#6ad6c8',
  '#69af9e': '#5bc9b7',
  '#21864c': '#52c97d',
  '#2563eb': '#7aa0ff',
  '#b85a10': '#e69a52',
  '#7c3aed': '#b290f7',
  '#b45309': '#e69a52',
  '#be3455': '#f06a86',
  '#036678': '#3aa5bd',
  '#4d7c0f': '#8fbc45',
  '#92400e': '#c98a4b'
};

export function resolveChartColor(color, dark) {
  if (!dark) return color;
  return DARK_SERIES_COLORS[color] || color;
}
