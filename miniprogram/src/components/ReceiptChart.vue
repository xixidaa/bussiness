<script setup>
import { getCurrentInstance, nextTick, onBeforeUnmount, onMounted, watch } from 'vue';
import { chartPalette, resolveChartColor, systemTheme } from '../services/theme.js';

const props = defineProps({
  labels: { type: Array, default: () => [] },
  series: { type: Array, default: () => [] },
  slices: { type: Array, default: () => [] },
  mode: { type: String, default: 'trend' },
  bars: { type: Boolean, default: false },
  area: { type: Boolean, default: true },
  selectable: { type: Boolean, default: true },
  selectedIndex: { type: Number, default: -1 },
  labelFontSize: { type: Number, default: 10 },
  averageValue: { type: Number, default: null },
  highlightIndex: { type: Number, default: -1 },
  highlightLabel: { type: String, default: '' }
});
const emit = defineEmits(['select']);
const instance = getCurrentInstance().proxy;
const defaultPadding = { left: 41, right: 9, top: 12, bottom: 26 };
let frame;
let disposed = false;

function labelValue(value) {
  if (value < 0) return '−' + labelValue(-value);
  if (value >= 100000000) return `${Number((value / 100000000).toPrecision(2))}亿`;
  if (value >= 10000) return `${Number((value / 10000).toPrecision(2))}万`;
  return String(Number(value.toFixed(2)));
}

function drawTrend({ ctx, width, height }) {
  const padding = props.labelFontSize >= 12
    ? { ...defaultPadding, left: 48, bottom: 30 }
    : defaultPadding;
  const count = props.labels.length;
  if (!count) return;
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const bottom = height - padding.bottom;
  const values = props.series.flatMap(({ points }) => points.map(({ value }) => value)).filter(Number.isFinite);
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(minimum < 0 ? 0 : 3, ...values);
  const target = (maximum - minimum) / 3;
  const scale = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate >= target / scale) * scale;
  const below = Math.ceil(-minimum / step);
  const divisions = Math.max(3, below + Math.ceil(maximum / step));
  const lowest = -below * step;
  const interval = plotWidth / count;
  const x = (index) => padding.left + interval * (index + 0.5);
  const y = (value) => bottom - (value - lowest) / (step * divisions) * plotHeight;

  const dark = systemTheme.value === 'dark';
  const palette = chartPalette(dark);
  ctx.font = `${props.labelFontSize}px sans-serif`;
  ctx.lineWidth = 1;
  ctx.fillStyle = palette.axis;
  ctx.strokeStyle = palette.grid;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let index = 0; index <= divisions; index++) {
    const level = (index - below) * step;
    const lineY = y(level);
    ctx.beginPath();
    ctx.moveTo(padding.left, lineY);
    ctx.lineTo(width - padding.right, lineY);
    ctx.stroke();
    ctx.fillText(labelValue(level), padding.left - 6, lineY);
  }

  if (!props.bars && props.averageValue != null && Number.isFinite(props.averageValue)) {
    const averageY = y(props.averageValue);
    if (averageY >= padding.top && averageY <= bottom) {
      ctx.save();
      ctx.strokeStyle = resolveChartColor('#d2993f', dark);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(padding.left, averageY);
      ctx.lineTo(width - padding.right, averageY);
      ctx.stroke();
      ctx.restore();
    }
  }

  const indices = new Set(Array.from({ length: Math.min(5, count) }, (_, index) =>
    count === 1 ? 0 : Math.round(index * (count - 1) / (Math.min(5, count) - 1))));
  ctx.textAlign = 'center';
  for (const index of indices) ctx.fillText(props.labels[index], x(index), bottom + 15);

  if (props.selectedIndex >= 0 && props.selectedIndex < count) {
    ctx.strokeStyle = palette.guide;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x(props.selectedIndex), padding.top);
    ctx.lineTo(x(props.selectedIndex), bottom);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  props.series.forEach(({ points, color, dashed = false }, seriesIndex) => {
    const lineColor = resolveChartColor(color, dark);
    const todayIndex = points.findIndex(({ isToday }) => isToday);
    const solidEnd = todayIndex > 0 ? todayIndex - 1 : count - 1;
    ctx.fillStyle = lineColor;
    ctx.strokeStyle = lineColor;
    if (props.bars) {
      const barWidth = Math.min(30, interval * 0.68 / props.series.length);
      const offset = (seriesIndex - (props.series.length - 1) / 2) * barWidth;
      points.forEach((point, index) => {
        if (!Number.isFinite(point.value)) return;
        ctx.fillStyle = resolveChartColor(point.color ?? color, dark);
        const barTop = y(point.value);
        ctx.fillRect(x(index) + offset - barWidth / 2, Math.min(barTop, y(0)), barWidth - 2, Math.abs(y(0) - barTop));
      });
      return;
    }

    if (dashed) {
      // 去年同期对比线：整段虚线绘制，跳过空值点断连，不画数据点圆点。
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      for (let index = 0; index < count; index += 1) {
        const value = points[index]?.value;
        if (!Number.isFinite(value)) continue;
        if (Number.isFinite(points[index - 1]?.value)) ctx.lineTo(x(index), y(value));
        else ctx.moveTo(x(index), y(value));
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (props.area && seriesIndex === 0 && points.every(({ value }) => Number.isFinite(value))) {
      const fill = ctx.createLinearGradient(0, padding.top, 0, bottom);
      fill.addColorStop(0, palette.areaTop);
      fill.addColorStop(1, palette.areaBottom);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(x(0), y(0));
      points.forEach(({ value }, index) => ctx.lineTo(x(index), y(value)));
      ctx.lineTo(x(count - 1), y(0));
      ctx.closePath();
      ctx.fill();
    }

    const baseWidth = seriesIndex === 0 ? 2.5 : 1.7;
    ctx.lineWidth = baseWidth;
    ctx.lineJoin = 'round';
    // 实线画到今日前一日为止；今日末段单独用虚线，避免被实线覆盖。
    ctx.beginPath();
    for (let index = 0; index <= solidEnd; index += 1) {
      const value = points[index]?.value;
      if (!Number.isFinite(value)) continue;
      if (Number.isFinite(points[index - 1]?.value)) ctx.lineTo(x(index), y(value));
      else ctx.moveTo(x(index), y(value));
    }
    ctx.stroke();

    ctx.fillStyle = lineColor;
    points.forEach(({ value, hasData, isToday }, index) => {
      const isolated = !Number.isFinite(points[index - 1]?.value) && !Number.isFinite(points[index + 1]?.value);
      if (!Number.isFinite(value) || (!isToday && index !== props.selectedIndex && (!hasData || (count > 12 && !isolated)))) return;
      ctx.beginPath();
      ctx.arc(x(index), y(value), index === props.selectedIndex ? 4 : 2.3, 0, Math.PI * 2);
      if (isToday) {
        ctx.fillStyle = palette.pointFill;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = lineColor;
        ctx.lineWidth = baseWidth;
      } else {
        ctx.fill();
      }
    });

    if (todayIndex > 0 && Number.isFinite(points[todayIndex]?.value) && Number.isFinite(points[todayIndex - 1]?.value)) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = baseWidth;
      ctx.beginPath();
      ctx.moveTo(x(todayIndex - 1), y(points[todayIndex - 1].value));
      ctx.lineTo(x(todayIndex), y(points[todayIndex].value));
      ctx.stroke();
      ctx.restore();
    }
  });

  if (!props.bars && props.highlightIndex >= 0 && props.highlightIndex < count) {
    const point = props.series[0]?.points?.[props.highlightIndex];
    const value = point?.value;
    if (Number.isFinite(value)) {
      const px = x(props.highlightIndex);
      const py = y(value);
      const color = resolveChartColor(props.series[0]?.color ?? '#0f766e', dark);
      ctx.save();
      ctx.fillStyle = palette.pointFill;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (props.highlightLabel) {
        ctx.font = `${props.labelFontSize}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const textWidth = ctx.measureText(props.highlightLabel).width;
        const bubbleWidth = Math.min(width - padding.left - padding.right, textWidth + 14);
        const bubbleHeight = 20;
        const bubbleX = Math.max(padding.left, Math.min(width - padding.right - bubbleWidth, px - bubbleWidth / 2));
        const bubbleY = Math.max(2, py - 29);
        const radius = 5;
        ctx.fillStyle = dark ? '#e7f0ed' : '#103c3e';
        ctx.beginPath();
        ctx.moveTo(bubbleX + radius, bubbleY);
        ctx.lineTo(bubbleX + bubbleWidth - radius, bubbleY);
        ctx.quadraticCurveTo(bubbleX + bubbleWidth, bubbleY, bubbleX + bubbleWidth, bubbleY + radius);
        ctx.lineTo(bubbleX + bubbleWidth, bubbleY + bubbleHeight - radius);
        ctx.quadraticCurveTo(bubbleX + bubbleWidth, bubbleY + bubbleHeight, bubbleX + bubbleWidth - radius, bubbleY + bubbleHeight);
        ctx.lineTo(bubbleX + radius, bubbleY + bubbleHeight);
        ctx.quadraticCurveTo(bubbleX, bubbleY + bubbleHeight, bubbleX, bubbleY + bubbleHeight - radius);
        ctx.lineTo(bubbleX, bubbleY + radius);
        ctx.quadraticCurveTo(bubbleX, bubbleY, bubbleX + radius, bubbleY);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = dark ? '#103c3e' : '#ffffff';
        ctx.fillText(props.highlightLabel, bubbleX + bubbleWidth / 2, bubbleY + bubbleHeight / 2 + 0.5);
      }
      ctx.restore();
    }
  }
}

function drawShare({ ctx, width, height }) {
  const x = width / 2;
  const y = height / 2;
  const radius = Math.min(width, height) * 0.38;
  const total = props.slices.reduce((sum, item) => sum + item.value, 0);
  const turn = Math.PI * 2;
  let angle = -Math.PI / 2;

  const dark = systemTheme.value === 'dark';
  ctx.lineWidth = Math.max(8, radius * 0.27);
  ctx.strokeStyle = chartPalette(dark).grid;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, turn);
  ctx.stroke();

  for (const item of props.slices) {
    if (item.value <= 0) continue;
    const end = angle + (item.value / total) * turn;
    ctx.strokeStyle = resolveChartColor(item.color, dark);
    ctx.beginPath();
    ctx.arc(x, y, radius, angle, end);
    ctx.stroke();
    angle = end;
  }
}

function render() {
  if (!frame) return;
  frame.ctx.clearRect(0, 0, frame.width, frame.height);
  if (props.mode === 'share') drawShare(frame);
  else drawTrend(frame);
}

async function measure() {
  await nextTick();
  if (disposed) return;
  uni.createSelectorQuery().in(instance).select('#receipt-plot').fields({ node: true, size: true }, (result) => {
    if (disposed) return;
    if (!result?.node || !result.width || !result.height) {
      console.error('初始化看板图表失败', props.mode);
      return;
    }
    const { node, width, height } = result;
    const ratio = uni.getWindowInfo().pixelRatio;
    node.width = Math.round(width * ratio);
    node.height = Math.round(height * ratio);
    const ctx = node.getContext('2d');
    ctx.scale(ratio, ratio);
    frame = { ctx, width, height };
    render();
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

watch(() => [
  props.labels, props.series, props.slices, props.bars, props.area, props.selectedIndex, props.labelFontSize,
  props.averageValue, props.highlightIndex, props.highlightLabel, systemTheme.value
], render);
</script>

<template>
  <view class="receipt-chart" :class="{ 'receipt-chart--share': mode === 'share' }">
    <canvas id="receipt-plot" type="2d" class="receipt-chart__canvas" />
    <view v-if="mode === 'trend' && selectable" class="receipt-chart__targets">
      <view v-for="(label, index) in labels" :key="index" class="receipt-chart__target" :aria-label="label" @tap="emit('select', index)" />
    </view>
  </view>
</template>

<style scoped>
.receipt-chart { position: relative; height: 318rpx; }
.receipt-chart--share { height: 202rpx; }
.receipt-chart__canvas { display: block; width: 100%; height: 100%; }
.receipt-chart__targets {
  position: absolute;
  z-index: 1;
  top: 0;
  right: 9px;
  bottom: 0;
  left: 41px;
  display: flex;
}
.receipt-chart__target { flex: 1; }
</style>
