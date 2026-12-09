CREATE TABLE "cash_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"portfolio_id" text NOT NULL,
	"ticker" text NOT NULL,
	"kind" text NOT NULL,
	"credited_on" date NOT NULL,
	"quantity" integer,
	"amount_per_share" numeric(18, 6),
	"amount_centavos" bigint NOT NULL,
	"institution" text NOT NULL,
	"source" text DEFAULT 'b3_import' NOT NULL,
	"import_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_entries_kind_check" CHECK ("cash_entries"."kind" in ('dividend', 'jcp', 'income')),
	CONSTRAINT "cash_entries_source_check" CHECK ("cash_entries"."source" in ('b3_import')),
	CONSTRAINT "cash_entries_amount_centavos_positive_check" CHECK ("cash_entries"."amount_centavos" > 0),
	CONSTRAINT "cash_entries_quantity_positive_check" CHECK ("cash_entries"."quantity" is null or "cash_entries"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_entries" ADD CONSTRAINT "cash_entries_portfolio_id_user_id_fk" FOREIGN KEY ("portfolio_id","user_id") REFERENCES "public"."portfolios"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_entries_user_id_credited_on_idx" ON "cash_entries" USING btree ("user_id","credited_on");--> statement-breakpoint
CREATE INDEX "cash_entries_portfolio_id_credited_on_idx" ON "cash_entries" USING btree ("portfolio_id","credited_on");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_entries_user_id_import_key_idx" ON "cash_entries" USING btree ("user_id","import_key");