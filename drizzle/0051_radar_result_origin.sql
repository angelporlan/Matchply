-- Older searches only have the latest card. Avoid guessing cross-source overlap.
ALTER TABLE "radar_result" ADD COLUMN IF NOT EXISTS "origin" text;--> statement-breakpoint
ALTER TABLE "radar_result" ADD COLUMN IF NOT EXISTS "provider" text;
