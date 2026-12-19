<script>
export default {};
</script>

<style lang="scss">
@use '@wot-ui/ui/styles/theme/index.scss';

page,
.wd-root-portal.wot-theme-light {
  --receipt-control-height: 44px;
  --receipt-control-font-size: 14px;
  --receipt-control-padding: 10px;
  --receipt-control-radius: 14rpx;
  --receipt-control-gap: 14rpx;
  --receipt-control-placeholder: #667789;
  --receipt-panel-padding: 24rpx;
  --receipt-hint-color: #8a5a00;
  --receipt-hint-light-color: #ffd666;
  --wot-dialog-content-color: var(--receipt-hint-color);
  --wot-primary-1: #e1efeb;
  --wot-primary-2: #d2e8df;
  --wot-primary-3: #b4d9cd;
  --wot-primary-4: #82c3b2;
  --wot-primary-5: #3d9c8b;
  --wot-primary-6: #0f766e;
  --wot-primary-7: #0f625a;
  --wot-primary-8: #145650;
  --wot-primary-9: #154943;
  --wot-primary-10: #103d37;
  --wot-card-bg: #fffdf8;
  --wot-popup-bg: #fffdf8;
  --wot-card-radius: 24rpx;
  --wot-card-shadow: none;
  --wot-card-margin-horizontal: 0;
  --wot-card-margin-bottom: 20rpx;
  --wot-card-content-color: #142334;
  --wot-card-content-font-size: 28rpx;
  --wot-card-content-padding: var(--receipt-panel-padding);
  --wot-cell-bg: #f7faf8;
  --wot-cell-value-color: #142334;
  --wot-cell-placeholder-color: var(--receipt-control-placeholder);
  --wot-cell-arrow-color: #667789;
  --wot-cell-arrow-size: 28rpx;
  --wot-input-bg: #f7faf8;
  --wot-input-inner-color: var(--wot-cell-value-color);
  --wot-input-inner-placeholder-color: var(--receipt-control-placeholder);
  --wot-textarea-bg: #f7faf8;
  --wot-textarea-inner-color: var(--wot-cell-value-color);
  --wot-textarea-inner-placeholder-color: var(--receipt-control-placeholder);
  --wot-segmented-bg: #edf3f0;
  --wot-segmented-item-bg-active: #fffdf8;
  --wot-segmented-item-color-active: #0f625a;
}

/* wot 组件 popup 经 root-portal 渲染时主题变量可能未继承，兜底强制不透明背景，避免弹窗透底 */
.wd-popup,
.wd-datetime-picker__popup,
.wd-select-picker__popup {
  background: #fffdf8 !important;
}

page {
  background: #eef3f1;
  color: #142334;
  font-size: 28rpx;
}

.screen {
  padding: 28rpx;
  padding-bottom: calc(28rpx + env(safe-area-inset-bottom));
}

.panel {
  background: #fffdf8;
  border: 1rpx solid #dce5e2;
  border-radius: 24rpx;
  padding: var(--receipt-panel-padding);
  margin-bottom: 20rpx;
}

.wot-panel {
  border: 1rpx solid #dce5e2;
}

.wot-panel-content { min-width: 0; }
.title { font-size: 36rpx; font-weight: 700; }
.muted { color: #667789; }
.receipt-hint { color: var(--receipt-hint-color); }
.receipt-hint-light { color: var(--receipt-hint-light-color); }
.receipt-hint-box {
  display: block;
  margin-bottom: 16rpx;
  padding: 12rpx 18rpx;
  border-radius: 12rpx;
  background: #fff4d6;
  font-size: 25rpx;
  font-weight: 600;
  line-height: 1.5;
}
.error { color: #a52b46; }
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
  color: #263a49;
  font-size: 26rpx;
  font-weight: 600;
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
  border: 1rpx solid #d8e2df;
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
</style>
