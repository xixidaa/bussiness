import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const page = read('../miniprogram/src/pages/business-analysis/index.vue');
const dashboard = read('../miniprogram/src/pages/dashboard/index.vue');
const pages = JSON.parse(read('../miniprogram/src/pages.json'));
const manifest = JSON.parse(read('../miniprogram/src/manifest.json'));
const composable = read('../miniprogram/src/services/business-analysis/use-business-analysis.js');
const loader = read('../miniprogram/src/services/business-analysis/load.js');
const simulation = read('../miniprogram/src/components/business-analysis/SimulationSection.vue');
const costEditor = read('../miniprogram/src/components/business-analysis/CostEditorSheet.vue');
const settingsSheet = read('../miniprogram/src/components/business-analysis/AnalysisSettingsSheet.vue');
const overview = read('../miniprogram/src/components/business-analysis/OverviewSection.vue');
const profitCard = read('../miniprogram/src/components/business-analysis/OverviewProfitCard.vue');
const metricsCards = read('../miniprogram/src/components/business-analysis/OverviewMetricsCards.vue');
const trendCard = read('../miniprogram/src/components/business-analysis/OverviewTrendCard.vue');
const channelCard = read('../miniprogram/src/components/business-analysis/OverviewChannelCard.vue');
const insightsCard = read('../miniprogram/src/components/business-analysis/OverviewInsightsCard.vue');
const chart = read('../miniprogram/src/components/ReceiptChart.vue');
const readme = read('../README.md');

test('注册独立经营分析路由，不新增底部导航', () => {
  const route = pages.pages.find((item) => item.path === 'pages/business-analysis/index');
  assert.ok(route);
  assert.equal(route.style.navigationBarTitleText, '经营分析');
  assert.equal(route.style.enablePullDownRefresh, true);
  assert.equal(pages.tabBar.list.some((item) => item.pagePath.includes('business-analysis')), false);
  assert.equal(pages.tabBar.list.length, 3);
});

test('看板顶部「经营报表」「经营分析」同级按钮，经营分析不是时间筛选 Tab', () => {
  assert.match(dashboard, /openReportMenu[^>]*>经营报表</);
  assert.match(dashboard, /openBusinessAnalysis[^>]*>经营分析</);
  assert.match(dashboard, /uni\.navigateTo\(\{ url: '\/pages\/business-analysis\/index' \}\)/);
  assert.doesNotMatch(dashboard, /周 \/ 月 \/ 年报表/);
  const heroTabs = dashboard.match(/const heroTabs = \[([\s\S]*?)\];/)?.[1] || '';
  assert.doesNotMatch(heroTabs, /经营分析/);
  assert.match(dashboard, /profit-analysis-link[\s\S]*经营分析 ›/);
});

test('经营分析页使用顶部四个 Tab 切换，默认经营概览', () => {
  const tabs = page.match(/const tabs = \[([\s\S]*?)\];/)?.[1] || '';
  const labels = ['经营概览', '收益对比', '成本费用', '模拟测算'];
  let cursor = -1;
  for (const label of labels) {
    const next = tabs.indexOf(label);
    assert.ok(next > cursor, `${label} 应按顺序出现在 Tab 中`);
    cursor = next;
  }
  assert.match(page, /const activeTab = ref\('overview'\)/);
  assert.match(page, /role="tablist"/);
  assert.match(page, /role="tab"/);
  assert.match(page, /:aria-selected="activeTab === tab\.value"/);
  assert.match(page, /v-if="activeTab === 'overview'"/);
  assert.match(page, /v-else-if="activeTab === 'returns'"/);
  assert.match(page, /v-else-if="activeTab === 'costs'"/);
  assert.match(page, /v-else-if="activeTab === 'simulation'"/);
  assert.match(page, /function selectTab\(tab\) \{[\s\S]*?activeTab\.value = tab;[\s\S]*?pageScrollTo\(\{ scrollTop: 0, duration: 0 \}\)[\s\S]*?\}/);
  assert.doesNotMatch(page, /createIntersectionObserver|visible\.returns/);
});

test('页面传递四个 Tab 需要的只读数据与保存回调', () => {
  assert.match(page, /:save-cost="saveCost"/);
  assert.match(page, /:save-settings="saveSettings"/);
  assert.match(page, /:set-owner-cost="setOwnerCost"/);
  assert.match(page, /:set-margin-bps="setMarginBps"/);
  assert.match(page, /:data="overview"/);
  assert.match(page, /:view="costsView"/);
  assert.match(page, /:view="simulationView"/);
});

test('切月/切用户竞态使用请求版本和会话保护，配置保存后刷新', () => {
  assert.match(composable, /version !== sequence\.value/);
  assert.match(composable, /version !== monthSequence/);
  assert.match(composable, /sessionUser\.value\?\.id !== session\.data\.id/);
  assert.match(composable, /token !== getSessionToken\(\)/);
  assert.match(composable, /async function saveConfig/);
  assert.match(composable, /saveConfig\('cost', payload, businessAnalysisApi.saveCost\)/);
  assert.match(composable, /saveConfig\('settings', payload, businessAnalysisApi.saveSettings\)/);
  assert.match(composable, /await reloadConfigs\(\)/);
  assert.match(loader, /createTrendBatcher/);
  assert.match(loader, /receiptItemsApi\.read/);
  assert.match(loader, /businessAnalysisApi\.costs/);
  assert.match(loader, /businessAnalysisApi\.settings/);
});

test('模拟分区不导入写接口，不修改正式配置或订单毛利', () => {
  assert.doesNotMatch(simulation, /businessAnalysisApi|saveCost|saveSettings|receiptApi\.create|receiptItemsApi\.write/);
  assert.match(simulation, /仅模拟测算，不写入/);
  assert.match(simulation, /目标收益/);
  assert.match(simulation, /盈亏平衡/);
});

test('成本编辑区分预算/实际支出，取消不写，保存前提示历史影响范围', () => {
  assert.match(costEditor, /saveBudget/);
  assert.match(costEditor, /clearBudget/);
  assert.match(costEditor, /saveActual/);
  assert.match(costEditor, /deleteActual/);
  assert.match(costEditor, /确认影响范围/);
  assert.match(costEditor, /继续保存/);
  assert.match(costEditor, /取消/);
  assert.match(costEditor, /同一类别当月有实际支出时/);
});

test('分析口径可配置缺失收入比例、兜底毛利率、营业天数和机会成本', () => {
  assert.match(settingsSheet, /未记录收入比例/);
  assert.match(settingsSheet, /兜底参考毛利率/);
  assert.match(settingsSheet, /计划营业天数/);
  assert.match(settingsSheet, /老板人工计入机会成本/);
  assert.match(settingsSheet, /采用 10%/);
  assert.match(settingsSheet, /留空表示继承上一级/);
});

test('弹层使用 wot-ui popup 的 modelValue 可见性契约', () => {
  assert.match(overview, /<wd-popup v-model="caliberVisible"/);
  assert.match(costEditor, /<wd-popup :model-value="visible"/);
  assert.match(settingsSheet, /<wd-popup :model-value="visible"/);
  assert.match(costEditor, /@update:model-value="\$emit\('update:visible', \$event\)"/);
});

test('方案 A 经营概览：紧凑工具条、经营构成、运营效率与本月要点', () => {
  assert.match(overview, /<overview-toolbar/);
  assert.match(overview, /<overview-profit-card/);
  assert.match(overview, /<overview-metrics-cards/);
  assert.match(overview, /<overview-trend-card/);
  assert.match(overview, /<overview-channel-card/);
  assert.match(overview, /<overview-insights-card/);
  assert.doesNotMatch(overview, /shortcut-row|shortcut-button|metric-three|metric-four/);
  assert.match(profitCard, /view\.coverage\.count\.width/);
  assert.match(profitCard, /view\.coverage\.sales\.width/);
  assert.match(profitCard, /view\.reference\.text/);
  assert.match(profitCard, /view\.unrecorded/);
  assert.match(metricsCards, /经营构成/);
  assert.match(metricsCards, /运营效率/);
  assert.match(metricsCards, /composition\.formula/);
  assert.match(trendCard, /trend-switch/);
  assert.match(trendCard, /:average-value="stats\.averageValue"/);
  assert.match(trendCard, /:highlight-index="stats\.peakIndex"/);
  assert.match(channelCard, /stack-bar/);
  assert.match(channelCard, /stack-segment--estimated/);
  assert.match(channelCard, /recordedShareText/);
  assert.match(insightsCard, /slice\(0, 3\)/);
  assert.match(insightsCard, /查看全部/);
  assert.match(insightsCard, /insight\.tag/);
  assert.match(insightsCard, /insight\.title/);
});

test('ReceiptChart 新增均线和峰值标注 props，默认不影响旧调用', () => {
  assert.match(chart, /averageValue:\s*\{\s*type:\s*Number,\s*default:\s*null\s*\}/);
  assert.match(chart, /highlightIndex:\s*\{\s*type:\s*Number,\s*default:\s*-1\s*\}/);
  assert.match(chart, /highlightLabel:\s*\{\s*type:\s*String,\s*default:\s*''\s*\}/);
  assert.match(chart, /labelFontSize:\s*\{\s*type:\s*Number,\s*default:\s*10\s*\}/);
});

test('README 版本号与 manifest 一致并说明经营概览方案 A', () => {
  assert.match(readme, /当前版本号 \*\*`1\.9\.1`\*\*/);
  assert.equal(manifest.versionName, '1.9.1');
  assert.equal(manifest.versionCode, '191');
  assert.match(readme, /经营概览按方案 A 重构/);
  assert.match(readme, /经营分析页改为顶部四个 Tab 切换/);
  assert.match(readme, /经营报表」「经营分析/);
});
