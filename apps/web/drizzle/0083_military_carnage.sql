ALTER TABLE "fills" ADD COLUMN "taken_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "fills_revised_at" timestamp with time zone;