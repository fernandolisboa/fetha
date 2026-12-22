CREATE TABLE "chart_reading_outcomes" (
	"session" date PRIMARY KEY NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"tickers" integer NOT NULL,
	"from_session" date,
	"to_session" date,
	"outcomes" jsonb NOT NULL,
	"engine_version" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chart_readings" (
	"ticker" text NOT NULL,
	"session" date NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"reading" jsonb,
	"computed_at" timestamp with time zone,
	"seeded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chart_readings_ticker_session_pk" PRIMARY KEY("ticker","session")
);
--> statement-breakpoint
CREATE INDEX "chart_readings_session_idx" ON "chart_readings" USING btree ("session");