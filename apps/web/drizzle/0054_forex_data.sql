CREATE TABLE "forex_candles" (
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"pair" text NOT NULL,
	"time" timestamp with time zone NOT NULL,
	"mid_open" numeric NOT NULL,
	"mid_high" numeric NOT NULL,
	"mid_low" numeric NOT NULL,
	"mid_close" numeric NOT NULL,
	"bid_open" numeric,
	"bid_high" numeric,
	"bid_low" numeric,
	"bid_close" numeric,
	"ask_open" numeric,
	"ask_high" numeric,
	"ask_low" numeric,
	"ask_close" numeric,
	"volume" integer,
	CONSTRAINT "forex_candles_user_id_source_pair_time_pk" PRIMARY KEY("user_id","source","pair","time"),
	CONSTRAINT "forex_candles_source" CHECK ("forex_candles"."source" in ('twelve_data', 'oanda'))
);
--> statement-breakpoint
CREATE TABLE "forex_instrument_specs" (
	"user_id" text NOT NULL,
	"pair" text NOT NULL,
	"pip_size" numeric NOT NULL,
	"display_precision" integer NOT NULL,
	"minimum_trade_size" numeric NOT NULL,
	"margin_rate" numeric NOT NULL,
	"financing" jsonb,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "forex_instrument_specs_user_id_pair_pk" PRIMARY KEY("user_id","pair")
);
--> statement-breakpoint
CREATE TABLE "forex_provider_calls" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"credits" integer NOT NULL,
	"called_at" timestamp with time zone NOT NULL,
	CONSTRAINT "forex_provider_calls_source" CHECK ("forex_provider_calls"."source" in ('twelve_data', 'oanda')),
	CONSTRAINT "forex_provider_calls_credits" CHECK ("forex_provider_calls"."credits" > 0)
);
--> statement-breakpoint
CREATE TABLE "forex_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"pairs" jsonb,
	"twelve_data_key_ciphertext" text,
	"twelve_data_key_last4" text,
	"twelve_data_key_updated_at" timestamp with time zone,
	"oanda_token_ciphertext" text,
	"oanda_token_last4" text,
	"oanda_token_updated_at" timestamp with time zone,
	"oanda_environment" text DEFAULT 'practice' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "forex_settings_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "forex_settings_oanda_environment" CHECK ("forex_settings"."oanda_environment" in ('practice', 'live'))
);
--> statement-breakpoint
ALTER TABLE "forex_candles" ADD CONSTRAINT "forex_candles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forex_instrument_specs" ADD CONSTRAINT "forex_instrument_specs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forex_provider_calls" ADD CONSTRAINT "forex_provider_calls_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forex_settings" ADD CONSTRAINT "forex_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "forex_provider_calls_user_source_called_at" ON "forex_provider_calls" USING btree ("user_id","source","called_at");