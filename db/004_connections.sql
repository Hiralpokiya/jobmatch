-- Your LinkedIn connections, imported from LinkedIn's own data export (Connections.csv).
-- Used to show "people you know at this company" next to each job. Stays on your computer.

CREATE TABLE IF NOT EXISTS connections (
  id            BIGSERIAL PRIMARY KEY,
  first_name    TEXT NOT NULL,
  last_name     TEXT NOT NULL DEFAULT '',
  url           TEXT,
  email         TEXT,
  company       TEXT NOT NULL DEFAULT '',
  company_key   TEXT NOT NULL DEFAULT '',   -- normalised company name, for matching ("stripe")
  position      TEXT NOT NULL DEFAULT '',
  connected_on  TEXT,
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS connections_company_key_idx ON connections (company_key);
