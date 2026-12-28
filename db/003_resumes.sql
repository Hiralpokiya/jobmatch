-- Resume library: one row per resume version (e.g. "Full-stack", "Data engineer").
-- The active one is what jobs get scored against.

CREATE TABLE IF NOT EXISTS resumes (
  id          BIGSERIAL PRIMARY KEY,
  name        TEXT NOT NULL,                 -- the role it's for, e.g. "Full-stack"
  filename    TEXT,                          -- original upload name, e.g. Hiral_Resume_FullStack.pdf
  content     TEXT NOT NULL,                 -- extracted text (this is what you edit)
  is_active   BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "One active resume" used to be a rule here for the whole database. With accounts it became one active
-- resume PER USER (007_users.sql: resumes_one_active_per_user). It is not recreated here: files run on every
-- start, and with two users each having an active resume the old rule can't be created any more.
