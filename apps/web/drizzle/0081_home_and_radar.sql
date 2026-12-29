ALTER TABLE "preferences" ADD COLUMN "first_steps_dismissed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "radar_readings" ADD COLUMN "checks" jsonb;