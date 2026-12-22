ALTER TABLE "chat_conversations" DROP CONSTRAINT "chat_conversations_subject_kind_check";--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "subject_id" text;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD COLUMN "subject_draft" jsonb;--> statement-breakpoint
ALTER TABLE "chat_exchanges" ADD COLUMN "subject_state" text;--> statement-breakpoint
ALTER TABLE "chat_exchanges" ADD COLUMN "assumed_prices" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_subject_id_check" CHECK (("chat_conversations"."subject_kind" in ('held_operation', 'contemplated_operation', 'suggestion')) = ("chat_conversations"."subject_id" is not null));--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_subject_draft_check" CHECK (("chat_conversations"."subject_kind" = 'draft_operation') = ("chat_conversations"."subject_draft" is not null));--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_subject_kind_check" CHECK ("chat_conversations"."subject_kind" in ('asset', 'option', 'held_operation', 'contemplated_operation', 'suggestion', 'draft_operation'));