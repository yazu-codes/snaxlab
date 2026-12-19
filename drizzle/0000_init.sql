CREATE TYPE "public"."item_kind" AS ENUM('SINGLE', 'COMBO');--> statement-breakpoint
CREATE TYPE "public"."lang" AS ENUM('bg', 'en');--> statement-breakpoint
CREATE TYPE "public"."member_type" AS ENUM('CHILD', 'ADULT');--> statement-breakpoint
CREATE TYPE "public"."order_source" AS ENUM('CHOSEN', 'DEFAULT');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('PLANNED', 'SKIPPED', 'COLLECTED');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('PARENT', 'STAFF', 'OWNER');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('PENDING', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "account" (
	"userId" text NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"providerAccountId" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "account_provider_providerAccountId_pk" PRIMARY KEY("provider","providerAccountId")
);
--> statement-breakpoint
CREATE TABLE "allergen" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name_bg" text NOT NULL,
	"name_en" text NOT NULL,
	CONSTRAINT "allergen_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "closed_day" (
	"date" date PRIMARY KEY NOT NULL,
	"reason" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_menu_item" (
	"date" date NOT NULL,
	"menu_item_id" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_menu_item_date_menu_item_id_pk" PRIMARY KEY("date","menu_item_id")
);
--> statement-breakpoint
CREATE TABLE "job_run" (
	"job" text NOT NULL,
	"target" text NOT NULL,
	"ran_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "job_run_job_target_pk" PRIMARY KEY("job","target")
);
--> statement-breakpoint
CREATE TABLE "meal_order" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" text NOT NULL,
	"date" date NOT NULL,
	"menu_item_id" text,
	"source" "order_source" DEFAULT 'CHOSEN' NOT NULL,
	"status" "order_status" DEFAULT 'PLANNED' NOT NULL,
	"collected_at" timestamp,
	"collected_by_id" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member_allergen" (
	"member_id" text NOT NULL,
	"allergen_id" text NOT NULL,
	CONSTRAINT "member_allergen_member_id_allergen_id_pk" PRIMARY KEY("member_id","allergen_id")
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" text PRIMARY KEY NOT NULL,
	"type" "member_type" NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text DEFAULT '' NOT NULL,
	"grade" integer,
	"parent_id" text,
	"card_code" text NOT NULL,
	"nfc_uid" text,
	"contact" text,
	"allergy_consent_at" timestamp,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "member_card_code_unique" UNIQUE("card_code"),
	CONSTRAINT "member_nfc_uid_unique" UNIQUE("nfc_uid")
);
--> statement-breakpoint
CREATE TABLE "menu_item_allergen" (
	"menu_item_id" text NOT NULL,
	"allergen_id" text NOT NULL,
	CONSTRAINT "menu_item_allergen_menu_item_id_allergen_id_pk" PRIMARY KEY("menu_item_id","allergen_id")
);
--> statement-breakpoint
CREATE TABLE "menu_item" (
	"id" text PRIMARY KEY NOT NULL,
	"name_bg" text NOT NULL,
	"name_en" text NOT NULL,
	"description_bg" text DEFAULT '' NOT NULL,
	"description_en" text DEFAULT '' NOT NULL,
	"kind" "item_kind" DEFAULT 'SINGLE' NOT NULL,
	"price_walk_in" numeric(8, 2) NOT NULL,
	"price_card" numeric(8, 2) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" text NOT NULL,
	"items" jsonb NOT NULL,
	"total" numeric(8, 2) NOT NULL,
	"recorded_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"sessionToken" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"expires" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" text NOT NULL,
	"month" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"amount" numeric(8, 2) NOT NULL,
	"status" "subscription_status" DEFAULT 'PENDING' NOT NULL,
	"paid_at" timestamp,
	"confirmed_by_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"email" text,
	"emailVerified" timestamp,
	"image" text,
	"role" "role" DEFAULT 'PARENT' NOT NULL,
	"lang" "lang" DEFAULT 'bg' NOT NULL,
	"phone" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verificationToken" (
	"identifier" text NOT NULL,
	"token" text NOT NULL,
	"expires" timestamp NOT NULL,
	CONSTRAINT "verificationToken_identifier_token_pk" PRIMARY KEY("identifier","token")
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_menu_item" ADD CONSTRAINT "daily_menu_item_menu_item_id_menu_item_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_order" ADD CONSTRAINT "meal_order_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_order" ADD CONSTRAINT "meal_order_menu_item_id_menu_item_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_order" ADD CONSTRAINT "meal_order_collected_by_id_user_id_fk" FOREIGN KEY ("collected_by_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_allergen" ADD CONSTRAINT "member_allergen_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_allergen" ADD CONSTRAINT "member_allergen_allergen_id_allergen_id_fk" FOREIGN KEY ("allergen_id") REFERENCES "public"."allergen"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_parent_id_user_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_allergen" ADD CONSTRAINT "menu_item_allergen_menu_item_id_menu_item_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_allergen" ADD CONSTRAINT "menu_item_allergen_allergen_id_allergen_id_fk" FOREIGN KEY ("allergen_id") REFERENCES "public"."allergen"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_recorded_by_id_user_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_confirmed_by_id_user_id_fk" FOREIGN KEY ("confirmed_by_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "meal_order_member_date_idx" ON "meal_order" USING btree ("member_id","date");--> statement-breakpoint
CREATE INDEX "meal_order_date_idx" ON "meal_order" USING btree ("date");--> statement-breakpoint
CREATE INDEX "member_parent_idx" ON "member" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "purchase_created_idx" ON "purchase" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_member_month_idx" ON "subscription" USING btree ("member_id","month");