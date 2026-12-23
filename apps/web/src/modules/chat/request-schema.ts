import { contemplatedLegSchema, tickerSchema } from "@fetha/contracts";
import { z } from "zod";

import {
  chatEfforts,
  chatMarketSubjectKinds,
  chatStoredSubjectKinds,
  DEFAULT_CHAT_EFFORT,
  MAX_QUESTION_CHARS,
  MAX_TITLE_CHARS,
} from "./types";

const MAX_DRAFT_LEGS = 8;
const MAX_REFERENCE_CHARS = 200;

// Postgres text cannot hold a NUL, so it is refused here rather than failing on insert.
const storable = (value: string) => !value.includes("\u0000");
const storableText = (max: number) => z.string().trim().min(1).max(max).refine(storable);
const referenceSchema = z.string().min(1).max(MAX_REFERENCE_CHARS).refine(storable);

export const chatDraftSchema = z.strictObject({
  legs: z.array(contemplatedLegSchema).min(1).max(MAX_DRAFT_LEGS),
  recipeId: referenceSchema.nullable(),
});

const chatSubjectSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(chatMarketSubjectKinds), ticker: tickerSchema }),
  z.strictObject({
    kind: z.enum(chatStoredSubjectKinds),
    ticker: tickerSchema,
    id: referenceSchema,
  }),
  z.strictObject({
    kind: z.literal("draft_operation"),
    ticker: tickerSchema,
    draft: chatDraftSchema,
  }),
]);

export const chatIdSchema = z.uuid();
export const chatTitleSchema = storableText(MAX_TITLE_CHARS);

export const askChatBodySchema = z.strictObject({
  conversationId: chatIdSchema.nullable(),
  subject: chatSubjectSchema,
  question: storableText(MAX_QUESTION_CHARS),
  modelId: z.string().min(1).max(100),
  webSearch: z.boolean().default(false),
  effort: z.enum(chatEfforts).default(DEFAULT_CHAT_EFFORT),
});
