-- Keep personal filters independent of the careerProfile match-invalidation trigger.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "radarPreferences" jsonb;
