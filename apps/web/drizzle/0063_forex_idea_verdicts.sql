CREATE TABLE "forex_idea_verdicts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"analysis_request_id" text NOT NULL,
	"idea_id" text NOT NULL,
	"position" integer NOT NULL,
	"verdict" text NOT NULL,
	"justification" text NOT NULL,
	"alerts" jsonb NOT NULL,
	"inputs_cited" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "forex_idea_verdicts_position_check" CHECK ("forex_idea_verdicts"."position" >= 0),
	CONSTRAINT "forex_idea_verdicts_verdict_check" CHECK ("forex_idea_verdicts"."verdict" in ('enter', 'wait', 'do_not_enter'))
);
--> statement-breakpoint
ALTER TABLE "analysis_requests" DROP CONSTRAINT "analysis_requests_subject_kind_check";--> statement-breakpoint
ALTER TABLE "forex_idea_verdicts" ADD CONSTRAINT "forex_idea_verdicts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forex_idea_verdicts" ADD CONSTRAINT "forex_idea_verdicts_analysis_request_id_analysis_requests_id_fk" FOREIGN KEY ("analysis_request_id") REFERENCES "public"."analysis_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forex_idea_verdicts" ADD CONSTRAINT "forex_idea_verdicts_idea_id_user_id_fk" FOREIGN KEY ("idea_id","user_id") REFERENCES "public"."forex_ideas"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "forex_idea_verdicts_request_id_idea_id_idx" ON "forex_idea_verdicts" USING btree ("analysis_request_id","idea_id");--> statement-breakpoint
CREATE INDEX "forex_idea_verdicts_user_id_idea_id_created_at_idx" ON "forex_idea_verdicts" USING btree ("user_id","idea_id","created_at");--> statement-breakpoint
ALTER TABLE "analysis_requests" ADD CONSTRAINT "analysis_requests_subject_kind_check" CHECK ("analysis_requests"."subject_kind" in ('signal', 'contemplated_operation', 'held_operation', 'backtest_run', 'suggestion', 'research', 'forex_research'));--> statement-breakpoint
-- A forex idea's verdict is append-only like a research idea's (docs/adr/0090 section 14): the
-- application only inserts, and this trigger makes that a database invariant. DELETE stays
-- allowed so the account-deletion cascade removes these rows with the user. Reuses
-- `research_rows_immutable()`, created by migration 0048 for the same purpose.
CREATE TRIGGER "forex_idea_verdicts_no_update"
BEFORE UPDATE ON "forex_idea_verdicts"
FOR EACH ROW EXECUTE FUNCTION "research_rows_immutable"();