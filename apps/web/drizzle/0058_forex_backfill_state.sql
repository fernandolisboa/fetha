CREATE TABLE "forex_backfill_state" (
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"pair" text NOT NULL,
	"exhausted_before" timestamp with time zone NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "forex_backfill_state_user_id_source_pair_pk" PRIMARY KEY("user_id","source","pair"),
	CONSTRAINT "forex_backfill_state_source" CHECK ("forex_backfill_state"."source" in ('twelve_data', 'oanda'))
);
--> statement-breakpoint
ALTER TABLE "forex_backfill_state" ADD CONSTRAINT "forex_backfill_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;