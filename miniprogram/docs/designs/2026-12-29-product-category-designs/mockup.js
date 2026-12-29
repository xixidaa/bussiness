const CATS = [
  { name: '烟', badge: '烟', tone: 'sand' },
  { name: '酒', badge: '酒', tone: 'rose' },
  { name: '日用品', badge: '用', tone: 'blue' },
  { name: '饮料', badge: '饮', tone: 'aqua' },
  { name: '零食', badge: '零', tone: 'orange' },
  { name: '其他', badge: '他', tone: 'gray' }
];

const ICON = {
  chevronDown: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>`,
  chevronRight: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8 6 12.5"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 5L8 12l6.5 7"/></svg>`,
  close: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>`,
  pencil: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16.5h3.5L16 8a2.1 2.1 0 0 0-3-3L4.5 13.5 4 16.5z"/><path d="M11.5 6.5l2.5 2.5"/></svg>`,
  calendar: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="4.6" width="13.6" height="12" rx="2.2"/><path d="M3.2 8.2h13.6M7 3.2v2.8M13 3.2v2.8"/></svg>`,
  sliders: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 6h12M4 14h12"/><circle cx="8" cy="6" r="2" fill="#eaf5f0"/><circle cx="12.5" cy="14" r="2" fill="#eaf5f0"/></svg>`,
  info: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="7"/><path d="M10 9v4.2M10 6.3v.2"/></svg>`,
  clock: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="7"/><path d="M10 6.2V10l2.6 1.6"/></svg>`,
  lock: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.8a3 3 0 0 1 6 0V9"/></svg>`,
  tabDashboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 15.5v-3M12 15.5V8.5M15.5 15.5v-5"/></svg>`,
  tabEntry: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5.5h9M5 10h5M5 14.5h4"/><path d="M13.5 18l5.7-5.7a1.7 1.7 0 0 0-2.4-2.4L11 15.6 10.5 19l3-.5z"/></svg>`,
  tabLedger: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/></svg>`
};

const OPTIONS = {
  a: {
    label: '方案 A',
    title: '轻量入口 · 抽屉管理',
    lead: '保留现有录入节奏，以一行选填入口完成品类选择；新增与改名都在半屏抽屉里完成，改动最小。',
    tags: ['改动最小', '2 步选择', '推荐落地'],
    scenes: [
      { label: '录入页', tag: '表单仅增 1 行' },
      { label: '记一笔', tag: '复用同一选择器' },
      { label: '品类管理', tag: '半屏抽屉' }
    ],
    captions: [
      '表单只加一行「商品品类（选填）」，右侧「管理」直达维护；<br>原保存流程不变。',
      '「记一笔」复用同一选择器，已选品类可更换或清空；<br>管理入口与录入页一致。',
      '半屏抽屉内新增品类、行内改名；仅维护名称，选择时自动同步。'
    ]
  },
  b: {
    label: '方案 B',
    title: '胶囊直选 · 独立管理页',
    lead: '把品类做成表单里的横向胶囊，点一下即选中；管理则放在独立全屏页，适合追求录入效率的场景。',
    tags: ['最快选择', '一屏完成', '独立管理页'],
    scenes: [
      { label: '录入页', tag: '点一下即选中' },
      { label: '记一笔', tag: '不弹层、不打断' },
      { label: '商品品类', tag: '独立全屏页' }
    ],
    captions: [
      '品类胶囊直接展开，点一下选中，再点取消；标签右侧可进入独立管理页。',
      '「记一笔」使用同一组横向胶囊，不弹层，不打断金额与商品名的填写。',
      '独立全屏页：顶部新增、列表行内改名；仅保留新增和编辑两类动作。'
    ]
  },
  c: {
    label: '方案 C',
    title: '网格选择 · 品类工作台',
    lead: '选择用底部网格弹层，下方固定「最近选择」的 3 个品类；管理用双列卡片工作台，结构清晰，品类增长后仍容易扫读。',
    tags: ['结构化', '最近 3 个快捷回填', '品类多时更清晰'],
    scenes: [
      { label: '录入页', tag: '选择器 + 管理按钮' },
      { label: '记一笔', tag: '网格 + 最近选择' },
      { label: '商品管理', tag: '双列品类工作台' }
    ],
    captions: [
      '表单内显示已选品类，旁边是独立「管理」按钮；<br>点击选择器打开底部网格，支持暂不选择。',
      '「记一笔」复用同一选择器；下方「最近选择」展示 3 个最近品类，<br>点一下直接回填并收起。',
      '商品管理页只维护品类：双列卡片、行内改名、虚线卡片新增。'
    ]
  }
};

function statusbar() {
  return `<div class="statusbar">
    <span>9:41</span>
    <div class="sb-right">
      <span class="sig"><i style="height:4px"></i><i style="height:6px"></i><i style="height:8px"></i><i style="height:10px"></i></span>
      <span class="wifi"><svg width="15" height="11" viewBox="0 0 24 18" fill="none"><path d="M12 15.5a1.5 1.5 0 1 0 0 .01M4 9a12 12 0 0 1 16 0M7.2 11.8a7.5 7.5 0 0 1 9.6 0" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg></span>
      <span class="bat"><i></i></span>
    </div>
  </div>`;
}

function topbar(title, { back = false } = {}) {
  return `<div class="topbar">
    ${statusbar()}
    <div class="navbar">
      ${back ? `<span class="back-btn">${ICON.back}</span>` : ''}
      <span>${title}</span>
      <span class="capsule"><span class="dots">•••</span><span class="divider"></span><span class="ring"></span></span>
    </div>
  </div>`;
}

function tabbar(active) {
  const items = [
    ['dashboard', '看板', ICON.tabDashboard],
    ['entry', '录入', ICON.tabEntry],
    ['ledger', '台账', ICON.tabLedger]
  ];
  return `<div class="tabbar">${items.map(([key, label, icon]) => `<div class="tab ${active === key ? 'on' : ''}">${icon}<span>${label}</span></div>`).join('')}</div>`;
}

function field(label, control, extra = '') {
  return `<div class="field"><div class="field-head"><span class="field-label">${label}</span>${extra}</div>${control}</div>`;
}

function channelGrid() {
  return `<div class="channel-grid">
    <div class="channel">现金</div>
    <div class="channel on"><span class="chk">✓</span><span>微信</span></div>
    <div class="channel">支付宝</div>
    <div class="channel">其他</div>
  </div>`;
}

function chips(selected, extraClass = '') {
  return `<div class="cat-chips ${extraClass}">${CATS.map((c) => `<span class="cat-chip ${c.name === selected ? 'on' : ''}">${c.name}</span>`).join('')}</div>`;
}

function selectedCategory(name = '酒') {
  const cat = CATS.find((c) => c.name === name);
  return `<span class="inline-cat"><span class="cat-dot dot-${cat.tone}"></span><span>${cat.name}</span></span>`;
}

function manageLink(label = '管理') {
  return `<span class="manage-link">${label}${ICON.chevronRight}</span>`;
}

function entryCategory(key) {
  if (key === 'a') {
    return `<div class="field">
      <div class="field-head"><span class="field-label">商品品类<span class="opt">（选填）</span></span>${manageLink()}</div>
      <div class="control select-control is-placeholder"><span>选填，点击选择</span><span class="chev">${ICON.chevronDown}</span></div>
    </div>`;
  }
  if (key === 'b') {
    return `<div class="field">
      <div class="field-head"><span class="field-label">商品品类<span class="opt">（选填）</span></span>${manageLink()}</div>
      ${chips('酒')}
    </div>`;
  }
  return `<div class="field">
    <div class="field-head"><span class="field-label">商品品类<span class="opt">（选填）</span></span></div>
    <div class="cat-select-row">
      <div class="control select-control">${selectedCategory('酒')}<span class="chev">${ICON.chevronDown}</span></div>
      <button class="manage-btn">${ICON.sliders}<span>管理</span></button>
    </div>
  </div>`;
}

function entryPhone(opt, { managerSheet = false } = {}) {
  return `<div class="phone entry-phone ${managerSheet ? 'manager-a-phone' : ''}">
    ${topbar('新建收款')}
    <div class="page-scroll entry-scroll">
      <div class="segmented"><span class="seg on">日度</span><span class="seg">月度</span><span class="seg">全天毛利</span></div>
      <div class="panel entry-panel">
        ${field('收款日期', `<div class="control date-control"><span class="date-left">${ICON.calendar}<span>2026-12-29</span></span><span class="chev">${ICON.chevronDown}</span></div>`)}
        ${field('收款渠道', channelGrid())}
        ${field('收款金额', `<div class="control amount-control"><span class="yen">¥</span><span class="amount-val">1,286.50</span></div>`)}
        ${field('收款笔数', `<div class="control"><span class="grow">24</span><span class="control-suffix">笔</span></div>`)}
        ${entryCategory(opt)}
        ${field('备注', `<div class="control remark-control"><span>晚市零售</span></div>`)}
      </div>
      <div class="entry-actions"><button class="btn btn-ghost">清空</button><button class="btn btn-primary">保存</button></div>
    </div>
    ${tabbar('entry')}
    ${managerSheet ? `<div class="dim-overlay manager-dim"></div>${managerASheet()}` : ''}
    <div class="home-indicator"></div>
  </div>`;
}

function quickCategory(key, selected = '酒', { refilled = false } = {}) {
  if (key === 'a') {
    return `<div class="quick-cat">
      <div class="field-head"><span class="field-label">商品品类<span class="opt">（选填）</span></span>${manageLink()}</div>
      <div class="control select-control">${selectedCategory(selected)}<span class="chev">${ICON.chevronDown}</span></div>
    </div>`;
  }
  if (key === 'b') {
    return `<div class="quick-cat">
      <div class="field-head"><span class="field-label">商品品类<span class="opt">（选填）</span></span>${manageLink()}</div>
      ${chips(selected, 'quick-chips')}
    </div>`;
  }
  return `<div class="quick-cat">
    <div class="field-head"><span class="field-label">商品品类<span class="opt">（选填）</span></span>${refilled ? '<span class="refilled-tag">✓ 已回填</span>' : ''}</div>
    <div class="control select-control ${refilled ? 'is-refilled' : ''}">${selectedCategory(selected)}<span class="chev">${ICON.chevronDown}</span></div>
  </div>`;
}

function selectorSheet({ selected = '酒', pressedRecent = '' } = {}) {
  const recent = ['酒', '日用品', '烟'];
  return `<div class="cat-selector">
    <div class="sheet-handle"></div>
    <div class="selector-head">
      <span class="selector-title">选择商品品类</span>
      <span class="opt-note">选填</span>
      <button class="icon-close">${ICON.close}</button>
    </div>
    <div class="selector-sub">点选即可回填，可随时更换或清空</div>
    <div class="selector-grid">
      ${CATS.map((c) => `<div class="selector-tile ${c.name === selected ? 'on' : ''}">
        <span class="cat-badge tone-${c.tone}">${c.badge}</span>
        <span>${c.name}</span>
        ${c.name === selected ? '<span class="tick">✓</span>' : ''}
      </div>`).join('')}
    </div>
    <div class="recent-block">
      <div class="recent-head">
        <span class="recent-label">${ICON.clock}<span>最近选择</span></span>
        <span class="recent-hint">点一下直接回填</span>
      </div>
      <div class="recent-chips">
        ${recent.map((name) => {
          const cat = CATS.find((c) => c.name === name);
          return `<span class="recent-chip ${name === selected ? 'on' : ''} ${name === pressedRecent ? 'pressed' : ''}">
            <span class="cat-badge tone-${cat.tone}">${cat.badge}</span>
            <span>${name}</span>
          </span>`;
        }).join('')}
      </div>
    </div>
    <div class="selector-foot">
      <span class="skip-link">暂不选择</span>
      <span class="manage-link strong">管理品类${ICON.chevronRight}</span>
    </div>
  </div>`;
}

function quickPhone(key, { selected = '酒', showSelector = true, pressedRecent = '', refilled = false } = {}) {
  const withSelector = key === 'c' && showSelector;
  return `<div class="phone quick-phone ${withSelector ? 'is-c' : ''}">
    ${topbar('经营看板')}
    <div class="dash-bg">
      <div class="dash-hero">
        <div class="k"><span>今日收款</span><span>12月29日</span></div>
        <div class="v">¥ 6,162.80</div>
        <div class="s">较昨日 ↑ 12.4% · 42 笔</div>
      </div>
      <div class="dash-cards"><div class="dash-card"></div><div class="dash-card"></div></div>
      <div class="dash-panel"></div>
    </div>
    <div class="dim-overlay"></div>
    <div class="quick-sheet">
      <div class="sheet-handle"></div>
      <div class="quick-head"><span class="quick-title">记一笔</span><button class="text-close">关闭</button></div>
      <div class="quick-body">
        <div class="quick-banner"><span class="info-dot">i</span><span>请注意核对收款方式</span></div>
        <div class="quick-amount-card">
          <div class="k">收款金额</div>
          <div class="quick-amount-row"><span class="yen">¥</span><span class="val">1,286.50</span></div>
        </div>
        <div class="quick-label">收款方式</div>
        <div class="quick-channels">
          <div class="quick-channel on"><span class="chk">✓</span><span>微信</span></div>
          <div class="quick-channel">支付宝</div>
          <div class="quick-channel">现金</div>
          <div class="quick-channel">其他</div>
        </div>
        <div class="quick-grid">
          <div class="quick-field">
            <div class="quick-label">毛利金额（选填）</div>
            <div class="quick-input"><span class="yen">¥</span><span class="grow">318.00</span></div>
          </div>
          <div class="quick-field">
            <div class="quick-label">商品名（选填）</div>
            <div class="quick-input"><span class="grow">软中华</span></div>
          </div>
        </div>
        ${quickCategory(key, selected, { refilled })}
        <div class="quick-actions">
          <div class="quick-rate"><span class="k">毛利率</span><span class="v">24.7%</span></div>
          <button class="quick-submit">保存收款</button>
        </div>
      </div>
    </div>
    ${withSelector ? selectorSheet({ selected, pressedRecent }) : ''}
    <div class="home-indicator"></div>
  </div>`;
}

function catRow(cat) {
  return `<div class="cat-row">
    <span class="cat-badge tone-${cat.tone}">${cat.badge}</span>
    <span class="cat-name">${cat.name}</span>
    <button class="row-edit">${ICON.pencil}<span>编辑</span></button>
  </div>`;
}

function editRow(cat) {
  return `<div class="cat-row editing">
    <span class="cat-badge tone-${cat.tone}">${cat.badge}</span>
    <input class="inline-input" value="${cat.name}" readonly>
    <button class="text-btn">取消</button>
    <button class="mini-save">保存</button>
  </div>`;
}

function managerASheet() {
  return `<div class="manager-sheet">
    <div class="sheet-handle"></div>
    <div class="sheet-head"><div class="sheet-title-row"><span class="sheet-title">商品品类</span><span class="count-pill">6 个</span></div><button class="sheet-close">${ICON.close}</button></div>
    <div class="sheet-sub">新增或编辑品类名称，选择时自动同步</div>
    <div class="add-row">
      <div class="control is-placeholder"><span>输入新品类名称</span></div>
      <button class="btn-add disabled">添加</button>
    </div>
    <div class="cat-list">
      ${catRow(CATS[0])}
      ${catRow(CATS[1])}
      ${editRow(CATS[2])}
      ${catRow(CATS[3])}
      ${catRow(CATS[4])}
      ${catRow(CATS[5])}
    </div>
    ${usageCard()}
    <div class="sheet-hint">${ICON.lock}<span>仅用于收款时选填归类，不影响金额与毛利</span></div>
  </div>`;
}

function usageCard() {
  return `<div class="usage-card">
    <div class="usage-label">列表会出现在</div>
    <div class="usage-chips">
      <span class="usage-chip"><b>录入页</b> · 商品品类（选填）</span>
      <span class="usage-chip"><b>记一笔</b> · 商品品类（选填）</span>
    </div>
  </div>`;
}

function managerBPhone() {
  return `<div class="phone subpage-phone manager-b-phone">
    ${topbar('商品品类', { back: true })}
    <div class="page-scroll subpage-scroll">
      <div class="subpage-head">
        <div><h2>商品品类</h2><p>共 6 个品类 · 只维护名称，不做商品档案</p></div>
        <span class="scope-pill">仅新增 / 编辑</span>
      </div>
      <div class="scope-banner">${ICON.info}<span><b>只做一件事</b>　维护品类名称，不含商品档案 / 价格 / 库存</span></div>
      <div class="panel add-panel">
        <div class="add-panel-label">新增品类</div>
        <div class="add-row big">
          <div class="control is-placeholder"><span>例如：饮料、零食</span></div>
          <button class="btn-add">添加</button>
        </div>
      </div>
      <div class="panel list-panel">
        ${catRow(CATS[0])}
        ${catRow(CATS[1])}
        ${editRow(CATS[2])}
        ${catRow(CATS[3])}
        ${catRow(CATS[4])}
        ${catRow(CATS[5])}
      </div>
      <div class="hint-card">${ICON.info}<div><b>统一品类，方便后续分析</b><span>后续可按品类统计客单价与毛利率，本页只维护名称。</span></div></div>
      ${usageCard()}
    </div>
    <div class="home-indicator"></div>
  </div>`;
}

function catCard(cat) {
  return `<div class="cat-card">
    <span class="cat-badge tone-${cat.tone}">${cat.badge}</span>
    <span class="cat-name">${cat.name}</span>
    ${ICON.pencil}
  </div>`;
}

function managerCPhone() {
  return `<div class="phone subpage-phone manager-c-phone">
    ${topbar('商品管理', { back: true })}
    <div class="page-scroll subpage-scroll">
      <div class="workbench-head">
        <div class="workbench-title-row"><h2>商品品类</h2><span class="count-pill">6 个</span></div>
        <p>点卡片编辑名称，新增后自动同步到「录入」与「记一笔」</p>
      </div>
      <div class="scope-banner">${ICON.info}<span><b>只做一件事</b>　维护品类名称，不含商品档案 / 价格 / 库存</span></div>
      <div class="section-row"><b>已有品类</b><span>点卡片即可编辑</span></div>
      <div class="cat-grid">
        ${catCard(CATS[0])}
        ${catCard(CATS[1])}
        <div class="cat-card editing">
          <span class="cat-badge tone-${CATS[2].tone}">${CATS[2].badge}</span>
          <input class="inline-input" value="日用品" readonly>
          <button class="text-btn">取消</button>
          <button class="mini-save">保存</button>
        </div>
        ${catCard(CATS[3])}
        ${catCard(CATS[4])}
        ${catCard(CATS[5])}
        <div class="cat-card add-tile"><span class="add-circle">＋</span><b>新增品类</b></div>
      </div>
      <div class="hint-card">${ICON.info}<div><b>后续分析，从统一名称开始</b><span>数据量上来后，可按品类查看客单价与毛利率；本页只维护名称。</span></div></div>
      ${usageCard()}
    </div>
    <div class="home-indicator"></div>
  </div>`;
}

function renderBoard(key) {
  const opt = OPTIONS[key];
  const phones = [
    entryPhone(key),
    quickPhone(key),
    key === 'a' ? entryPhone('a', { managerSheet: true }) : key === 'b' ? managerBPhone() : managerCPhone()
  ];
  return `<div class="board">
    <header class="board-head">
      <div class="head-left">
        <div class="eyebrow">商品品类 · 录入体验提案</div>
        <div class="title-row"><span class="option-pill">${opt.label}</span><h1>${opt.title}</h1></div>
        <p class="lead">${opt.lead}</p>
      </div>
      <div class="scope-card">
        <div class="scope-top"><span class="scope-label">方案特点</span><span class="scope-count">${key.toUpperCase()} / 03</span></div>
        <div class="scope-tags">${opt.tags.map((tag) => `<span>${tag}</span>`).join('')}</div>
        <div class="scope-note">设计范围：录入页 / 记一笔选填 + 品类管理；仅新增、编辑名称。</div>
      </div>
    </header>
    <main class="stage">
      ${opt.scenes.map((scene, index) => `<section class="scene">
        <div class="scene-label"><span class="scene-index">0${index + 1}</span><b>${scene.label}</b><span class="scene-tag">${scene.tag}</span></div>
        ${phones[index]}
        <p class="scene-caption">${opt.captions[index]}</p>
      </section>`).join('')}
    </main>
  </div>`;
}

function renderDetailC() {
  return `<div class="board detail-board">
    <header class="board-head">
      <div class="head-left">
        <div class="eyebrow">方案 C · 交互细节</div>
        <div class="title-row"><span class="option-pill">方案 C · 细节</span><h1>最近选择 · 点一下直接回填</h1></div>
        <p class="lead">在品类网格下方固定展示最近实际选过的 3 个品类；点击任意一个，立即回填并收起选择器。</p>
      </div>
      <div class="scope-card">
        <div class="scope-top"><span class="scope-label">补充规则</span><span class="scope-count">DETAIL / 01</span></div>
        <div class="scope-tags"><span>最近 3 个</span><span>倒序去重</span><span>点击即回填</span></div>
        <div class="scope-note">只记录实际选择；「暂不选择」或清空不进入最近列表。</div>
      </div>
    </header>
    <main class="detail-stage">
      <section class="detail-item">
        <div class="scene-label"><span class="scene-index">01</span><b>选择器展开 · 点击最近项</b><span class="scene-tag">最近选择</span></div>
        ${quickPhone('c', { selected: '酒', pressedRecent: '日用品' })}
        <p class="detail-caption"><b>① 点击「最近选择」里的「日用品」</b><br>最近 3 个按使用时间倒序排列，点击即选中，不需要再点确认。</p>
      </section>
      <div class="flow-col">
        <div class="flow-arrow">${ICON.arrowRight}</div>
        <b>点击最近项</b>
        <span>直接回填<br>并收起选择器</span>
      </div>
      <section class="detail-item">
        <div class="scene-label"><span class="scene-index">02</span><b>自动回填 · 回到记一笔</b><span class="scene-tag">已回显</span></div>
        ${quickPhone('c', { selected: '日用品', showSelector: false, refilled: true })}
        <p class="detail-caption"><b>② 「商品品类」直接显示「日用品」</b><br>选择器收起，金额、商品名和毛利等已填内容保持不变。</p>
      </section>
    </main>
    <section class="detail-rules">
      <div class="rule-card">
        <span class="rule-no">01</span>
        <div><b>取哪 3 个</b><p>只取最近实际选过的品类，按使用时间倒序、自动去重；不足 3 个时按实际数量展示。</p></div>
      </div>
      <div class="rule-card">
        <span class="rule-no">02</span>
        <div><b>点完怎么变</b><p>点击最近项后立即回填并收起选择器；「暂不选择」或清空不写入最近记录。</p></div>
      </div>
      <div class="rule-card">
        <span class="rule-no">03</span>
        <div><b>两处共用</b><p>录入页与记一笔复用同一选择器，最近记录共享；上方网格仍展示全部品类。</p></div>
      </div>
    </section>
  </div>`;
}

const key = document.body.dataset.option || 'a';
document.body.innerHTML = key === 'c-detail' ? renderDetailC() : renderBoard(key);
