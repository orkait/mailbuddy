-- Per-key send quota (nullable = unlimited)
ALTER TABLE api_keys ADD COLUMN monthly_quota INTEGER;
ALTER TABLE api_keys ADD COLUMN sent_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE api_keys ADD COLUMN quota_reset_at INTEGER;

-- Admin auth failure tracking (for brute-force rate limit)
CREATE TABLE IF NOT EXISTS auth_failures (
  ip TEXT NOT NULL,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_failures_ip_ts ON auth_failures(ip, ts);

-- Admin action audit log
CREATE TABLE IF NOT EXISTS admin_audit (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT,
  ip TEXT,
  user_agent TEXT,
  meta TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_ts ON admin_audit(ts);
CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON admin_audit(target_id);
