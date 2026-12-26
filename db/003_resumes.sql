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

-- At most ONE active resume. A "partial unique index" only covers rows where is_active is true,
-- so many rows can be false but only one can be true.
CREATE UNIQUE INDEX IF NOT EXISTS resumes_one_active ON resumes (is_active) WHERE is_active;
