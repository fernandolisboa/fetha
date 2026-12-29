ALTER TABLE "sentiment_fetches" ADD COLUMN "succeeded_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "sentiment_fetches" SET "succeeded_at" = "fetched_at" WHERE "status" = 'ok';
