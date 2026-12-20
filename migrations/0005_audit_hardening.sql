-- Phase 2 Audit Hardening: Persistent Admin Login Rate Limiting & Exactly-Once Voucher Restoration

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  ip TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  first_failed_at TEXT NOT NULL DEFAULT (datetime('now')),
  locked_until TEXT
);

-- Track exactly-once voucher restoration when a booking is cancelled
ALTER TABLE bookings ADD COLUMN voucher_restored INTEGER NOT NULL DEFAULT 0;
