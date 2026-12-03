CREATE TABLE "news_provider_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "news_provider_requests_provider_check" CHECK (provider in ('marketaux'))
);
--> statement-breakpoint
CREATE INDEX "news_provider_requests_provider_requested_at_idx" ON "news_provider_requests" USING btree ("provider","requested_at");