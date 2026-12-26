<script setup>
import { getCurrentInstance, nextTick, onBeforeUnmount, onMounted, watch } from 'vue';
import { chartPalette, resolveChartColor, systemTheme } from '../../services/theme.js';
import { formatCompactMoney, formatSignedMoneyCents } from '../../services/business-analysis/money.js';

const props = defineProps({
  baselineCents: { type: Number, default: null },
  countEffectCents: { type: Number, default: null },
  ticketEffectCents: { type: Number, default: null },
  estimateEffectCents: { type: Number, default: null },
  currentCents: { type: Number, default: null }
});
const instance = getCurrentInstance().proxy;
let frame;
let disposed = false;

function niceStep(span) {
  if (!(span > 0)) return 1;
  const target = span / 3;
  const scale = 10 ** Math.floor(Math.log10(target));
  return ([1, 2, 2.5, 5, 10].find((candidate) => candidate >= target / scale) || 10) * scale;
}

function draw() {
  if (!frame) return;
  const { ctx, width, height } = frame;
  ctx.clearRect(0, 0, width, height);
  const baseline = props.baselineCents;
  const count = props.countEffectCents;
  const ticket = props.ticketEffectCents;
  const current = props.currentCents;
  if (![baseline, count, ticket, current].every(Number.isFinite)) return;
  const bars = [{ label: '上期', start: 0, end: baseline, kind: 'total', text: formatCompactMoney(baseline) }];
  function addEffect(label, change) {
    const start = bars[bars.length - 1].end;
    bars.push({ label, start, end: start + change, kind: 'delta', text: formatSignedMoneyCents(change) });
  }
  addEffect('笔数影响', count);
  addEffect('客单价影响', ticket);
  if (Number.isFinite(props.estimateEffectCents)) addEffect('估算变化', props.estimateEffectCents);
  bars.push({ label: '本期', start: 0, end: current, kind: 'total', text: formatCompactMoney(current) });
  const values = bars.flatMap((bar) => [bar.start, bar.end]);
  const minValue = Math.min(0, ...values);
  const maxValue = Math.max(0, ...values);
  const step = niceStep((maxValue - minValue) || 1);
  const topValue = Math.ceil(maxValue / step) * step;
  const bottomValue = Math.floor(minValue / step) * step;
  const divisions = Math.max(2, Math.round((topValue - bottomValue) / step));
  const padding = { left: 44, right: 10, top: 20, bottom: 34 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const bottom = height - padding.bottom;
  const y = (value) => bottom - (value - bottomValue) / ((topValue - bottomValue) || 1) * plotHeight;
  const dark = systemTheme.value === 'dark';
  const palette = chartPalette(dark);
  const group = plotWidth / bars.length;
  const barWidth = Math.min(54, group * 0.5);
  const xCenter = (index) => padding.left + group * (index + 0.5);
  ctx.font = '10px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = palette.grid;
  ctx.fillStyle = palette.axis;
  for (let index = 0; index <= divisions; index += 1) {
    const value = bottomValue + (topValue - bottomValue) * index / divisions;
    const lineY = y(value);
    ctx.beginPath();
    ctx.moveTo(padding.left, lineY);
    ctx.lineTo(width - padding.right, lineY);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(formatCompactMoney(Math.round(value)), padding.left - 5, lineY);
  }
  ctx.textAlign = 'center';
  bars.forEach((bar, index) => {
    const color = bar.kind === 'total'
      ? resolveChartColor('#0f766e', dark)
      : resolveChartColor(bar.end >= bar.start ? '#15803d' : '#b42336', dark);
    ctx.fillStyle = color;
    const top = Math.min(y(bar.start), y(bar.end));
    const barHeight = Math.max(2, Math.abs(y(bar.end) - y(bar.start)));
    ctx.fillRect(xCenter(index) - barWidth / 2, top, barWidth, barHeight);
    ctx.fillStyle = palette.axis;
    ctx.fillText(bar.label, xCenter(index), bottom + 16, group - 2);
    ctx.fillStyle = bar.kind === 'delta' ? color : palette.axis;
    ctx.font = '9px sans-serif';
    const change = bar.end - bar.start;
    const text = bar.kind === 'delta' && ctx.measureText(bar.text).width > group - 2
      ? (change > 0 ? '+' : '') + formatCompactMoney(change) : bar.text;
    ctx.fillText(text, xCenter(index), Math.max(10, top - 10), group - 2);
    ctx.font = '10px sans-serif';
    if (index < bars.length - 1) {
      ctx.strokeStyle = palette.guide;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xCenter(index) + barWidth / 2, y(bar.end));
      ctx.lineTo(xCenter(index + 1) - barWidth / 2, y(bar.end));
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });
}

async function measure() {
  await nextTick();
  if (disposed) return;
  uni.createSelectorQuery().in(instance).select('#revenue-waterfall-plot').fields({ node: true, size: true }, (result) => {
    if (disposed) return;
    if (!result?.node || !result.width || !result.height) return;
    const ratio = uni.getWindowInfo().pixelRatio;
    const { node, width, height } = result;
    node.width = Math.round(width * ratio);
    node.height = Math.round(height * ratio);
    const ctx = node.getContext('2d');
    ctx.scale(ratio, ratio);
    frame = { ctx, width, height };
    draw();
  }).exec();
}

onMounted(() => {
  measure();
  uni.onWindowResize(measure);
});
onBeforeUnmount(() => {
  disposed = true;
  frame = null;
  uni.offWindowResize(measure);
});
watch(() => [props.baselineCents, props.countEffectCents, props.ticketEffectCents, props.estimateEffectCents, props.currentCents, systemTheme.value], draw);
</script>

<template>
  <view class="waterfall-chart">
    <canvas id="revenue-waterfall-plot" type="2d" class="waterfall-canvas" />
  </view>
</template>

<style scoped>
.waterfall-chart { width: 100%; }
.waterfall-canvas { display: block; width: 100%; height: 320rpx; }
</style>
