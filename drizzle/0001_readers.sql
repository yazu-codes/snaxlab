CREATE TABLE "reader" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"token_hash" text,
	"pair_code" text,
	"pair_expires_at" timestamp,
	"can_link" boolean DEFAULT true NOT NULL,
	"last_seen_at" timestamp,
	"revoked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "reader_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "reader_pair_code_unique" UNIQUE("pair_code")
);
--> statement-breakpoint
ALTER TABLE "meal_order" ADD COLUMN "collected_by_reader_id" text;--> statement-breakpoint
ALTER TABLE "meal_order" ADD CONSTRAINT "meal_order_collected_by_reader_id_reader_id_fk" FOREIGN KEY ("collected_by_reader_id") REFERENCES "public"."reader"("id") ON DELETE set null ON UPDATE no action;