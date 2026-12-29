-- 商品品类：备份生产 D1 后按需执行；新版 Functions 也会自动创建表和补齐列。
CREATE TABLE IF NOT EXISTS product_categories (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  name TEXT NOT NULL,
  iconKey TEXT NOT NULL DEFAULT 'other',
  sortOrder INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_categories_user_name ON product_categories (userId, name);
CREATE INDEX IF NOT EXISTS idx_product_categories_user_sort ON product_categories (userId, sortOrder, createdAt);

CREATE TABLE IF NOT EXISTS user_category_recent (
  userId TEXT NOT NULL,
  categoryId TEXT NOT NULL,
  usedAt TEXT NOT NULL,
  PRIMARY KEY (userId, categoryId)
);
CREATE INDEX IF NOT EXISTS idx_user_category_recent_user_time ON user_category_recent (userId, usedAt DESC);

-- 旧库补列；若对应列已存在，请跳过该条 ALTER 语句。
ALTER TABLE receipts ADD COLUMN categoryId TEXT;
ALTER TABLE receipt_items ADD COLUMN categoryId TEXT;
