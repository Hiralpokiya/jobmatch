-- Each person's job-list settings (filters and sort order), so they stay the same after signing out and back in.
CREATE TABLE IF NOT EXISTS user_settings (
  user_id     BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  filters     JSONB,
  sort        TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
