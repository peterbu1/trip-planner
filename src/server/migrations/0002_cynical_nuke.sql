CREATE TABLE "friend_cost_opt_ins" (
	"friend_id" integer NOT NULL,
	"cost_item_id" integer NOT NULL,
	CONSTRAINT "friend_cost_opt_ins_friend_id_cost_item_id_pk" PRIMARY KEY("friend_id","cost_item_id")
);
--> statement-breakpoint
ALTER TABLE "friend_cost_opt_ins" ADD CONSTRAINT "friend_cost_opt_ins_friend_id_friends_id_fk" FOREIGN KEY ("friend_id") REFERENCES "public"."friends"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_cost_opt_ins" ADD CONSTRAINT "friend_cost_opt_ins_cost_item_id_cost_items_id_fk" FOREIGN KEY ("cost_item_id") REFERENCES "public"."cost_items"("id") ON DELETE cascade ON UPDATE no action;