ALTER TABLE "friends" ADD COLUMN "date_ranges" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "friends" ADD COLUMN "interests" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "friends" ADD COLUMN "ruled_out_places" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "friends" ADD COLUMN "starting_city" text;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "default_city" text DEFAULT 'Philadelphia' NOT NULL;--> statement-breakpoint
ALTER TABLE "stays" ADD COLUMN "date" text;--> statement-breakpoint
-- Existing stays are named like "June 12". Give each a date in 2027, the year
-- the sample stays use. A name that is not a month and a day keeps no date.
UPDATE "stays" SET "date" = to_char(to_date('2027 ' || "weekend", 'YYYY Month DD'), 'YYYY-MM-DD') WHERE "weekend" ~ '^(January|February|March|April|May|June|July|August|September|October|November|December) (0?[1-9]|[12][0-9]|30)$';--> statement-breakpoint
-- Existing friends picked weekends. Each picked weekend becomes a one-day range
-- on that stay's date. The old weekend names stay where they are.
UPDATE "friends" f SET "date_ranges" = COALESCE((SELECT array_agg(d || '/' || d ORDER BY d) FROM (SELECT DISTINCT s."date" AS d FROM "stays" s WHERE s."trip_id" = f."trip_id" AND s."date" IS NOT NULL AND s."weekend" = ANY(f."available_weekends")) x), '{}');--> statement-breakpoint
-- A member now has one entry per trip. Keep the oldest as theirs. Any other
-- entry they made is kept, but no longer tied to them: the organizer can delete
-- it and nobody can edit it.
UPDATE "friends" f SET "added_by" = NULL WHERE f."added_by" IS NOT NULL AND f."id" <> (SELECT min(o."id") FROM "friends" o WHERE o."trip_id" = f."trip_id" AND o."added_by" = f."added_by");--> statement-breakpoint
CREATE UNIQUE INDEX "friends_trip_member_unique" ON "friends" USING btree ("trip_id","added_by");
