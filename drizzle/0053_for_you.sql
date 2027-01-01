-- Schedules are opt-in. Existing cards and results must not become notifications.
ALTER TABLE "radar_item" ADD COLUMN IF NOT EXISTS "requirements" jsonb;--> statement-breakpoint
ALTER TABLE "radar_item" ADD COLUMN IF NOT EXISTS "firstActiveAt" timestamp;--> statement-breakpoint
ALTER TABLE "radar_result" ADD COLUMN IF NOT EXISTS "announced" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "radar_search" ADD COLUMN IF NOT EXISTS "enabledAt" timestamp;--> statement-breakpoint
ALTER TABLE "radar_search" ADD COLUMN IF NOT EXISTS "nextRunAt" timestamp;--> statement-breakpoint
ALTER TABLE "radar_search" ADD COLUMN IF NOT EXISTS "pendingJobId" uuid;--> statement-breakpoint
ALTER TABLE "radar_search" ADD COLUMN IF NOT EXISTS "lastJobId" uuid;--> statement-breakpoint
ALTER TABLE "radar_search" ADD COLUMN IF NOT EXISTS "lastCompletedAt" timestamp;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "radar_item_user_verified_idx" ON "radar_item" ("userId","checkedAt","id") WHERE "checkStatus" = 'active' AND "dismissedAt" IS NULL;--> statement-breakpoint
-- Only announcements are unique. Each ordinary item may belong to many results.
CREATE UNIQUE INDEX IF NOT EXISTS "radar_result_announcement_idx" ON "radar_result" ("itemId") WHERE announced;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "radar_search_due_idx" ON "radar_search" ("nextRunAt") WHERE "nextRunAt" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "radar_search_pending_idx" ON "radar_search" ("pendingJobId") WHERE "pendingJobId" IS NOT NULL;
