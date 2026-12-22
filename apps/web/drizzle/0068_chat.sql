CREATE TABLE "chat_conversations" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"subject_kind" text NOT NULL,
	"subject_ticker" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_conversations_subject_kind_check" CHECK ("chat_conversations"."subject_kind" in ('asset', 'option')),
	CONSTRAINT "chat_conversations_title_check" CHECK (length(trim("chat_conversations"."title")) > 0 and char_length("chat_conversations"."title") <= 80)
);--> statement-breakpoint
CREATE TABLE "chat_exchanges" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"usage_id" text NOT NULL,
	"position" integer NOT NULL,
	"question" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"facts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reply" text,
	"failure_reason" text,
	"newest_close" date,
	"sessions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"prompt_version" text NOT NULL,
	"model_option_id" text NOT NULL,
	"structure" jsonb,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "chat_exchanges_status_check" CHECK ("chat_exchanges"."status" in ('pending', 'answered', 'failed')),
	CONSTRAINT "chat_exchanges_position_check" CHECK ("chat_exchanges"."position" >= 0),
	CONSTRAINT "chat_exchanges_question_check" CHECK (length(trim("chat_exchanges"."question")) > 0 and char_length("chat_exchanges"."question") <= 2000),
	CONSTRAINT "chat_exchanges_failure_reason_check" CHECK ("chat_exchanges"."failure_reason" in ('refusal', 'truncated', 'timeout', 'unverified', 'key_rejected', 'provider_busy', 'provider_error', 'interrupted')),
	CONSTRAINT "chat_exchanges_reply_iff_answered_check" CHECK (("chat_exchanges"."status" = 'answered') = ("chat_exchanges"."reply" is not null)),
	CONSTRAINT "chat_exchanges_reason_iff_failed_check" CHECK (("chat_exchanges"."status" = 'failed') = ("chat_exchanges"."failure_reason" is not null))
);--> statement-breakpoint
CREATE TABLE "chat_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"model" text,
	"uncached_input_tokens" integer DEFAULT 0 NOT NULL,
	"cached_input_tokens" integer DEFAULT 0 NOT NULL,
	"cache_write_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"model_replies" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" numeric,
	"cost_partial" boolean DEFAULT false NOT NULL,
	CONSTRAINT "chat_usage_status_check" CHECK ("chat_usage"."status" in ('pending', 'answered', 'failed')),
	CONSTRAINT "chat_usage_counts_check" CHECK ("chat_usage"."uncached_input_tokens" >= 0 and "chat_usage"."cached_input_tokens" >= 0 and "chat_usage"."cache_write_tokens" >= 0 and "chat_usage"."output_tokens" >= 0 and "chat_usage"."model_replies" >= 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversations_id_user_id_idx" ON "chat_conversations" USING btree ("id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_usage_id_user_id_idx" ON "chat_usage" USING btree ("id","user_id");--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_exchanges" ADD CONSTRAINT "chat_exchanges_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_exchanges" ADD CONSTRAINT "chat_exchanges_conversation_id_user_id_fk" FOREIGN KEY ("conversation_id","user_id") REFERENCES "public"."chat_conversations"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_exchanges" ADD CONSTRAINT "chat_exchanges_usage_id_user_id_fk" FOREIGN KEY ("usage_id","user_id") REFERENCES "public"."chat_usage"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_usage" ADD CONSTRAINT "chat_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_conversations_user_id_last_asked_at_idx" ON "chat_conversations" USING btree ("user_id","last_asked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_exchanges_conversation_id_position_idx" ON "chat_exchanges" USING btree ("conversation_id","position");--> statement-breakpoint
CREATE INDEX "chat_exchanges_user_id_conversation_id_idx" ON "chat_exchanges" USING btree ("user_id","conversation_id");--> statement-breakpoint
CREATE INDEX "chat_usage_user_id_asked_at_idx" ON "chat_usage" USING btree ("user_id","asked_at");