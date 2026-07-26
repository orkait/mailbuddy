-- Suppression list. One row per (email, list) opt-out.
CREATE TABLE IF NOT EXISTS unsubscribes (
  email TEXT NOT NULL,
  list TEXT NOT NULL,
  ts INTEGER NOT NULL,
  source TEXT NOT NULL,
  campaign_id TEXT,
  PRIMARY KEY (email, list)
);

CREATE INDEX IF NOT EXISTS idx_unsubscribes_ts ON unsubscribes(ts);
CREATE INDEX IF NOT EXISTS idx_unsubscribes_list ON unsubscribes(list);
