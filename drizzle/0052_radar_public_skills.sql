-- Only labels from the public job posting are retained. The CV is read on demand.
ALTER TABLE "radar_item" ADD COLUMN IF NOT EXISTS "publicSkills" text[];
