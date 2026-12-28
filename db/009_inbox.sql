-- Gmail inbox. One connected Gmail per person; its refresh token is stored ENCRYPTED (AES-256-GCM, see secretBox.ts).
CREATE TABLE IF NOT EXISTS gmail_accounts (
  user_id        BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email          TEXT NOT NULL,
  refresh_token  TEXT NOT NULL,            -- encrypted, never the plain token
  connected_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sync_at   TIMESTAMPTZ
);

-- Job emails: only sender, subject, date and Gmail's short preview (never the full message).
CREATE TABLE IF NOT EXISTS emails (
  id              BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gmail_id        TEXT NOT NULL,
  thread_id       TEXT NOT NULL,
  from_name       TEXT NOT NULL DEFAULT '',
  from_email      TEXT NOT NULL DEFAULT '',
  subject         TEXT NOT NULL DEFAULT '',
  snippet         TEXT NOT NULL DEFAULT '',
  received_at     TIMESTAMPTZ NOT NULL,
  category        TEXT NOT NULL,           -- interview, recruiter, ..., other, ignored (not job-related)
  sorted_by       TEXT NOT NULL DEFAULT 'rule' CHECK (sorted_by IN ('rule', 'ai', 'none')),
  application_id  BIGINT REFERENCES applications(id) ON DELETE SET NULL,
  status_from     TEXT,                    -- status before JobMatch moved the application (for Undo)
  status_to       TEXT,
  is_read         BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (user_id, gmail_id)
);
CREATE INDEX IF NOT EXISTS emails_user_received_idx ON emails (user_id, received_at DESC);
