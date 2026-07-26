-- Per-recipient delivery record. One row per recipient per send attempt.
CREATE TABLE IF NOT EXISTS send_log (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  key_id TEXT NOT NULL,
  route TEXT NOT NULL,
  template TEXT,
  recipient TEXT NOT NULL,
  provider TEXT NOT NULL,
  message_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  campaign_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_send_log_ts ON send_log(ts);
CREATE INDEX IF NOT EXISTS idx_send_log_key_ts ON send_log(key_id, ts);
CREATE INDEX IF NOT EXISTS idx_send_log_status_ts ON send_log(status, ts);
CREATE INDEX IF NOT EXISTS idx_send_log_campaign ON send_log(campaign_id);
