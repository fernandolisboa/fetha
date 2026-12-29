import { contemplatedLegSchema, decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { z } from "zod";

import { chatDraftSchema } from "./request-schema";
import {
  chatEfforts,
  chatFailureReasons,
  chatMarketSubjectKinds,
  chatStoredSubjectKinds,
  chatToolNames,
} from "./types";

// What the chat routes send, read back at the client edge: JSON carries dates as ISO strings.
const dateSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

const assumedPriceSchema = z.object({
  ticker: z.string(),
  price: decimalStringSchema,
  origin: z.enum(["typed", "estimated"]),
  close: z.object({ price: decimalStringSchema, session: sessionDateSchema }).nullable(),
});

// A stored draft that cannot be read is sent with no legs (subject-row.ts).
const draftSchema = chatDraftSchema.extend({ legs: z.array(contemplatedLegSchema) });

const subjectSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(chatMarketSubjectKinds), ticker: z.string() }),
  z.object({ kind: z.enum(chatStoredSubjectKinds), ticker: z.string(), id: z.string() }),
  z.object({
    kind: z.literal("draft_operation"),
    ticker: z.string(),
    draft: draftSchema,
  }),
]);

export const exchangeSchema = z.object({
  id: z.string(),
  question: z.string(),
  askedAt: dateSchema,
  state: z.discriminatedUnion("status", [
    z.object({ status: z.literal("pending") }),
    z.object({
      status: z.literal("answered"),
      reply: z.string(),
      model: z.string(),
      effort: z.enum(chatEfforts),
      reads: z.array(z.object({ tool: z.enum(chatToolNames), ticker: z.string() })),
      sessions: z.array(z.object({ ticker: z.string(), session: sessionDateSchema })),
      web: z.object({
        queries: z.array(z.string()),
        sources: z.array(
          z.object({
            id: z.string(),
            url: z.string().startsWith("https://"),
            site: z.string(),
            title: z.string(),
          }),
        ),
      }),
      assumedPrices: z.array(assumedPriceSchema),
      builder: z
        .object({ href: z.string().startsWith("/carteira/"), structure: z.string() })
        .nullable(),
    }),
    z.object({
      status: z.literal("failed"),
      reason: z.enum(chatFailureReasons),
      queries: z.array(z.string()),
    }),
  ]),
});

export const summarySchema = z.object({
  id: z.string(),
  title: z.string(),
  subject: subjectSchema,
  lastAskedAt: dateSchema,
});

export const costSchema = z.object({ estimatedUsd: z.string().nullable(), partial: z.boolean() });

export const quotaSchema = z.object({ used: z.number(), cap: z.number() });

export const conversationSchema = summarySchema.extend({
  exchanges: z.array(exchangeSchema),
  cost: costSchema,
  modelOptionId: z.string().nullable(),
});

const panelShape = { conversations: z.array(summarySchema), quota: quotaSchema };

export const panelDataSchema = z.discriminatedUnion("status", [
  z.object({
    ...panelShape,
    status: z.literal("ready"),
    models: z.array(z.object({ id: z.string(), label: z.string() })),
    defaultModelId: z.string(),
  }),
  z.object({ ...panelShape, status: z.literal("own_key_missing") }),
  z.object({ ...panelShape, status: z.literal("own_key_unreadable") }),
]);
