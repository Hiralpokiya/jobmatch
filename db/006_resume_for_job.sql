-- Remember which job a tailored resume was made for, so the extension can attach the right one.
ALTER TABLE resumes ADD COLUMN IF NOT EXISTS for_job TEXT;
CREATE INDEX IF NOT EXISTS resumes_for_job_idx ON resumes (for_job);
