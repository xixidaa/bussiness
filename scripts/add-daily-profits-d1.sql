CREATE TABLE IF NOT EXISTS daily_profits (
  userId TEXT NOT NULL,
  period TEXT NOT NULL,
  profitCents INTEGER NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (userId, period)
);
