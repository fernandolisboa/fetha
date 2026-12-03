CREATE TABLE "portfolios" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"starting_cash_centavos" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "portfolios_kind_check" CHECK ("portfolios"."kind" in ('real', 'paper')),
	CONSTRAINT "portfolios_starting_cash_check" CHECK (("portfolios"."kind" = 'real' and "portfolios"."starting_cash_centavos" is null) or ("portfolios"."kind" = 'paper' and coalesce("portfolios"."starting_cash_centavos", 0) > 0)),
	CONSTRAINT "portfolios_real_not_archived_check" CHECK ("portfolios"."kind" = 'paper' or "portfolios"."archived_at" is null),
	CONSTRAINT "portfolios_name_check" CHECK (char_length("portfolios"."name") between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "portfolios" ADD CONSTRAINT "portfolios_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portfolios_user_id_created_at_idx" ON "portfolios" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "portfolios_id_user_id_idx" ON "portfolios" USING btree ("id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "portfolios_user_id_real_idx" ON "portfolios" USING btree ("user_id") WHERE "portfolios"."kind" = 'real';--> statement-breakpoint
-- Backfill (docs/adr/0085): one real portfolio per existing user, then every existing fill and
-- operation into it. Both statements are no-ops on a second run.
INSERT INTO "portfolios" ("id", "user_id", "kind", "name")
SELECT gen_random_uuid()::text, "user"."id", 'real', 'Real' FROM "user"
ON CONFLICT ("user_id") WHERE "kind" = 'real' DO NOTHING;--> statement-breakpoint
ALTER TABLE "fills" ADD COLUMN "portfolio_id" text;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "portfolio_id" text;--> statement-breakpoint
UPDATE "operations" SET "portfolio_id" = "portfolios"."id" FROM "portfolios"
WHERE "portfolios"."user_id" = "operations"."user_id" AND "portfolios"."kind" = 'real' AND "operations"."portfolio_id" IS NULL;--> statement-breakpoint
UPDATE "fills" SET "portfolio_id" = "portfolios"."id" FROM "portfolios"
WHERE "portfolios"."user_id" = "fills"."user_id" AND "portfolios"."kind" = 'real' AND "fills"."portfolio_id" IS NULL;--> statement-breakpoint
ALTER TABLE "fills" ALTER COLUMN "portfolio_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "operations" ALTER COLUMN "portfolio_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "fills" DROP CONSTRAINT "fills_source_check";--> statement-breakpoint
ALTER TABLE "fills" DROP CONSTRAINT "fills_operation_id_user_id_operations_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "operations" DROP CONSTRAINT "operations_rolled_from_operation_id_user_id_operations_id_user_id_fk";--> statement-breakpoint
CREATE UNIQUE INDEX "operations_id_portfolio_id_user_id_idx" ON "operations" USING btree ("id","portfolio_id","user_id");--> statement-breakpoint
ALTER TABLE "fills" ADD CONSTRAINT "fills_portfolio_id_user_id_fk" FOREIGN KEY ("portfolio_id","user_id") REFERENCES "public"."portfolios"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fills" ADD CONSTRAINT "fills_operation_same_portfolio_fk" FOREIGN KEY ("operation_id","portfolio_id","user_id") REFERENCES "public"."operations"("id","portfolio_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations" ADD CONSTRAINT "operations_portfolio_id_user_id_fk" FOREIGN KEY ("portfolio_id","user_id") REFERENCES "public"."portfolios"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations" ADD CONSTRAINT "operations_rolled_from_same_portfolio_fk" FOREIGN KEY ("rolled_from_operation_id","portfolio_id","user_id") REFERENCES "public"."operations"("id","portfolio_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fills_portfolio_id_session_idx" ON "fills" USING btree ("portfolio_id","session");--> statement-breakpoint
CREATE INDEX "operations_portfolio_id_status_idx" ON "operations" USING btree ("portfolio_id","status");--> statement-breakpoint
ALTER TABLE "fills" ADD CONSTRAINT "fills_source_check" CHECK ("fills"."source" in ('manual', 'b3_import', 'settlement', 'paper'));
