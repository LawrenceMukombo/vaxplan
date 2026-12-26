-- Additive migration 0028: Track user last_login_at timestamp for User Management & Security Auditing
-- Safe, idempotent, non-destructive.

ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_users_tenant_last_login ON users (tenant_id, last_login_at DESC);
