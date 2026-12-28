-- Setup after sign-up (what you're looking for, resume, autofill profile).
-- onboarded_at = when you finished or skipped it. People who already had an account when this was added
-- are marked as done, so only new accounts see the setup. (DO block: that part runs only once.)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'user_settings' AND column_name = 'onboarded_at') THEN
    ALTER TABLE user_settings ADD COLUMN onboarded_at TIMESTAMPTZ;
    INSERT INTO user_settings (user_id, onboarded_at) SELECT id, now() FROM users
    ON CONFLICT (user_id) DO UPDATE SET onboarded_at = now();
  END IF;
END $$;
