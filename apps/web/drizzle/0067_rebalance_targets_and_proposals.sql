CREATE TABLE "rebalance_proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"portfolio_id" text NOT NULL,
	"session" date NOT NULL,
	"trigger" text NOT NULL,
	"proposal" jsonb NOT NULL,
	"engine_version" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rebalance_proposals_status_check" CHECK ("rebalance_proposals"."status" in ('open', 'applied', 'executed', 'ignored', 'superseded')),
	CONSTRAINT "rebalance_proposals_trigger_check" CHECK ("rebalance_proposals"."trigger" in ('calendar', 'band')),
	CONSTRAINT "rebalance_proposals_resolved_check" CHECK (("rebalance_proposals"."status" = 'open') = ("rebalance_proposals"."resolved_at" is null))
);
--> statement-breakpoint
CREATE TABLE "rebalance_targets" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"portfolio_id" text NOT NULL,
	"assets" jsonb NOT NULL,
	"cash_weight" numeric(7, 6) NOT NULL,
	"calendar" text,
	"band" numeric(7, 6),
	"minimum_trade_centavos" bigint NOT NULL,
	"mode" text NOT NULL,
	"lots" text NOT NULL,
	"last_calendar_check_session" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rebalance_targets_calendar_check" CHECK ("rebalance_targets"."calendar" is null or "rebalance_targets"."calendar" in ('monthly', 'quarterly', 'semiannual', 'annual')),
	CONSTRAINT "rebalance_targets_mode_check" CHECK ("rebalance_targets"."mode" in ('sell_and_buy', 'buy_only')),
	CONSTRAINT "rebalance_targets_lots_check" CHECK ("rebalance_targets"."lots" in ('round_lot_and_fractional', 'round_lot_only')),
	CONSTRAINT "rebalance_targets_trigger_check" CHECK ("rebalance_targets"."calendar" is not null or "rebalance_targets"."band" is not null),
	CONSTRAINT "rebalance_targets_weights_check" CHECK ("rebalance_targets"."cash_weight" between 0 and 1 and ("rebalance_targets"."band" is null or "rebalance_targets"."band" > 0 and "rebalance_targets"."band" <= 1)),
	CONSTRAINT "rebalance_targets_minimum_trade_check" CHECK ("rebalance_targets"."minimum_trade_centavos" >= 0)
);
--> statement-breakpoint
ALTER TABLE "rebalance_proposals" ADD CONSTRAINT "rebalance_proposals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rebalance_proposals" ADD CONSTRAINT "rebalance_proposals_portfolio_id_user_id_fk" FOREIGN KEY ("portfolio_id","user_id") REFERENCES "public"."portfolios"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rebalance_targets" ADD CONSTRAINT "rebalance_targets_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rebalance_targets" ADD CONSTRAINT "rebalance_targets_portfolio_id_user_id_fk" FOREIGN KEY ("portfolio_id","user_id") REFERENCES "public"."portfolios"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rebalance_proposals_portfolio_id_session_idx" ON "rebalance_proposals" USING btree ("portfolio_id","session");--> statement-breakpoint
CREATE INDEX "rebalance_proposals_user_id_status_idx" ON "rebalance_proposals" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "rebalance_targets_portfolio_id_idx" ON "rebalance_targets" USING btree ("portfolio_id");--> statement-breakpoint
CREATE INDEX "rebalance_targets_user_id_idx" ON "rebalance_targets" USING btree ("user_id");