CREATE TABLE "fill_import_links" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"import_key" text NOT NULL,
	"fill_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fill_import_links_user_id_import_key_fill_id_unique" UNIQUE NULLS NOT DISTINCT("user_id","import_key","fill_id")
);--> statement-breakpoint
CREATE UNIQUE INDEX "fills_id_user_id_idx" ON "fills" USING btree ("id","user_id");--> statement-breakpoint
ALTER TABLE "fill_import_links" ADD CONSTRAINT "fill_import_links_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fill_import_links" ADD CONSTRAINT "fill_import_links_fill_id_user_id_fk" FOREIGN KEY ("fill_id","user_id") REFERENCES "public"."fills"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fill_import_links_fill_id_idx" ON "fill_import_links" USING btree ("fill_id");