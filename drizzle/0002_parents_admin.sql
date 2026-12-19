CREATE TABLE "member_favorite_item" (
	"member_id" text NOT NULL,
	"menu_item_id" text NOT NULL,
	CONSTRAINT "member_favorite_item_member_id_menu_item_id_pk" PRIMARY KEY("member_id","menu_item_id")
);
--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "preferences" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "password_set_at" timestamp;--> statement-breakpoint
ALTER TABLE "member_favorite_item" ADD CONSTRAINT "member_favorite_item_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_favorite_item" ADD CONSTRAINT "member_favorite_item_menu_item_id_menu_item_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_item"("id") ON DELETE cascade ON UPDATE no action;