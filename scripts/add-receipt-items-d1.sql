-- 备份生产 D1 后执行此文件。旧台账无需回填。
CREATE TABLE IF NOT EXISTS receipt_items (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  receiptId TEXT NOT NULL,
  period TEXT NOT NULL,
  productName TEXT NOT NULL,
  amountCents INTEGER NOT NULL CHECK (amountCents > 0),
  profitCents INTEGER,
  createdAt TEXT NOT NULL,
  voidedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_receipt_items_user_period ON receipt_items(userId, period) WHERE voidedAt IS NULL;
CREATE INDEX IF NOT EXISTS idx_receipt_items_parent ON receipt_items(userId, receiptId) WHERE voidedAt IS NULL;
CREATE INDEX IF NOT EXISTS idx_receipt_items_page ON receipt_items(userId, receiptId, createdAt DESC, id DESC) WHERE voidedAt IS NULL;
