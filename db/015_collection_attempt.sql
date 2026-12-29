-- When a job collection started and hasn't finished. If the server dies during a collection
-- (e.g. out of memory), the next start sees this and doesn't retry automatically right away.
ALTER TABLE collection_runs ADD COLUMN IF NOT EXISTS attempt_started_at TIMESTAMPTZ;
