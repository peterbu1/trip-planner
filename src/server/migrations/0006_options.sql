CREATE TABLE "travel_estimates" (
	"id" serial PRIMARY KEY NOT NULL,
	"option_id" integer NOT NULL,
	"city" text NOT NULL,
	"city_key" text NOT NULL,
	"mode" text NOT NULL,
	"low" double precision NOT NULL,
	"high" double precision NOT NULL,
	"created_by" text
);
--> statement-breakpoint
CREATE TABLE "trip_options" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"destination" text NOT NULL,
	"start_date" text,
	"end_date" text,
	"styles" text[] DEFAULT '{}' NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stays" ALTER COLUMN "weekend" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "stays" ALTER COLUMN "beds" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "stays" ALTER COLUMN "amenities" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "cost_items" ADD COLUMN "option_id" integer;--> statement-breakpoint
ALTER TABLE "cost_items" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "stays" ADD COLUMN "option_id" integer;--> statement-breakpoint
ALTER TABLE "stays" ADD COLUMN "kind" text DEFAULT 'listing' NOT NULL;--> statement-breakpoint
ALTER TABLE "stays" ADD COLUMN "price_low" double precision;--> statement-breakpoint
ALTER TABLE "stays" ADD COLUMN "link" text;--> statement-breakpoint
ALTER TABLE "stays" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "travel_estimates" ADD CONSTRAINT "travel_estimates_option_id_trip_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."trip_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_estimates" ADD CONSTRAINT "travel_estimates_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_options" ADD CONSTRAINT "trip_options_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_options" ADD CONSTRAINT "trip_options_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "travel_estimates_option_city_unique" ON "travel_estimates" USING btree ("option_id","city_key");--> statement-breakpoint
-- Each existing trip becomes one option, suggested by the group's organizer.
-- An option needs everyone free for all of it, and the old stay dates were
-- alternative weekends, not one long trip. So the option takes a single day:
-- the stay date most friends are free on, the earliest if tied. That only
-- happens when every stay has a real date. Otherwise the dates stay empty: the
-- option can be edited, and no plan works until someone sets dates.
INSERT INTO "trip_options" ("trip_id", "destination", "start_date", "end_date", "styles", "created_by")
SELECT t."id", t."destination", d."day", d."day", t."styles", g."organizer_id"
FROM "trips" t JOIN "groups" g ON g."id" = t."group_id"
LEFT JOIN LATERAL (
  SELECT s."date" AS "day" FROM "stays" s
  WHERE s."trip_id" = t."id"
    AND NOT EXISTS (SELECT 1 FROM "stays" u WHERE u."trip_id" = t."id" AND (u."date" IS NULL OR u."date" !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'))
  GROUP BY s."date"
  ORDER BY (SELECT count(*) FROM "friends" f WHERE f."trip_id" = t."id" AND EXISTS (SELECT 1 FROM unnest(f."date_ranges") AS r WHERE split_part(r, '/', 1) <= s."date" AND split_part(r, '/', 2) >= s."date")) DESC, s."date"
  LIMIT 1
) d ON true;--> statement-breakpoint
-- Stays and costs move under that option. Their ids do not change, so
-- members' opt-ins keep working.
UPDATE "stays" s SET "option_id" = o."id" FROM "trip_options" o WHERE o."trip_id" = s."trip_id";--> statement-breakpoint
UPDATE "cost_items" c SET "option_id" = o."id" FROM "trip_options" o WHERE o."trip_id" = c."trip_id";--> statement-breakpoint
ALTER TABLE "stays" ALTER COLUMN "option_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "cost_items" ALTER COLUMN "option_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "cost_items" ADD CONSTRAINT "cost_items_option_id_trip_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."trip_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_items" ADD CONSTRAINT "cost_items_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_option_id_trip_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."trip_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_items" DROP CONSTRAINT "cost_items_trip_id_trips_id_fk";--> statement-breakpoint
ALTER TABLE "stays" DROP CONSTRAINT "stays_trip_id_trips_id_fk";--> statement-breakpoint
ALTER TABLE "cost_items" DROP COLUMN "trip_id";--> statement-breakpoint
ALTER TABLE "stays" DROP COLUMN "trip_id";
