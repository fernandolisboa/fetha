CREATE TABLE "forex_backfill_state" (
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"pair" text NOT NULL,
	"exhausted_before" timestamp with time zone NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "forex_backfill_state_user_id_source_pair_pk" PRIMARY KEY("user_id","source","pair"),
	CONSTRAINT "forex_backfill_state_source" CHECK ("forex_backfill_state"."source" in ('twelve_data', 'oanda'))
);
--> statement-breakpoint
ALTER TABLE "forex_settings" ADD COLUMN "account_currency" text DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD COLUMN "capital_minor" bigint;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD COLUMN "risk_fraction" numeric;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD COLUMN "leverage" numeric;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD COLUMN "slippage_pips" numeric;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD COLUMN "spread_pips" numeric;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD COLUMN "pair_overrides" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD COLUMN "enabled_strategies" jsonb;--> statement-breakpoint
ALTER TABLE "forex_backfill_state" ADD CONSTRAINT "forex_backfill_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_account_currency" CHECK ("forex_settings"."account_currency" in ('USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'NZD', 'JPY', 'BRL'));--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_capital_minor" CHECK ("forex_settings"."capital_minor" > 0 and "forex_settings"."capital_minor" <= 9007199254740991);--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_risk_fraction" CHECK ("forex_settings"."risk_fraction" between 0.001 and 0.05);--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_leverage" CHECK ("forex_settings"."leverage" between 1 and 50);--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_slippage_pips" CHECK ("forex_settings"."slippage_pips" between 0 and 10);--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_spread_pips" CHECK ("forex_settings"."spread_pips" > 0 and "forex_settings"."spread_pips" <= 100);--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_pair_overrides" CHECK (jsonb_typeof("forex_settings"."pair_overrides") = 'object');--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_enabled_strategies" CHECK (jsonb_typeof("forex_settings"."enabled_strategies") = 'array');