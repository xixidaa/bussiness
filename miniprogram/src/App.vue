<script>
import { startThemeMonitor } from './services/theme.js';

export default {
  onLaunch() {
    startThemeMonitor();
  }
};
</script>

<style lang="scss">
@use '@wot-ui/ui/styles/theme/index.scss';
@use '@wot-ui/ui/styles/theme/dark.scss' as wot-dark;

page,
.wd-root-portal.wot-theme-light {
  /* 与电脑端 styles.css 和 README 的基础层级同步。 */
  --ui-note: 13px;
  --ui-body: 14px;
  --ui-label: 15px;
  --ui-title: 17px;
  --ui-metric: 20px;
  --ui-weight-medium: 600;
  --ui-weight-bold: 700;
  --ui-leading: 1.55;
  --ui-gap-xs: 8rpx;
  --ui-gap-sm: 16rpx;
  --ui-gap: 24rpx;
  --ui-gutter: 24rpx;
  --ui-radius: 24rpx;
  --ui-radius-sm: 16rpx;
  --ui-up: #b42336;
  --ui-up-bg: #fbe9ec;
  --ui-down: #14753a;
  --ui-down-bg: #e7f4eb;
  --ui-explain: #795500;
  --ui-warning: #875000;
  --ui-risk: #b42336;
  --receipt-control-height: 44px;
  --receipt-control-font-size: var(--ui-body);
  --receipt-control-padding: 10px;
  --receipt-control-radius: 14rpx;
  --receipt-control-gap: 14rpx;
  --receipt-panel-padding: var(--ui-gap);

  /* 页面语义色：浅色为默认值，暗色在下方媒体查询中覆盖 */
  --app-bg: #eef3f1;
  --app-card: #fffdf8;
  --app-surface: #f7faf8;
  --app-surface-2: #edf3f0;
  --app-surface-3: #e3ebe8;
  --app-surface-4: #edf1f4;
  --app-tint-bg: #e6f2ed;
  --app-amount-bg: #dbf1ed;
  --app-amount-label: #006a61;
  --app-amount-text: #03192d;
  --app-field-bg: #f2f5f8;
  --app-tint-border: #d4e7e0;
  --app-insight-bg: #eaf3ef;
  --app-chip-bg: #d0ebe2;
  --app-chip-text: #124b43;
  --app-border: #dce5e2;
  --app-border-input: #d8e2df;
  --app-border-light: #edf2f1;
  --app-border-soft: #deebe6;
  --app-divider: #dce8e2;
  --app-text: #142334;
  --app-text-2: #33475a;
  --app-text-3: #40655d;
  --app-label: #263a49;
  --app-text-muted: #5c6c7d;
  --app-text-muted-2: #526473;
  --app-text-soft: #435b63;
  --app-text-green: #0f625a;
  --app-text-green-2: #154943;
  --app-link: #0f766e;
  --app-brand: #0f766e;
  --app-brand-strong: #0f625a;
  --app-brand-btn: #0f766e;
  --app-brand-btn-active: #0f625a;
  --app-brand-bg: #e6f2ed;
  --app-brand-bg-2: #eaf5f0;
  --app-brand-border: #c7e4d9;
  --app-brand-border-2: #c6dfd5;
  --app-brand-border-3: #82c3b2;
  --app-primary-1: #e1efeb;
  --app-primary-2: #d2e8df;
  --app-primary-3: #b4d9cd;
  --app-primary-4: #82c3b2;
  --app-primary-5: #3d9c8b;
  --app-primary-6: #0f766e;
  --app-primary-7: #0f625a;
  --app-primary-8: #145650;
  --app-primary-9: #154943;
  --app-primary-10: #103d37;
  --app-danger: var(--ui-risk);
  --app-danger-strong: #8f1d28;
  --app-danger-bg: #fbe9ec;
  --app-danger-bg-2: #fdf0f1;
  --app-danger-bg-3: #fff3f5;
  --app-danger-border: #eac4ce;
  --app-danger-border-2: #f7d7db;
  --app-danger-soft: #c47585;
  --app-success: #15803d;
  --app-success-strong: #17623a;
  --app-success-bg: #e7f4eb;
  --app-success-bg-2: #edf7f1;
  --app-success-border: #d3ebdc;
  --app-warn-text: var(--ui-warning);
  --app-warn-text-2: #7a4c00;
  --app-warn-text-3: #6e4a00;
  --app-warn-bg: #fff4d6;
  --app-warn-bg-2: #fff7e6;
  --app-warn-border: #f8e4b8;
  --app-warn-light: #ffd666;
  --app-hero-bg: linear-gradient(120deg, #154943, #176b60);
  --app-hero-2-bg: linear-gradient(120deg, #133f3c, #13665c);
  --app-hero-top: #10243a;
  --app-hero-bottom: #15574f;
  --app-hero-text: #d6eee8;
  --app-hero-text-2: #d7eee9;
  --app-hero-border: rgba(255, 255, 255, .28);
  --app-dash-page-bg: linear-gradient(180deg, #10243a 0rpx, #123e46 212rpx, #15574f 460rpx, #15574f 840rpx, #2b786b 895rpx, #72b5a4 955rpx, #c4e6db 1025rpx, #e8f5ef 1110rpx, #f6faf8 1260rpx, #ffffff 1380rpx);
  --app-mask: rgba(16, 36, 58, .18);
  --app-overlay-bg: rgba(255, 253, 248, .94);
  --app-overlay-border: rgba(220, 229, 226, .8);
  --app-overlay-shadow: 0 14rpx 48rpx rgba(16, 36, 58, .22);
  --app-detail-card-bg: radial-gradient(ellipse at left bottom, #e1f2ed 0%, transparent 55%),
    linear-gradient(120deg, #fff 45%, #f7fbf9);
  --app-detail-card-shadow: 0 3rpx 10rpx rgba(20, 73, 67, .05);
  --app-chart-details-bg: #f0f6f4;
  --app-report-bg: #e4f2ed;
  --app-report-border: #c7e4d9;
  --app-report-text: #154943;
  --app-report-label: #40655d;
  --app-report-pressed: #d2e8df;
  --app-insight-border: #69af9e;
  --app-insight-text: #174e47;
  --app-insight-meaning: #355b55;
  --app-insight-action-bg: rgba(255, 255, 255, .55);
  --app-bad-border: #c63943;
  --app-bad-bg: #fdf0f1;
  --app-bad-text: #8f1d28;
  --app-bad-tag-bg: #f7d7db;
  --app-bad-meaning: #7d3a3f;
  --app-warn-tone-border: #c58a16;
  --app-warn-tone-bg: #fff7e6;
  --app-warn-tone-text: #6e4a00;
  --app-warn-tone-tag-bg: #f8e4b8;
  --app-warn-tone-tag-text: #7a4c00;
  --app-good-border: #21864c;
  --app-good-bg: #edf7f1;
  --app-good-text: #154a2f;
  --app-good-tag-bg: #d3ebdc;
  --app-good-tag-text: #17623a;
  --app-good-meaning: #355b48;
  --app-white: #fff;
  --app-on-brand: #fffdf8;
  --app-delete: #c63943;
  --app-profit-bg: #f0f7f6;
  --app-placeholder-green: #55736c;
  --app-border-soft-2: #ccd9d4;
  --app-log-error-bg: #f4dbe3;
  --app-log-error-text: #86304a;
  --app-log-warn-bg: #f6ecd9;
  --app-log-warn-text: #8a5a10;
  --app-tip-icon-bg: #0f625a;
  --app-chip-selected-bg: #0f625a;
  --app-hero-error: #ffd1d8;

  --receipt-control-placeholder: var(--app-text-muted);
  --receipt-hint-color: var(--ui-explain);
  --receipt-hint-light-color: var(--app-warn-light);
  --wot-dialog-content-color: var(--receipt-hint-color);
  --wot-primary-1: var(--app-primary-1);
  --wot-primary-2: var(--app-primary-2);
  --wot-primary-3: var(--app-primary-3);
  --wot-primary-4: var(--app-primary-4);
  --wot-primary-5: var(--app-primary-5);
  --wot-primary-6: var(--app-primary-6);
  --wot-primary-7: var(--app-primary-7);
  --wot-primary-8: var(--app-primary-8);
  --wot-primary-9: var(--app-primary-9);
  --wot-primary-10: var(--app-primary-10);
  --wot-card-bg: var(--app-card);
  --wot-popup-bg: var(--app-card);
  --wot-card-radius: var(--ui-radius);
  --wot-card-shadow: none;
  --wot-card-margin-horizontal: 0;
  --wot-card-margin-bottom: 20rpx;
  --wot-card-content-color: var(--app-text);
  --wot-card-content-font-size: var(--ui-body);
  --wot-card-content-padding: var(--receipt-panel-padding);
  --wot-cell-bg: var(--app-surface);
  --wot-cell-value-color: var(--app-text);
  --wot-cell-placeholder-color: var(--receipt-control-placeholder);
  --wot-cell-arrow-color: var(--app-text-muted);
  --wot-cell-arrow-size: 28rpx;
  --wot-input-bg: var(--app-surface);
  --wot-input-inner-color: var(--wot-cell-value-color);
  --wot-input-inner-placeholder-color: var(--receipt-control-placeholder);
  --wot-textarea-bg: var(--app-surface);
  --wot-textarea-inner-color: var(--wot-cell-value-color);
  --wot-textarea-inner-placeholder-color: var(--receipt-control-placeholder);
  --wot-segmented-bg: var(--app-surface-2);
  --wot-segmented-item-bg-active: var(--app-card);
  --wot-segmented-item-color-active: var(--app-brand-strong);
}

@media (prefers-color-scheme: dark) {
  page,
  .wd-root-portal.wot-theme-light {
    @include wot-dark.dark-theme-vars;

    --app-bg: #0d1418;
    --app-card: #172127;
    --app-surface: #1d2a31;
    --app-surface-2: #22323a;
    --app-surface-3: #263840;
    --app-surface-4: #24323a;
    --app-tint-bg: #16332f;
    --app-amount-bg: #16332f;
    --app-amount-label: #5bcbb9;
    --app-amount-text: #e7eff2;
    --app-field-bg: #24323a;
    --app-tint-border: #2a4a44;
    --app-insight-bg: #19302d;
    --app-chip-bg: #1f4740;
    --app-chip-text: #b7ebe0;
    --app-border: #2b3b43;
    --app-border-input: #35474f;
    --app-border-light: #243239;
    --app-border-soft: #2a3c44;
    --app-divider: #2b3e46;
    --app-text: #e7eff2;
    --app-text-2: #b9c8d0;
    --app-text-3: #9dbfb7;
    --app-label: #c3d2d9;
    --app-text-muted: #93a6ae;
    --app-text-muted-2: #9fb0b8;
    --app-text-soft: #a7bcc4;
    --app-text-green: #5bcbb9;
    --app-text-green-2: #d5ece6;
    --app-link: #3fc4b2;
    --app-brand: #3fc4b2;
    --app-brand-strong: #5bcbb9;
    --app-brand-btn: #0f766e;
    --app-brand-btn-active: #0d655e;
    --app-brand-bg: #16332f;
    --app-brand-bg-2: #183630;
    --app-brand-border: #2c4f48;
    --app-brand-border-2: #2f564f;
    --app-brand-border-3: #3a7f73;
    --app-primary-1: #12302c;
    --app-primary-2: #163a35;
    --app-primary-3: #1d4a43;
    --app-primary-4: #256256;
    --app-primary-5: #2f8575;
    --app-primary-6: #2fb3a2;
    --app-primary-7: #45c7b6;
    --app-primary-8: #6ad6c8;
    --app-primary-9: #9be4da;
    --app-primary-10: #c8f1eb;
    --ui-up: #ff7d8c;
    --ui-up-bg: #3a1d24;
    --ui-down: #4cc97a;
    --ui-down-bg: #163323;
    --ui-explain: #f5c96a;
    --ui-warning: #f2b84b;
    --ui-risk: #ff7d8c;
    --app-danger: var(--ui-risk);
    --app-danger-strong: #ff9aa5;
    --app-danger-bg: #3a1d24;
    --app-danger-bg-2: #352027;
    --app-danger-bg-3: #3a2028;
    --app-danger-border: #5a2c37;
    --app-danger-border-2: #5e2f39;
    --app-danger-soft: #b85a6b;
    --app-success: #4cc97a;
    --app-success-strong: #6fd996;
    --app-success-bg: #163323;
    --app-success-bg-2: #163024;
    --app-success-border: #274a35;
    --app-warn-text: var(--ui-warning);
    --app-warn-text-2: #f5c463;
    --app-warn-text-3: #e8b64f;
    --app-warn-bg: #3b2f15;
    --app-warn-bg-2: #3a2d12;
    --app-warn-border: #5c4719;
    --app-warn-light: #ffd666;
    --app-hero-bg: linear-gradient(120deg, #0e322e, #12564e);
    --app-hero-2-bg: linear-gradient(120deg, #0d2c29, #104b44);
    --app-hero-top: #0c1720;
    --app-hero-bottom: #0f3d38;
    --app-hero-text: #cfe6e1;
    --app-hero-text-2: #cfe6e1;
    --app-hero-border: rgba(255, 255, 255, .2);
    --app-dash-page-bg: linear-gradient(180deg, #0c1720 0rpx, #0e2b30 212rpx, #0f3d38 460rpx, #0f3d38 840rpx, #154b44 895rpx, #1c5249 955rpx, #183e38 1025rpx, #122c29 1110rpx, #0f1e22 1260rpx, #0d1418 1380rpx);
    --app-mask: rgba(0, 0, 0, .55);
    --app-overlay-bg: rgba(23, 33, 39, .96);
    --app-overlay-border: rgba(43, 59, 67, .9);
    --app-overlay-shadow: 0 14rpx 48rpx rgba(0, 0, 0, .5);
    --app-detail-card-bg: radial-gradient(ellipse at left bottom, #1c3d38 0%, transparent 55%),
      linear-gradient(120deg, #1a252b 45%, #151f25);
    --app-detail-card-shadow: 0 3rpx 10rpx rgba(0, 0, 0, .25);
    --app-chart-details-bg: #131e24;
    --app-report-bg: #173632;
    --app-report-border: #2c4f48;
    --app-report-text: #d5ece6;
    --app-report-label: #9dbfb7;
    --app-report-pressed: #1e4540;
    --app-insight-border: #3f8f80;
    --app-insight-text: #cfeae4;
    --app-insight-meaning: #a8c6c0;
    --app-insight-action-bg: rgba(255, 255, 255, .08);
    --app-bad-border: #d4555f;
    --app-bad-bg: #352027;
    --app-bad-text: #ff9aa5;
    --app-bad-tag-bg: #5e2f39;
    --app-bad-meaning: #d79aa2;
    --app-warn-tone-border: #b8862a;
    --app-warn-tone-bg: #3a2d12;
    --app-warn-tone-text: #e8b64f;
    --app-warn-tone-tag-bg: #5c4719;
    --app-warn-tone-tag-text: #f5c463;
    --app-good-border: #3a9e63;
    --app-good-bg: #163024;
    --app-good-text: #8fe0a8;
    --app-good-tag-bg: #274a35;
    --app-good-tag-text: #6fd996;
    --app-good-meaning: #9dc2a8;
    --app-profit-bg: #16282a;
    --app-placeholder-green: #9dbfb7;
    --app-border-soft-2: #3a4d55;
    --app-log-error-bg: #3a222c;
    --app-log-error-text: #f09bb0;
    --app-log-warn-bg: #3a2f1b;
    --app-log-warn-text: #e6b25c;
    --app-tip-icon-bg: #0f766e;
    --app-chip-selected-bg: #0f766e;
    --app-hero-error: #ffb3be;

    --wot-primary-1: var(--app-primary-1);
    --wot-primary-2: var(--app-primary-2);
    --wot-primary-3: var(--app-primary-3);
    --wot-primary-4: var(--app-primary-4);
    --wot-primary-5: var(--app-primary-5);
    --wot-primary-6: var(--app-primary-6);
    --wot-primary-7: var(--app-primary-7);
    --wot-primary-8: var(--app-primary-8);
    --wot-primary-9: var(--app-primary-9);
    --wot-primary-10: var(--app-primary-10);
    --wot-button-primary-bg: var(--app-brand-btn);
    --wot-button-primary-bg-active: var(--app-brand-btn-active);
    --wot-filled-oppo: var(--app-card);
    --wot-filled-bottom: var(--app-surface-2);
    --wot-text-main: var(--app-text);
    --wot-text-secondary: var(--app-text-2);
    --wot-text-auxiliary: var(--app-text-muted);
    --wot-border-main: var(--app-border);
    --wot-border-light: var(--app-border-light);
    --wot-border-strong: var(--app-border-input);
  }
}

/* wot 组件 popup 经 root-portal 渲染时主题变量可能未继承，兜底强制不透明背景，避免弹窗透底 */
.wd-popup,
.wd-datetime-picker__popup,
.wd-select-picker__popup {
  background: var(--app-card) !important;
}

page {
  background: var(--app-bg);
  color: var(--app-text);
  font-size: var(--ui-body);
}

/* root-portal 弹窗脱离 page 继承链，统一继承主题文字色，避免暗色下出现默认黑字 */
.wd-root-portal {
  color: var(--app-text);
}

.screen {
  padding: var(--ui-gutter);
  padding-bottom: calc(var(--ui-gutter) + env(safe-area-inset-bottom));
}

.panel {
  background: var(--app-card);
  border: 1rpx solid var(--app-border);
  border-radius: var(--ui-radius);
  padding: var(--receipt-panel-padding);
  margin-bottom: var(--ui-gap);
}

.wot-panel {
  border: 1rpx solid var(--app-border);
}

.wot-panel-content { min-width: 0; }
.title { font-size: 36rpx; font-weight: 700; }
.muted { color: var(--app-text-muted); }
.receipt-hint { color: var(--receipt-hint-color); }
.quick-placeholder { color: var(--app-text-muted); font-weight: 400; }
.receipt-hint-light { color: var(--receipt-hint-light-color); }
.receipt-hint-box {
  display: block;
  margin-bottom: 16rpx;
  padding: 12rpx 18rpx;
  border-radius: 12rpx;
  background: var(--app-warn-bg);
  color: var(--ui-warning);
  font-size: var(--ui-note);
  font-weight: var(--ui-weight-medium);
  line-height: var(--ui-leading);
}
.error { color: var(--app-danger); }
.notice { padding: 18rpx 0; line-height: 1.5; }
.loading-notice { display: flex; align-items: center; gap: 14rpx; }

.actions {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  align-items: center;
  gap: 16rpx;
}

.field-label {
  display: block;
  margin-bottom: 8rpx;
  color: var(--app-label);
  font-size: var(--ui-note);
  font-weight: var(--ui-weight-medium);
}

.receipt-control-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--receipt-control-gap);
}

.wd-segmented.receipt-segmented {
  min-height: var(--receipt-control-height);
  --wot-segmented-padding: 3px;
  --wot-segmented-radius: var(--receipt-control-radius);
  --wot-segmented-item-font-size: var(--receipt-control-font-size);
  --wot-segmented-item-line-height: 1.4;
  --wot-segmented-item-padding: 4px 6rpx;

  .wd-segmented__item { flex-basis: auto; }

  .wd-segmented__item-label {
    overflow: visible;
    white-space: normal;
    overflow-wrap: anywhere;
    text-overflow: clip;
  }

  &.receipt-segmented-inline {
    display: inline-flex;
    width: auto;
    --wot-segmented-item-padding: 4px var(--receipt-control-padding);
  }
}

.receipt-input,
.picker-trigger {
  box-sizing: border-box;
  min-width: 0;
  min-height: var(--receipt-control-height);
  border: 1rpx solid var(--app-border-input);
  border-radius: var(--receipt-control-radius);
}

.receipt-input {
  &.wd-input {
    height: var(--receipt-control-height);
    --wot-input-padding: 0 var(--receipt-control-padding);
    --wot-input-inner-height: 100%;
    --wot-input-inner-font-size: var(--receipt-control-font-size);

    .wd-input__inner { min-width: 0; }
  }
  &.wd-textarea {
    --wot-textarea-padding: 7px var(--receipt-control-padding);
    --wot-textarea-inner-min-height: 28px;
    --wot-textarea-inner-font-size: var(--receipt-control-font-size);
    --wot-textarea-inner-line-height: 1.4;
  }
}

.picker-field { min-width: 0; }

.picker-trigger {
  --wot-cell-padding: 0 var(--receipt-control-padding);
  --wot-cell-value-font-size: var(--receipt-control-font-size);
  --wot-cell-value-line-height: 1.4;
  --wot-cell-placeholder-font-size: var(--wot-cell-value-font-size);
  --wot-cell-placeholder-line-height: var(--wot-cell-value-line-height);
  display: flex;
  align-items: center;

  .wd-cell__wrapper { flex: 1; min-width: 0; }
  .wd-cell__body { align-items: center; }
  .wd-cell__arrow-right { flex-shrink: 0; }

  &.picker-trigger-disabled {
    opacity: .55;
    pointer-events: none;
  }
}
/* #ifdef H5 */
/* Root portals start at 900. Keep the fixed H5 navigation below open sheets. */
uni-tabbar, .uni-tabbar, .uni-page-head { z-index: 800 !important; }
uni-page-refresh { z-index: 799 !important; }
uni-page-body { min-height: calc(100vh - var(--window-top) - var(--window-bottom)); }
/* #endif */
</style>
