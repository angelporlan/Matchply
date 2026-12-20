CREATE TABLE IF NOT EXISTS "application_answer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" uuid NOT NULL,
	"questionKey" text NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "application_form" (
	"offerId" uuid PRIMARY KEY NOT NULL,
	"userId" uuid NOT NULL,
	"questions" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "application_answer" ADD CONSTRAINT "application_answer_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "application_form" ADD CONSTRAINT "application_form_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "application_form" ADD CONSTRAINT "application_form_offerId_userId_job_offer_id_userId_fk" FOREIGN KEY ("offerId","userId") REFERENCES "public"."job_offer"("id","userId") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "application_answer_question_idx" ON "application_answer" ("userId","questionKey");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_answer_recent_idx" ON "application_answer" ("userId","updatedAt","id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_form_owner_idx" ON "application_form" ("userId","updatedAt");