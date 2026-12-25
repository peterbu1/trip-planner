ALTER TABLE "trips" DROP CONSTRAINT "trips_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "trips" ALTER COLUMN "group_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_group_id_unique" UNIQUE("group_id");