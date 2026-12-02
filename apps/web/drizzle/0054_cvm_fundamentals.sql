CREATE TABLE "company_statements" (
	"cnpj" text NOT NULL,
	"document" text NOT NULL,
	"period_end" date NOT NULL,
	"version" integer NOT NULL,
	"delivered_on" date NOT NULL,
	"company_name" text NOT NULL,
	"basis" text NOT NULL,
	"chart" text NOT NULL,
	"fiscal_year_start" date,
	"quarter_start" date,
	"revenue_quarter" numeric,
	"ebit_quarter" numeric,
	"net_income_quarter" numeric,
	"revenue_year_to_date" numeric,
	"ebit_year_to_date" numeric,
	"net_income_year_to_date" numeric,
	"total_assets" numeric,
	"current_assets" numeric,
	"cash" numeric,
	"short_term_investments" numeric,
	"property_plant_equipment" numeric,
	"current_liabilities" numeric,
	"short_term_debt" numeric,
	"long_term_debt" numeric,
	"equity" numeric,
	"shares_on" numeric(20, 0),
	"shares_pn" numeric(20, 0),
	"share_count_scale" text NOT NULL,
	"document_url" text,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_statements_cnpj_document_period_end_version_pk" PRIMARY KEY("cnpj","document","period_end","version")
);
--> statement-breakpoint
CREATE TABLE "cvm_statement_files" (
	"file" text PRIMARY KEY NOT NULL,
	"last_modified" text,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "company_statements_cnpj_delivered_on_idx" ON "company_statements" USING btree ("cnpj","delivered_on");