ALTER TABLE "preferences" ADD COLUMN "first_steps_dismissed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "preferences" ADD COLUMN "asset_opened_at" timestamp with time zone;--> statement-breakpoint
UPDATE "preferences" SET "asset_opened_at" = "asset_tour_dismissed_at" WHERE "asset_tour_dismissed_at" IS NOT NULL;
