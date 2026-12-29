-- "Thank you for applying" emails are sometimes rejections ("...another candidate has been selected").
-- Each one's full text is read once to check; this marks the ones already checked (the text isn't stored).
ALTER TABLE emails ADD COLUMN IF NOT EXISTS body_checked BOOLEAN NOT NULL DEFAULT false;
