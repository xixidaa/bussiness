import { getCurrentInstance, nextTick, onBeforeUnmount, onMounted } from 'vue';

export function useChartCanvas(selector, draw) {
  const instance = getCurrentInstance().proxy;
  let active = false;
  let frame;

  function redraw() {
    if (!frame) return;
    const { ctx, width, height } = frame;
    ctx.clearRect(0, 0, width, height);
    draw(frame);
  }

  async function measure() {
    await nextTick();
    if (!active) return;
    uni.createSelectorQuery().in(instance).select(selector).fields({ node: true, size: true, rect: true }, (result) => {
      if (!active || !result?.node || !result.width || !result.height) return;
      const { node, width, height, left = 0 } = result;
      const ratio = uni.getWindowInfo().pixelRatio || 1;
      // #ifndef H5
      node.width = Math.round(width * ratio);
      node.height = Math.round(height * ratio);
      // #endif
      const ctx = node.getContext('2d');
      if (!ctx) return;
      let dashScale = 1;
      // #ifdef H5
      // uni-app 的 H5 Canvas 会设置像素缓冲区并缩放坐标，虚线长度需要单独换算。
      dashScale = ratio;
      // #endif
      // #ifndef H5
      ctx.scale(ratio, ratio);
      // #endif
      const setLineDash = (segments) => ctx.setLineDash(dashScale === 1 ? segments : segments.map(length => length * dashScale));
      frame = { ctx, width, height, left, setLineDash };
      redraw();
    }).exec();
  }

  onMounted(() => {
    active = true;
    measure();
    uni.onWindowResize(measure);
  });
  onBeforeUnmount(() => {
    active = false;
    frame = null;
    uni.offWindowResize(measure);
  });

  return { redraw, getFrame: () => frame };
}
