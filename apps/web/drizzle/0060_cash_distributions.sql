CREATE TABLE "cash_distribution_issuers" (
	"issuer" text PRIMARY KEY NOT NULL,
	"last_fetched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "cash_distributions" (
	"id" text PRIMARY KEY NOT NULL,
	"ticker" text NOT NULL,
	"isin" text NOT NULL,
	"kind" text NOT NULL,
	"amount_per_share" numeric(24, 12) NOT NULL,
	"last_com_session" date NOT NULL,
	"payment_date" date,
	"approved_on" date NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_distributions_kind_check" CHECK ("cash_distributions"."kind" in ('dividend', 'jcp', 'income'))
);
--> statement-breakpoint
CREATE INDEX "cash_distributions_ticker_idx" ON "cash_distributions" USING btree ("ticker");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_distributions_undated_key_idx" ON "cash_distributions" USING btree ("isin","kind","last_com_session","amount_per_share") WHERE "cash_distributions"."payment_date" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "cash_distributions_dated_key_idx" ON "cash_distributions" USING btree ("isin","kind","last_com_session","amount_per_share","payment_date") WHERE "cash_distributions"."payment_date" is not null;