CREATE TABLE IF NOT EXISTS "radar_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" uuid NOT NULL,
	"identity" text NOT NULL,
	"signature" text NOT NULL,
	"card" jsonb NOT NULL,
	"firstSeenAt" timestamp DEFAULT now() NOT NULL,
	"lastSeenAt" timestamp DEFAULT now() NOT NULL,
	"checkedAt" timestamp,
	"checkStatus" text DEFAULT 'unknown' NOT NULL,
	"checkReason" text,
	"dismissedAt" timestamp,
	"offerId" uuid
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "radar_search" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" uuid NOT NULL,
	"name" text NOT NULL,
	"criteria" jsonb NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_offer" ALTER COLUMN "livenessStatus" SET DEFAULT 'unknown';--> statement-breakpoint
ALTER TABLE "job_offer" ADD COLUMN "livenessCheckedAt" timestamp;--> statement-breakpoint
ALTER TABLE "job_offer" ADD COLUMN "livenessReason" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "radar_item" ADD CONSTRAINT "radar_item_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "radar_item" ADD CONSTRAINT "radar_item_offerId_job_offer_id_fk" FOREIGN KEY ("offerId") REFERENCES "public"."job_offer"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "radar_search" ADD CONSTRAINT "radar_search_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "radar_item_user_identity_idx" ON "radar_item" ("userId","identity");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "radar_item_user_signature_idx" ON "radar_item" ("userId","signature","firstSeenAt");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "radar_item_user_recent_idx" ON "radar_item" ("userId","lastSeenAt");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "radar_item_offer_idx" ON "radar_item" ("offerId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "radar_search_user_recent_idx" ON "radar_search" ("userId","createdAt");