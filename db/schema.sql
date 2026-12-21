CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS jobs (
    id              BIGSERIAL PRIMARY KEY,
    source          TEXT NOT NULL,            -- greenhouse | lever | ashby
    external_id     TEXT NOT NULL,            -- id from the source ATS
    company         TEXT NOT NULL,
    title           TEXT NOT NULL,
    location        TEXT,
    remote          BOOLEAN NOT NULL DEFAULT FALSE,
    url             TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    posted_at       TIMESTAMPTZ,
    eligible        BOOLEAN NOT NULL,
    reasons         TEXT[] NOT NULL DEFAULT '{}',  -- why a job was kept or rejected
    min_years       INT,
    embedding       vector(1536),                -- filled in Week 2
    first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source, external_id)
);

CREATE INDEX IF NOT EXISTS jobs_eligible_idx ON jobs (eligible, posted_at DESC);
