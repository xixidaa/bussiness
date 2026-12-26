-- 备份生产 D1 后执行此文件。经营分析配置为新增表，历史数据无需回填。
CREATE TABLE IF NOT EXISTS analysis_cost_budgets (
  userId TEXT NOT NULL,
  category TEXT NOT NULL,
  scope TEXT NOT NULL,
  periodKey TEXT NOT NULL,
  amountCents INTEGER NOT NULL CHECK (amountCents >= 0),
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, category, scope, periodKey)
);
CREATE TABLE IF NOT EXISTS analysis_cost_actuals (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  category TEXT NOT NULL,
  occurredOn TEXT NOT NULL,
  allocation TEXT,
  amountCents INTEGER NOT NULL CHECK (amountCents >= 0),
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analysis_cost_actuals_user_date
  ON analysis_cost_actuals (userId, occurredOn);
CREATE TABLE IF NOT EXISTS analysis_settings (
  userId TEXT NOT NULL,
  scope TEXT NOT NULL,
  periodKey TEXT NOT NULL,
  missingRevenueRatioBps INTEGER,
  missingRevenueStopMonth TEXT DEFAULT '2027-01',
  fallbackMarginBps INTEGER,
  businessDays INTEGER,
  includeOwnerCost INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, scope, periodKey)
);
CREATE TABLE IF NOT EXISTS analysis_request_results (
  userId TEXT NOT NULL,
  requestId TEXT NOT NULL,
  requestHash TEXT NOT NULL,
  result TEXT NOT NULL,
  createdAt INTEGER NOT NULL,
  PRIMARY KEY (userId, requestId)
);
