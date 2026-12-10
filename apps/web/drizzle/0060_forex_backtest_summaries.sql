CREATE TABLE "forex_backtest_summaries" (
	"user_id" text NOT NULL,
	"strategy_id" text NOT NULL,
	"pair" text NOT NULL,
	"source" text NOT NULL,
	"definition_digest" text NOT NULL,
	"settings_digest" text NOT NULL,
	"period_from" date NOT NULL,
	"period_to" date NOT NULL,
	"data_through" timestamp with time zone NOT NULL,
	"summary" jsonb NOT NULL,
	"engine_version" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "forex_backtest_summaries_user_id_strategy_id_pair_pk" PRIMARY KEY("user_id","strategy_id","pair"),
	CONSTRAINT "forex_backtest_summaries_source" CHECK ("forex_backtest_summaries"."source" in ('twelve_data', 'oanda'))
);
--> statement-breakpoint
ALTER TABLE "forex_backtest_summaries" ADD CONSTRAINT "forex_backtest_summaries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;