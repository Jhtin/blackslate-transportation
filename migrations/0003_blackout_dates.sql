-- Chauffeur blackout / unavailable time windows to prevent double-bookings
CREATE TABLE IF NOT EXISTS blackout_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  start_datetime TEXT NOT NULL,
  end_datetime TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'Chauffeur Unavailable',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_blackout_range ON blackout_slots(start_datetime, end_datetime);
