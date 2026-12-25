<script setup>
import { getCurrentInstance, nextTick, onBeforeUnmount, onMounted, watch } from 'vue';
import { chartPalette, resolveChartColor, systemTheme } from '../../services/theme.js';
import { formatCompactMoney } from '../../services/business-analysis/money.js';

const props = defineProps({
  labels: { type: Array, default: () => [] },
  revenue: { type: Array, default: () => [] },
  profit: { type: Array, default: () => [] },
  rate: { type: Array, default: () => [] },
  forecast: { type: Array, default: () => [] }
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
  const count = props.labels.length;
  if (!count) return;
  const padding = { left: 44, right: 42, top: 26, bottom: 28 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const bottom = height - padding.bottom;
  const dark = systemTheme.value === 'dark';
  const palette = chartPalette(dark);
  const leftValues = [...props.revenue, ...props.profit].filter(Number.isFinite);
  const rightValues = props.rate.filter(Number.isFinite);
  const leftMin = Math.min(0, ...leftValues);
  const leftMaxRaw = Math.max(0, ...leftValues);
  const leftMax = leftMaxRaw === leftMin ? leftMin + 1 : leftMaxRaw;
  const leftStep = niceStep(leftMax - leftMin);
  const leftTop = Math.ceil(leftMax / leftStep) * leftStep;
  const leftBottom = Math.floor(leftMin / leftStep) * leftStep;
  const leftDivisions = Math.max(2, Math.round((leftTop - leftBottom) / leftStep));
  const rightMin = Math.min(0, ...rightValues);
  const rightMaxRaw = Math.max(0, ...rightValues);
  const rightStep = niceStep((rightMaxRaw - rightMin) || 10);
  const rightTop = Math.ceil((rightMaxRaw || 10) / rightStep) * rightStep;
  const rightBottom = Math.floor(rightMin / rightStep) * rightStep;
  const rightDivisions = Math.max(2, Math.round((rightTop - rightBottom) / rightStep));
  const divisions = Math.max(leftDivisions, rightDivisions);
  const leftSpan = (leftTop - leftBottom) || 1;
  const rightSpan = (rightTop - rightBottom) || 1;
  const yLeft = (value) => bottom - (value - leftBottom) / leftSpan * plotHeight;
  const yRight = (value) => bottom - (value - rightBottom) / rightSpan * plotHeight;
  const group = plotWidth / count;
  const xCenter = (index) => padding.left + group * (index + 0.5);

  ctx.font = '10px sans-serif';
  ctx.lineWidth = 1;
  ctx.fillStyle = palette.axis;
  ctx.strokeStyle = palette.grid;
  ctx.textBaseline = 'middle';
  for (let index = 0; index <= divisions; index += 1) {
    const lineY = bottom - plotHeight * index / divisions;
    ctx.beginPath();
    ctx.moveTo(padding.left, lineY);
    ctx.lineTo(width - padding.right, lineY);
    ctx.stroke();
    const leftValue = leftBottom + leftSpan * index / divisions;
    ctx.textAlign = 'right';
    ctx.fillText(formatCompactMoney(Math.round(leftValue * 100)), padding.left - 5, lineY);
    const rightValue = rightBottom + rightSpan * index / divisions;
    ctx.textAlign = 'left';
    ctx.fillText(`${Number(rightValue.toFixed(1))}%`, width - padding.right + 5, lineY);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = palette.axis;
  props.labels.forEach((label, index) => {
    ctx.fillText(String(label).slice(-2), xCenter(index), bottom + 15);
  });

  const barWidth = Math.min(17, group * 0.25);
  const gap = Math.max(2, barWidth * 0.22);
  const colors = {
    revenue: resolveChartColor('#0f766e', dark),
    profit: resolveChartColor('#2563eb', dark)
  };
  props.labels.forEach((_, index) => {
    const values = [
      { value: props.revenue[index], color: colors.revenue, offset: -(barWidth + gap) / 2 },
      { value: props.profit[index], color: colors.profit, offset: (barWidth + gap) / 2 }
    ];
    const forecast = Boolean(props.forecast[index]);
    values.forEach(({ value, color, offset }) => {
      if (!Number.isFinite(value)) return;
      const top = yLeft(value);
      const zero = yLeft(0);
      ctx.save();
      ctx.globalAlpha = forecast ? 0.55 : 1;
      ctx.fillStyle = color;
      ctx.fillRect(xCenter(index) + offset - barWidth / 2, Math.min(top, zero), barWidth, Math.abs(zero - top));
      if (forecast) {
        ctx.globalAlpha = 1;
        ctx.setLineDash([3, 2]);
        ctx.strokeStyle = color;
        ctx.strokeRect(xCenter(index) + offset - barWidth / 2, Math.min(top, zero), barWidth, Math.abs(zero - top));
      }
      ctx.restore();
    });
    if (forecast) {
      ctx.fillStyle = palette.axis;
      ctx.textAlign = 'center';
      ctx.font = '9px sans-serif';
      ctx.fillText('预测', xCenter(index), Math.max(10, padding.top - 10));
      ctx.font = '10px sans-serif';
    }
  });

  const lineColor = resolveChartColor('#b45309', dark);
  ctx.strokeStyle = lineColor;
  ctx.fillStyle = lineColor;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let started = false;
  props.rate.forEach((value, index) => {
    if (!Number.isFinite(value)) {
      started = false;
      return;
    }
    const x = xCenter(index);
    const y = yRight(value);
    if (started) ctx.lineTo(x, y);
    else {
      ctx.moveTo(x, y);
      started = true;
    }
  });
  ctx.stroke();
  props.rate.forEach((value, index) => {
    if (!Number.isFinite(value)) return;
    ctx.beginPath();
    ctx.arc(xCenter(index), yRight(value), 3.2, 0, Math.PI * 2);
    ctx.fill();
  });
}

async function measure() {
  await nextTick();
  if (disposed) return;
  uni.createSelectorQuery().in(instance).select('#returns-combo-plot').fields({ node: true, size: true }, (result) => {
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
watch(() => [props.labels, props.revenue, props.profit, props.rate, props.forecast, systemTheme.value], draw);
</script>

<template>
  <view class="combo-chart">
    <view class="combo-legend">
      <text class="legend-item"><text class="legend-swatch legend-revenue" />营业额</text>
      <text class="legend-item"><text class="legend-swatch legend-profit" />经营收益</text>
      <text class="legend-item"><text class="legend-swatch legend-rate" />收益率（右轴）</text>
      <text v-if="forecast.some(Boolean)" class="legend-item muted">虚线柱为预测</text>
    </view>
    <canvas id="returns-combo-plot" type="2d" class="combo-canvas" />
  </view>
</template>

<style scoped>
.combo-chart { width: 100%; }
.combo-legend { display: flex; flex-wrap: wrap; gap: 10rpx 18rpx; margin-bottom: 4rpx; color: var(--app-text-muted); font-size: 22rpx; }
.legend-item { display: inline-flex; align-items: center; gap: 6rpx; }
.legend-swatch { width: 16rpx; height: 16rpx; border-radius: 4rpx; display: inline-block; }
.legend-revenue { background: #0f766e; }
.legend-profit { background: #2563eb; }
.legend-rate { background: #b45309; }
.combo-canvas { display: block; width: 100%; height: 380rpx; }
</style>
