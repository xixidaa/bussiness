<script setup>
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, watch } from 'vue';
import { chartPalette, resolveChartColor, systemTheme } from '../../services/theme.js';
import { formatCompactMoney } from '../../services/business-analysis/money.js';

const props = defineProps({
  labels: { type: Array, default: () => [] },
  revenue: { type: Array, default: () => [] },
  estimatedRevenue: { type: Array, default: () => [] },
  profit: { type: Array, default: () => [] },
  rate: { type: Array, default: () => [] },
  forecast: { type: Array, default: () => [] }
});
const emit = defineEmits(['select']);
const hasEstimates = computed(() => props.estimatedRevenue.some(value => value > 0));
const hasProfit = computed(() => props.profit.some(Number.isFinite));
const hasRate = computed(() => props.rate.some(Number.isFinite));

function plotPadding() {
  return { left: 44, right: hasRate.value ? 42 : 12, top: 22, bottom: 24 };
}
function selectYear(event) {
  if (!frame || !props.labels.length) return;
  const touch = event.changedTouches?.[0];
  const x = touch?.clientX != null ? touch.clientX - frame.left : (touch?.x ?? event.detail?.x);
  if (!Number.isFinite(x)) return;
  const { left, right } = plotPadding();
  const index = Math.floor((x - left) * props.labels.length / (frame.width - left - right));
  if (index >= 0 && index < props.labels.length) emit('select', index);
}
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
  const padding = plotPadding();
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
  const divisions = hasRate.value ? Math.max(leftDivisions, rightDivisions) : leftDivisions;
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
    if (hasRate.value) {
      const rightValue = rightBottom + rightSpan * index / divisions;
      ctx.textAlign = 'left';
      ctx.fillText(`${Number(rightValue.toFixed(1))}%`, width - padding.right + 5, lineY);
    }
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = palette.axis;
  props.labels.forEach((label, index) => {
    ctx.fillText(String(label).slice(0, 4).slice(group < 38 ? -2 : 0), xCenter(index), bottom + 15);
  });

  const barWidth = hasProfit.value ? Math.min(17, group * 0.25) : Math.min(26, group * 0.45);
  const gap = Math.max(2, barWidth * 0.22);
  const colors = {
    revenue: resolveChartColor('#0f766e', dark),
    profit: resolveChartColor('#2563eb', dark)
  };
  props.labels.forEach((_, index) => {
    const values = [
      { value: props.revenue[index], estimate: props.estimatedRevenue[index], color: colors.revenue, offset: hasProfit.value ? -(barWidth + gap) / 2 : 0 },
      { value: props.profit[index], color: colors.profit, offset: (barWidth + gap) / 2 }
    ];
    const forecast = Boolean(props.forecast[index]);
    values.forEach(({ value, color, offset, estimate }) => {
      if (!Number.isFinite(value)) return;
      const top = yLeft(value);
      const zero = yLeft(0);
      ctx.save();
      ctx.globalAlpha = forecast ? 0.55 : 1;
      ctx.fillStyle = color;
      ctx.fillRect(xCenter(index) + offset - barWidth / 2, Math.min(top, zero), barWidth, Math.abs(zero - top));
      if (estimate > 0) {
        ctx.fillStyle = resolveChartColor('#7c3aed', dark);
        ctx.fillRect(xCenter(index) + offset - barWidth / 2, top, barWidth, yLeft(value - estimate) - top);
      }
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
  uni.createSelectorQuery().in(instance).select('#returns-combo-plot').fields({ node: true, size: true, rect: true }, (result) => {
    if (disposed) return;
    if (!result?.node || !result.width || !result.height) return;
    const ratio = uni.getWindowInfo().pixelRatio;
    const { node, width, height } = result;
    node.width = Math.round(width * ratio);
    node.height = Math.round(height * ratio);
    const ctx = node.getContext('2d');
    ctx.scale(ratio, ratio);
    frame = { ctx, width, height, left: result.left || 0 };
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
watch(() => [props.labels, props.revenue, props.estimatedRevenue, props.profit, props.rate, props.forecast, systemTheme.value], draw);
</script>

<template>
  <view class="combo-chart">
    <view class="combo-legend">
      <text class="legend-item"><text class="legend-swatch legend-revenue" />营业额</text>
      <text v-if="hasEstimates" class="legend-item"><text class="legend-swatch legend-estimate" />含未记录收入估算</text>
      <text v-if="hasProfit" class="legend-item"><text class="legend-swatch legend-profit" />经营收益</text>
      <text v-if="hasRate" class="legend-item"><text class="legend-swatch legend-rate" />收益率（右轴）</text>
      <text v-if="forecast.some(Boolean)" class="legend-item muted">虚线柱为预测</text>
    </view>
    <canvas id="returns-combo-plot" type="2d" class="combo-canvas" @tap="selectYear" />
  </view>
</template>

<style scoped>
.combo-chart { width: 100%; }
.combo-legend { display: flex; flex-wrap: wrap; gap: 10rpx 18rpx; margin-top: 12rpx; color: var(--app-text-muted); font-size: 22rpx; }
.legend-item { display: inline-flex; align-items: center; gap: 6rpx; }
.legend-swatch { width: 16rpx; height: 16rpx; border-radius: 4rpx; display: inline-block; }
.legend-revenue { background: #0f766e; }
.legend-estimate { background: #7c3aed; }
.legend-profit { background: #2563eb; }
.legend-rate { background: #b45309; }
.combo-canvas { display: block; width: 100%; height: 340rpx; }
</style>
