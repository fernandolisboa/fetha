CREATE TABLE "exchange_rate_context" (
	"series" text NOT NULL,
	"date" date NOT NULL,
	"value" numeric(18, 8) NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exchange_rate_context_series_date_pk" PRIMARY KEY("series","date"),
	CONSTRAINT "exchange_rate_context_series_check" CHECK ("exchange_rate_context"."series" in ('usd_real_index', 'us_overnight_rate'))
);
