CREATE TABLE "cost_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"amount" double precision NOT NULL,
	"per_person" boolean NOT NULL,
	"optional" boolean DEFAULT false NOT NULL,
	CONSTRAINT "cost_items_category_check" CHECK ("cost_items"."category" in ('travel', 'food', 'activity', 'other'))
);
--> statement-breakpoint
CREATE TABLE "friends" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"name" text NOT NULL,
	"max_budget" double precision NOT NULL,
	"available_weekends" text[] NOT NULL,
	"must_haves" text[] NOT NULL,
	"nice_to_haves" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stays" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"name" text NOT NULL,
	"weekend" text NOT NULL,
	"total_price" double precision NOT NULL,
	"beds" integer NOT NULL,
	"amenities" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"destination" text NOT NULL,
	"styles" text[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cost_items" ADD CONSTRAINT "cost_items_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friends" ADD CONSTRAINT "friends_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;