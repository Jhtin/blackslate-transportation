-- Phase 3 Security Hardening Migration
-- 1. Server-side session revocation list (prevents session reuse after logout)
CREATE TABLE IF NOT EXISTS revoked_sessions (
  nonce TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_sessions_exp ON revoked_sessions (expires_at);

-- 2. Persistent public verification & lookup rate limiting (prevents 4-digit phone / ref brute force)
CREATE TABLE IF NOT EXISTS public_rate_limits (
  bucket TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  first_failed_at TEXT NOT NULL DEFAULT (datetime('now')),
  locked_until TEXT
);
