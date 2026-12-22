import { tickerSchema } from "@fetha/contracts";
import { z } from "zod";

import { chatSubjectKinds, MAX_QUESTION_CHARS, MAX_TITLE_CHARS } from "./types";

// Postgres text cannot hold a NUL, so it is refused here rather than failing on insert.
const storableText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !value.includes("\u0000"));

export const chatIdSchema = z.uuid();
export const chatTitleSchema = storableText(MAX_TITLE_CHARS);

export const askChatBodySchema = z.strictObject({
  conversationId: chatIdSchema.nullable(),
  subject: z.strictObject({ kind: z.enum(chatSubjectKinds), ticker: tickerSchema }),
  question: storableText(MAX_QUESTION_CHARS),
  modelId: z.string().min(1).max(100),
  webSearch: z.boolean().default(false),
});
