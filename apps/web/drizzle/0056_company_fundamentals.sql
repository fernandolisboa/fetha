CREATE TABLE "company_fundamentals" (
	"cnpj" text PRIMARY KEY NOT NULL,
	"session" date NOT NULL,
	"company_name" text NOT NULL,
	"tickers" text[] NOT NULL,
	"reading" jsonb NOT NULL,
	"document_url" text,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "company_sectors" (
	"cnpj" text PRIMARY KEY NOT NULL,
	"activity" text,
	"sector" text NOT NULL,
	"reference_date" date NOT NULL,
	CONSTRAINT "company_sectors_sector_check" CHECK ("company_sectors"."sector" in ('financial', 'utility', 'other'))
);
--> statement-breakpoint
CREATE TABLE "listed_shares" (
	"ticker" text PRIMARY KEY NOT NULL,
	"share_class" text NOT NULL,
	"shares" numeric(20, 0) NOT NULL,
	"session" date NOT NULL,
	CONSTRAINT "listed_shares_share_class_check" CHECK ("listed_shares"."share_class" in ('on', 'pn', 'unit')),
	CONSTRAINT "listed_shares_shares_check" CHECK ("listed_shares"."shares" > 0)
);
--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "equity_method_income_quarter" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "equity_method_income_year_to_date" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "non_controlling_interest" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "long_term_receivables" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "long_term_inventories" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "long_term_biological_assets" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "investment_property" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "intangibles" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "goodwill" numeric;--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "filed_on_capital" numeric(20, 0);--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "filed_pn_capital" numeric(20, 0);--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "filed_on_treasury" numeric(20, 0);--> statement-breakpoint
ALTER TABLE "company_statements" ADD COLUMN "filed_pn_treasury" numeric(20, 0);--> statement-breakpoint
ALTER TABLE "cvm_statement_files" ADD COLUMN "lines_version" integer DEFAULT 1 NOT NULL;