-- Where an Adzuna job link really leads (the company's own posting), found by following its redirect once.
CREATE TABLE IF NOT EXISTS apply_links (
  link_key   TEXT PRIMARY KEY,          -- "adzuna:<ad id>"
  direct_url TEXT,                      -- NULL: it didn't lead anywhere useful
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
