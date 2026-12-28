-- Keeps the last job collection and AI embeddings in the database, so a restart (or a hosted server
-- waking up) shows jobs in seconds instead of re-downloading every job board and re-paying OpenAI.

-- The latest collection: every job from every board (public postings, shared by all users).
CREATE TABLE IF NOT EXISTS collected_jobs (
  source       TEXT NOT NULL,
  external_id  TEXT NOT NULL,
  company      TEXT NOT NULL,
  title        TEXT NOT NULL,
  location     TEXT NOT NULL DEFAULT '',
  remote       BOOLEAN NOT NULL DEFAULT false,
  url          TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  posted_at    TIMESTAMPTZ,
  PRIMARY KEY (source, external_id)
);

-- When that collection ran, and what it covered (one row).
CREATE TABLE IF NOT EXISTS collection_runs (
  id            INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  collected_at  TIMESTAMPTZ NOT NULL,
  companies     INT NOT NULL,
  searches      INT NOT NULL,
  errors        JSONB NOT NULL DEFAULT '[]'::jsonb
);

-- OpenAI embeddings by text hash (job texts and resumes), so each text is paid for once.
CREATE TABLE IF NOT EXISTS embedding_cache (
  text_hash   TEXT PRIMARY KEY,
  embedding   REAL[] NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
