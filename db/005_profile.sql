-- Your autofill profile: one row, saved from the Profile page and read by the Chrome extension.
CREATE TABLE IF NOT EXISTS profile (
  id          INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),  -- only ever one row
  data        JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
