CREATE TABLE "forex_idea_scores" (
	"idea_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"outcome" text NOT NULL,
	"close_reason" text,
	"missed_reason" text,
	"unscorable_reason" text,
	"operation" jsonb,
	"pnl_minor" bigint,
	"risk_minor" bigint,
	"currency" text,
	"engine_version" text NOT NULL,
	"scored_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "forex_idea_scores_outcome" CHECK ("forex_idea_scores"."outcome" in ('closed', 'not_filled', 'unscorable')),
	CONSTRAINT "forex_idea_scores_close_reason" CHECK ("forex_idea_scores"."close_reason" is null or "forex_idea_scores"."close_reason" in ('stop', 'target', 'condition', 'opposite_signal', 'time', 'stop_out', 'period_end')),
	CONSTRAINT "forex_idea_scores_missed_reason" CHECK ("forex_idea_scores"."missed_reason" is null or "forex_idea_scores"."missed_reason" in ('conflicting_sides', 'levels_crossed', 'unsizeable')),
	CONSTRAINT "forex_idea_scores_unscorable_reason" CHECK ("forex_idea_scores"."unscorable_reason" is null or "forex_idea_scores"."unscorable_reason" in ('pair_removed', 'source_changed', 'expired', 'signal_bar_missing', 'pin_collision', 'invalid_stored_idea', 'insufficient_data')),
	CONSTRAINT "forex_idea_scores_fields_exclusive" CHECK (("forex_idea_scores"."outcome" = 'closed' and "forex_idea_scores"."close_reason" is not null and "forex_idea_scores"."operation" is not null and "forex_idea_scores"."pnl_minor" is not null and "forex_idea_scores"."risk_minor" is not null and "forex_idea_scores"."currency" is not null and "forex_idea_scores"."missed_reason" is null and "forex_idea_scores"."unscorable_reason" is null)
        or ("forex_idea_scores"."outcome" = 'not_filled' and "forex_idea_scores"."missed_reason" is not null and "forex_idea_scores"."close_reason" is null and "forex_idea_scores"."operation" is null and "forex_idea_scores"."pnl_minor" is null and "forex_idea_scores"."risk_minor" is null and "forex_idea_scores"."currency" is null and "forex_idea_scores"."unscorable_reason" is null)
        or ("forex_idea_scores"."outcome" = 'unscorable' and "forex_idea_scores"."unscorable_reason" is not null and "forex_idea_scores"."close_reason" is null and "forex_idea_scores"."missed_reason" is null and "forex_idea_scores"."operation" is null and "forex_idea_scores"."pnl_minor" is null and "forex_idea_scores"."risk_minor" is null and "forex_idea_scores"."currency" is null))
);
--> statement-breakpoint
CREATE TABLE "forex_ideas" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"strategy_id" text NOT NULL,
	"definition" jsonb NOT NULL,
	"definition_digest" text NOT NULL,
	"pair" text NOT NULL,
	"timeframe" text NOT NULL,
	"side" text NOT NULL,
	"signal_at" timestamp with time zone NOT NULL,
	"signal_session" date NOT NULL,
	"signal_bar" jsonb NOT NULL,
	"source" text NOT NULL,
	"settings" jsonb NOT NULL,
	"signal" jsonb NOT NULL,
	"pricing" jsonb NOT NULL,
	"pricing_brl" jsonb NOT NULL,
	"time_limit_bars" integer NOT NULL,
	"time_limit_end_session" date NOT NULL,
	"time_limit_end_at" timestamp with time zone NOT NULL,
	"engine_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "forex_ideas_side" CHECK ("forex_ideas"."side" in ('buy', 'sell')),
	CONSTRAINT "forex_ideas_source" CHECK ("forex_ideas"."source" in ('twelve_data', 'oanda')),
	CONSTRAINT "forex_ideas_timeframe" CHECK ("forex_ideas"."timeframe" in ('60m', '240m', 'D1'))
);
--> statement-breakpoint
ALTER TABLE "access_log" DROP CONSTRAINT "access_log_event_check";--> statement-breakpoint
ALTER TABLE "forex_idea_scores" ADD CONSTRAINT "forex_idea_scores_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forex_ideas" ADD CONSTRAINT "forex_ideas_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "forex_idea_scores_user_id_scored_at_idx" ON "forex_idea_scores" USING btree ("user_id","scored_at");--> statement-breakpoint
CREATE UNIQUE INDEX "forex_ideas_id_user_id_idx" ON "forex_ideas" USING btree ("id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "forex_ideas_user_strategy_pair_side_signal_idx" ON "forex_ideas" USING btree ("user_id","strategy_id","pair","side","signal_at");--> statement-breakpoint
CREATE INDEX "forex_ideas_user_id_created_at_idx" ON "forex_ideas" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "forex_idea_scores" ADD CONSTRAINT "forex_idea_scores_idea_id_user_id_fk" FOREIGN KEY ("idea_id","user_id") REFERENCES "public"."forex_ideas"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_log" ADD CONSTRAINT "access_log_event_check" CHECK ("access_log"."event" in ('portfolio_read', 'decisions_read', 'data_export', 'nightly_triggered', 'corporate_action_recorded', 'forex_read'));--> statement-breakpoint
-- An idea and its score are append-only like a suggestion's score and the AI research's own rows
-- (docs/adr/0090 section 12, docs/adr/0076): the application only inserts, and these triggers
-- make that a database invariant. DELETE stays allowed so the account-deletion cascade removes
-- them with the user.
CREATE FUNCTION "forex_ideas_rows_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable and cannot be updated', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "forex_ideas_no_update"
BEFORE UPDATE ON "forex_ideas"
FOR EACH ROW EXECUTE FUNCTION "forex_ideas_rows_immutable"();--> statement-breakpoint
CREATE TRIGGER "forex_idea_scores_no_update"
BEFORE UPDATE ON "forex_idea_scores"
FOR EACH ROW EXECUTE FUNCTION "forex_ideas_rows_immutable"();