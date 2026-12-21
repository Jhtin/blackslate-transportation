-- 0009_media_assets.sql
-- Stores compressed admin-uploaded fleet vehicle photos directly in D1 ($0 extra storage cost)
CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL,
  data_b64 TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
