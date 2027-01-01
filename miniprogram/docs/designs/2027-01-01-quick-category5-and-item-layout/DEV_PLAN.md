# 开发计划：记一笔快捷品类（5 个）与逐笔明细方案 A 调整版

> 状态：设计已确认，尚未开发。本计划供后续直接按步骤落地使用。

## 一、需求确认摘要

### 1. 记一笔「商品品类（选填）」快捷模块
- 快捷位由 **3 个调整为 5 个**，采用 **5 列等宽宫格**（图标在上、名称在下）。
- **默认顺序**：`烟、白酒、啤酒、日用品、饮料`。
- 「全部 ›」移到品类标题最右侧作为独立文字入口（点击打开现有「全部品类」面板），旁边保留浅灰「最近使用」提示；去掉原来混在品类里的「全部 ⌄」胶囊。
- 点一下直接回显，再点一次取消（选填可留空）；选中项为浅绿底 + 品牌绿边框 + 右上角小勾。
- 选中态下方显示轻量提示：「✓ 已选「xx」　再点一次取消」。
- 最近使用替换规则（5 个槽位）：
  - 尚未产生最近使用记录时，显示默认 5 个。
  - 实际保存带品类的收款后，最近使用按时间倒序排在前面，不足 5 个用默认 5 个里未出现的补齐，逐步替换默认项；最多保留最近 5 个（去重）。
  - **特殊兜底**：如果当前表单已选品类不在上述 5 个快捷位中（例如刚从「全部 ›」里选了一个不常用的品类），为了回显可见，把当前已选品类临时放在第 1 位并截取前 5 个（`[当前选中, ...快捷位前 4 个]`）；未保存前不写最近记录。

### 2. 逐笔明细列表（方案 A 调整确认版 · 跨两行整体居中）
- 每一行采用「三列两行」网格结构（外层统一 `align-items: center`），品类标签放在右列，**在左侧两行整体高度内垂直居中**，与左侧两行整体居中对齐：
  - 左列（固定宽 `92px` / `184rpx`）：
    - 第 1 行：收款金额 `¥20.00`（20px / 40rpx 加粗深色）。
    - 第 2 行：时间 `21:31`（12px / 24rpx 灰）。
  - 中列（弹性 `minmax(0,1fr)`）：
    - 第 1 行：`毛利` 小标签 + `¥3.18`（绿粗 16.5px / 33rpx）；未填毛利显示琥珀色「毛利未填」。
    - 第 2 行：`毛利率 5.00%`（12px / 24rpx 灰；未填毛利显示 `毛利率 —`）。
  - 右列（固定宽 `88px`）：品类胶囊 **`88px × 32px`**（小程序 **`176rpx × 64rpx`**），内含图标 + 名称（文字 13px / 26rpx 加粗居中），通过外层 `align-items: center` 自动在左、中两列两行总高度内垂直居中；固定宽保证所有胶囊右边缘对齐成一条直线，不随毛利长短漂移。
- 商品名（若存在）：在两行下方单独一行小字，左侧 3px 浅绿竖线（如 `软中华`）。
- 去掉明细卡片右侧的 `←` 左滑提示小图标（顶部工具条已有「左滑每笔可编辑或撤销」说明）；`wd-swipe-action` 左滑「编辑 / 撤销」手势与逻辑完全不变（左滑为整行向左平移露出按钮，不挤压卡片内部宽度）。

## 二、涉及文件与具体改动

### A. 后端 / 最近使用数量（需要同步改，否则最近记录只返回 3 条）
1. **`functions/_shared/categories.js`**
   - `listCategories()` 中查询最近使用的 SQL 将 `LIMIT 3` 改为 **`LIMIT 5`**。
   - 说明：`user_category_recent` 表存的就是完整历史，无需改表结构，只是查询条数从 3 改 5；旧版前端自己 `.slice(0, 3)` 不受影响，完全向后兼容。

### B. 共享规则（纯函数，便于测试）
2. **`shared/product-categories.js`**
   - `DEFAULT_QUICK_CATEGORY_NAMES` 改为：
     `['烟', '白酒', '啤酒', '日用品', '饮料']`
   - `resolveQuickCategories(categories, recent, limit = 5)` 的默认 `limit` 改为 **`5`**。
   - 规则保持不变（最近使用优先 → 默认 5 个中未出现的补齐 → 其余品类补齐，去重并截断到 `limit`）。

### C. 前端状态 service
3. **`miniprogram/src/services/product-categories.js`**
   - `applyPayload(data)` 中 `data.recent.slice(0, 3)` 改为 **`slice(0, 5)`**。
   - `rememberRecentCategory(categoryId)` 末尾 `.slice(0, 3)` 改为 **`.slice(0, 5)`**（保证保存成功到下一次接口返回前，本地最近 5 个也是准确的）。

### D. 记一笔 / 编辑单笔表单字段组件
4. **`miniprogram/src/components/ReceiptItemFields.vue`**
   - `visibleRecentCategories` computed 调用 `resolveQuickCategories(productCategories.value, recentCategories.value, 5)`；保留「当前选中不在快捷位时置顶插入前 5」的兜底逻辑。
   - 模板改动：
     - `.quick-category-head`：左侧 `商品品类（选填）` 不变；右侧改为 `<span>最近使用</span>`（浅灰）+ `<view class="quick-all-link" @tap="openCategoryPicker">全部 ›</view>`（品牌绿加粗文字链接）。点击 `全部 ›` 调原有 `openCategoryPicker()`。
     - 原右侧 `.quick-category-all`（带上下箭头的「全部 ⌄」胶囊）删除；同时移除底部独立那一行里多余的「全部」按钮（因为已移到右上角）。
     - 快捷项容器由 `.quick-category-row` 改为 5 列宫格 `.quick-category-grid`：
       - `display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14rpx;`
       - 每项 `.quick-cat-tile`：`height: 128rpx; border-radius: 22rpx; background: var(--app-surface); border: 1px solid var(--app-border); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6rpx;`
       - 图标 `<CategoryIcon size="50rpx" />`（25px），名称 `font-size: 23rpx` 或统一规范 `24rpx`（建议用 **24rpx** 符合现有字号规范），`overflow: hidden; max-width: 100%; white-space: nowrap;`（保证 3 字「日用品」不折行）。
       - 选中态：品牌绿边框 + 浅绿背景 + 右上角小绿勾 `.quick-category-check`（保留现有选中勾样式微调尺寸）。
       - 选中后在宫格下方显示 `.quick-cat-selected-note`：「✓ 已选「{{选中名称}}」　再点一次取消」。
     - `toggleRecent` 逻辑不变（已选再点清空为 `''`）。注意编辑单笔弹窗也复用 `ReceiptItemFields`：默认会同步获得 5 个快捷位宫格（与记一笔一致）；如需编辑弹窗保持原紧凑样式可用 prop 控制，但建议两处统一。

### E. 明细卡片组件
5. **`miniprogram/src/components/ReceiptItemSummary.vue`**
   - 模板按「三列两行整体居中」结构重写 `.item-line` 内部：
     - 删除原 `.item-grid` 与卡片末尾的 `<wd-icon name="arrow-left" ... />`（左滑仍由外层 `wd-swipe-action` 提供）。
     - 外层容器 `.item-r-grid`：`display: grid; grid-template-columns: 184rpx minmax(0, 1fr) 176rpx; align-items: center; column-gap: 16rpx;`
     - 第 1 个格子（左列上下两行）：金额 `.item-amt`（`font-size: 40rpx; font-weight: 800; line-height: 1.2;`）+ 时间 `.item-time`（`margin-top: 8rpx; font-size: 24rpx; color: var(--app-text-muted); line-height: 1.2;`）。
     - 第 2 个格子（中列上下两行）：第 1 行毛利标签 `毛利`（24rpx 灰）+ 金额（33rpx / 32rpx 绿粗，负毛利 `.item-loss` 红色；未填毛利显示琥珀色「毛利未填」26rpx）+ 第 2 行 `.item-rate`（`margin-top: 8rpx; font-size: 24rpx;` 显示 `毛利率 {{ rate }}`）。
     - 第 3 个格子（右列）：`.item-cat-wrap`（`display: flex; justify-content: flex-end; align-items: center;`）内放品类胶囊 `.item-cat`：`width: 176rpx; height: 64rpx; box-sizing: border-box; border-radius: 18rpx; background: var(--app-brand-bg); color: var(--app-brand-strong); display: flex; align-items: center; justify-content: center; gap: 8rpx; font-size: 26rpx; font-weight: 700; white-space: nowrap;`，图标 `size="36rpx"`。外层 `align-items: center` 使其自动在两行总高度内垂直居中。
     - 商品名 `.item-prod`（仅 `item.productName` 存在时）：放在 `.item-r-grid` 之后单独一行（`margin-top: 10rpx; font-size: 24rpx; color: var(--app-text-2);` 左侧浅绿小竖线）。
   - 外层 `.item-line` 的 `padding` 为 `16rpx 0`；字号统一使用 `24rpx` 及以上标准值（不用 23/25rpx），符合 `miniprogram-font-scale.test.js` 规范。

### F. 无需改动的文件
- `CategoryPickerSheet.vue`（「全部 ›」打开的「全部品类」面板已是 3 列紧凑网格、三行内不滚动，且品类顺序跟随商品管理排序，直接复用）。
- 台账页 `src/pages/ledger/index.vue`、明细列表容器 `LedgerReceiptItems.vue`（分页、左滑手势、核对渠道总额逻辑全部不动）。

## 三、测试更新计划

1. **`tests/product-categories.test.js`**
   - `resolveQuickCategories` 相关用例期望值更新为 5 个：
     - 空 recent → `['烟', '白酒', '啤酒', '日用品', '饮料']`
     - 部分 recent → 最近使用在前，默认未出现项补齐到 5 个
     - ≥5 条 recent → 严格取最近 5 个、去重、过滤已不存在品类
   - 最近使用接口用例：连续保存 6 个不同品类，断言 `GET /api/product-categories` 返回的 `recent` 长度为 **5** 且顺序为最近 5 个。
2. **`tests/miniprogram-product-categories.test.js`**
   - 快捷模块断言更新：
     - 使用 `resolveQuickCategories(..., 5)` 和 `repeat(5, minmax(0, 1fr))` 宫格样式
     - 标题右侧包含「最近使用」与「全部 ›」，不再包含 `>全部<` + 上下箭头胶囊
     - 选中态显示「再点一次取消」提示
   - 明细卡片断言更新：
     - 外层三列网格 `align-items: center` 且右列固定宽 `176rpx`，品类胶囊 `.item-cat` 位于右列并在两行高度内居中（`align-items: center`）
     - 胶囊宽度为 `176rpx`（88px）、高度 `64rpx`（32px），左列含金额与时间两行、中列含毛利与毛利率两行
     - 行内不再渲染 `arrow-left` 图标，但 `LedgerReceiptItems.vue` 仍保留 `<wd-swipe-action>`。
3. **`tests/miniprogram-quick-receipt-tip.test.js` / `miniprogram-receipt-item-edit.test.js`**
   - `miniprogram-receipt-item-edit.test.js` 中「逐笔摘要区分负毛利、零毛利和未填毛利」通过脚本取 `rate`：若本次把 `rate` 改为复用 `profitRateText` 则同步注入依赖，保持测试能取到 `rate` 或直接改用模板变量。
4. 运行全量测试 `npm test`（要求 0 失败），并执行 `npm run build:mp-weixin`、`npm run build:h5` 确认编译通过。
5. 用 H5 浏览器实测核对：
   - 记一笔无键盘与模拟键盘弹出两种状态下，5 宫格完整显示、底部「保存收款」不被遮挡；
   - 明细在 320px / 390px 宽度下品类胶囊均不换行、右边缘对齐、与金额第一行居中。

## 四、真机验收清单

- [ ] 从未选过品类的新账号，打开记一笔显示 `烟、白酒、啤酒、日用品、饮料` 5 个。
- [ ] 老账号（已有最近 3 个使用记录）打开记一笔：最近 3 个排在最前，后面由默认项补齐成 5 个；继续使用后逐步变为最近 5 个。
- [ ] 5 个快捷项点选回显、再点取消；从「全部 ›」选了第 6 个品类（如「零食」）后，回显在快捷区可见。
- [ ] 保存后明细列表正确显示品类胶囊；品类改名后明细标签同步新名称；不同长度毛利金额下标签右边缘对齐、与左侧两行整体垂直居中。
- [ ] 键盘弹出时全屏抽屉保存按钮仍然紧贴键盘上方；左滑明细仍能正常编辑、撤销。
- [ ] 深色模式下 5 宫格和品类胶囊背景/边框/文字颜色正常（均使用 `--app-*` 语义变量）。

## 五、发布建议

- 纯展示与查询条数调整，**无数据库表结构迁移**，后端 D1 的 `recent` LIMIT 改为 5 对旧客户端无影响（旧客户端只取前 3）。
- 版本号建议从 `1.9.1` 升至 **`1.9.2`**（`versionCode` `192`），同步更新 `README.md` 版本说明与 `manifest.json` 后重新构建。
- 上传小程序时版本号填 `1.9.2`。
