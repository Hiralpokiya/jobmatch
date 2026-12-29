-- Daily "new matches" email: on/off, what hour (in your own time zone), and when the last one went out.
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS digest_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS digest_hour    INT     NOT NULL DEFAULT 8 CHECK (digest_hour BETWEEN 0 AND 23);
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS digest_tz      TEXT    NOT NULL DEFAULT 'America/Los_Angeles';
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS digest_sent_at TIMESTAMPTZ;
