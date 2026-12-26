-- Applications tracker: one row per job you're pursuing.
-- Board columns: saved -> referral_asked -> applied -> interview -> offer / rejected

CREATE TABLE IF NOT EXISTS applications (
  id               BIGSERIAL PRIMARY KEY,

  -- a copy of the job, so the row survives even if the posting disappears
  company          TEXT NOT NULL,
  title            TEXT NOT NULL,
  url              TEXT NOT NULL UNIQUE,      -- same posting can't be added twice
  source           TEXT,                      -- greenhouse / lever / ashby / manual
  external_id      TEXT,

  status           TEXT NOT NULL DEFAULT 'saved'
                   CHECK (status IN ('saved','referral_asked','applied','interview','offer','rejected')),

  referral_contact TEXT,                      -- who you asked, e.g. "Abhilash (Salesforce)"
  notes            TEXT,

  applied_at       TIMESTAMPTZ,               -- set when status becomes 'applied'
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- the board loads "all applications in a column, newest first"
CREATE INDEX IF NOT EXISTS applications_status_idx
  ON applications (status, updated_at DESC);
