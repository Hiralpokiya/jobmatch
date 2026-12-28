-- Accounts: each person who signs in sees only their own resumes, applications, connections and profile.
-- Safe to run again (IF NOT EXISTS everywhere).

CREATE TABLE IF NOT EXISTS users (
  id             BIGSERIAL PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,         -- always stored lower-case
  name           TEXT NOT NULL DEFAULT '',
  password_hash  TEXT,                         -- "scrypt$salt$hash"; NULL for Google-only accounts
  google_sub     TEXT UNIQUE,                  -- Google's permanent id for the person; NULL if never used Google
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per signed-in browser (or the Chrome extension). We store a SHA-256 hash of the cookie,
-- never the cookie itself, so someone who reads the database still can't sign in as you.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- Who owns each row. NULL = created before accounts existed; the first account to sign up claims them.
ALTER TABLE applications ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE resumes      ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE connections  ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id) ON DELETE CASCADE;

-- "Same posting can't be saved twice" now means twice by the same person.
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_url_key;
CREATE UNIQUE INDEX IF NOT EXISTS applications_user_url ON applications (user_id, url);
CREATE INDEX IF NOT EXISTS applications_user_idx ON applications (user_id, updated_at DESC);

-- "Only one active resume" now means one per person.
DROP INDEX IF EXISTS resumes_one_active;
CREATE UNIQUE INDEX IF NOT EXISTS resumes_one_active_per_user ON resumes (user_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS resumes_user_idx ON resumes (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS connections_user_company_idx ON connections (user_id, company_key);

-- Autofill answers, one row per person (the old single-row "profile" table is copied in for the first account).
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id     BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data        JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- AI uses per person per day (tailoring, drafted answers), for the daily limit.
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      DATE NOT NULL,
  kind     TEXT NOT NULL,
  count    INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, kind)
);
