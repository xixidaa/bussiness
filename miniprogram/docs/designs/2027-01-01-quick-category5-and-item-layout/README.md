# 记一笔快捷品类（5 个）与明细列表排版设计交付

## 最终确认稿（以此为准）

- **`design-final-category5.png`** — 记一笔快捷品类确认稿：5 个等宽宫格，默认「烟、白酒、啤酒、日用品、饮料」，标题右侧独立「全部 ›」入口。源文件：`confirmed-category5.html`。
- **`design-final-item-layout-a.png`** — 逐笔明细方案 A 确认版：品类标签放在右列、在「金额+时间 / 毛利+毛利率」**两行整体高度内垂直居中**，宽度加宽至 **88px（176rpx）**、高度 **32px（64rpx）**。源文件：`confirmed-item-a.html`。
- **`DEV_PLAN.md`** — 详细开发计划（改动文件、行级尺寸、最近 5 个替换规则、后端 LIMIT 5、测试计划、真机验收与发布步骤）。

## 早期对比稿（留档）

- `design-quick-category-5.png` / `quick-category5.html` — 5 快捷位初版对比稿
- `design-item-layout.png` / `item-layout.html` — 明细 A / B / C 三方案对比稿

## 重新渲染

```bash
node render.cjs
```

（输出 `design-final-category5.png` 与 `design-final-item-layout-a.png`，2x PNG。）
