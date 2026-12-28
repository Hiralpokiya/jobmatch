-- Which resume was used for each application (shown on the Applications board).
-- ON DELETE SET NULL: if that resume is ever deleted, the application stays, without a resume.
ALTER TABLE applications ADD COLUMN IF NOT EXISTS resume_id BIGINT REFERENCES resumes(id) ON DELETE SET NULL;

-- Existing applications: link the version tailored for that job, if there is one.
UPDATE applications a
   SET resume_id = (
     SELECT r.id FROM resumes r
      WHERE r.for_job = a.source || ':' || a.external_id
        AND r.user_id IS NOT DISTINCT FROM a.user_id
      ORDER BY r.updated_at DESC LIMIT 1)
 WHERE a.resume_id IS NULL AND a.source IS NOT NULL AND a.external_id IS NOT NULL;
