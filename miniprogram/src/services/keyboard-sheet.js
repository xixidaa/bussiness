import { computed, onMounted, onUnmounted, ref } from 'vue';

function readViewport() {
  try {
    const info = typeof uni.getWindowInfo === 'function' ? uni.getWindowInfo() : uni.getSystemInfoSync();
    const windowHeight = info.windowHeight || 0;
    const screenHeight = info.screenHeight || windowHeight;
    const statusBarHeight = info.statusBarHeight || 0;
    let navHeight = 44;
    if (typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function') {
      const menu = wx.getMenuButtonBoundingClientRect();
      if (menu && menu.height) navHeight = (menu.top - statusBarHeight) * 2 + menu.height;
    }
    // 页面视口底部到屏幕底部的距离（tabBar 与底部安全区），用于换算键盘真正遮挡弹窗的高度。
    const bottomOffset = Math.max(0, screenHeight - statusBarHeight - navHeight - windowHeight);
    return { windowHeight, bottomOffset };
  } catch (error) {
    return { windowHeight: 0, bottomOffset: 0 };
  }
}

/**
 * 底部弹窗键盘避让：把弹窗内容整体限制在键盘上方，并保持接近全屏的可用高度。
 * maxHeight 为弹窗总高上限，reserve 为滚动区外固定头部占用的高度，返回的 scrollStyle 绑定到弹窗内 scroll-view 上。
 */
export function useKeyboardSheet(options = {}) {
  const maxHeight = Number.isFinite(options.maxHeight) ? options.maxHeight : Infinity;
  const reserve = Number.isFinite(options.reserve) ? options.reserve : 0;
  const visual = typeof window === 'undefined' ? null : window.visualViewport;
  const viewport = ref(readViewport());
  const keyboardHeight = ref(0);
  const cover = computed(() => Math.max(0, keyboardHeight.value - viewport.value.bottomOffset));
  const sheetHeight = computed(() => {
    const available = viewport.value.windowHeight - cover.value - 12;
    const floor = reserve > 0 ? 160 : 260;
    return Math.max(floor, Math.min(available, maxHeight) - reserve);
  });
  const scrollStyle = computed(() => `height:${sheetHeight.value}px;margin-bottom:${cover.value}px;`);

  function onKeyboardHeightChange({ height }) {
    keyboardHeight.value = height || 0;
  }
  function updateVisualViewport() {
    if (!visual) return;
    const bottom = Math.max(0, window.innerHeight - visual.height - visual.offsetTop);
    viewport.value = { windowHeight: window.innerHeight, bottomOffset: 0 };
    keyboardHeight.value = bottom;
  }
  function onWindowResize() {
    if (visual) return updateVisualViewport();
    viewport.value = readViewport();
  }

  onMounted(() => {
    visual?.addEventListener('resize', updateVisualViewport);
    visual?.addEventListener('scroll', updateVisualViewport);
    updateVisualViewport();
    if (typeof wx !== 'undefined' && typeof wx.onKeyboardHeightChange === 'function') {
      wx.onKeyboardHeightChange(onKeyboardHeightChange);
    }
    if (typeof uni !== 'undefined' && typeof uni.onWindowResize === 'function') {
      uni.onWindowResize(onWindowResize);
    }
  });
  onUnmounted(() => {
    visual?.removeEventListener('resize', updateVisualViewport);
    visual?.removeEventListener('scroll', updateVisualViewport);
    if (typeof wx !== 'undefined' && typeof wx.offKeyboardHeightChange === 'function') {
      wx.offKeyboardHeightChange(onKeyboardHeightChange);
    }
    if (typeof uni !== 'undefined' && typeof uni.offWindowResize === 'function') {
      uni.offWindowResize(onWindowResize);
    }
  });

  return { keyboardHeight, cover, sheetHeight, scrollStyle };
}
