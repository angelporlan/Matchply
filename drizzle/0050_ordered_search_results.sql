CREATE TABLE IF NOT EXISTS "radar_result" (
	"seriesId" uuid NOT NULL,
	"itemId" uuid NOT NULL,
	"position" integer NOT NULL,
	"fresh" boolean NOT NULL,
	"repost" boolean NOT NULL,
	CONSTRAINT "radar_result_seriesId_itemId_pk" PRIMARY KEY("seriesId","itemId")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "radar_result" ADD CONSTRAINT "radar_result_seriesId_ai_job_id_fk" FOREIGN KEY ("seriesId") REFERENCES "public"."ai_job"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "radar_result" ADD CONSTRAINT "radar_result_itemId_radar_item_id_fk" FOREIGN KEY ("itemId") REFERENCES "public"."radar_item"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "radar_result_position_idx" ON "radar_result" ("seriesId","position");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "radar_result_item_idx" ON "radar_result" ("itemId");
--> statement-breakpoint
-- Preserve searches created before page membership was moved out of the job JSON.
INSERT INTO radar_result ("seriesId", "itemId", position, fresh, repost)
SELECT j.id, i.id, member.n::integer, coalesce(j.result->'newIds' ? member.id, false),
       coalesce(j.result->'repostIds' ? member.id, false)
FROM ai_job j
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE WHEN j.kind = 'offer_radar' AND jsonb_typeof(j.result->'ids') = 'array'
    THEN j.result->'ids' ELSE '[]'::jsonb END
) WITH ORDINALITY AS member(id, n)
JOIN radar_item i ON i.id::text = member.id AND i."userId" = j."userId"
WHERE j.kind = 'offer_radar' AND j.status = 'completed'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE ai_job SET result = result - 'ids' - 'newIds' - 'repostIds'
WHERE kind = 'offer_radar' AND status = 'completed' AND result ? 'ids';
