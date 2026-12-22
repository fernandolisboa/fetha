import { decimalStringSchema, sessionDateSchema, type AnalysisFact } from "@fetha/contracts";
import { z } from "zod";

import {
  chatToolNames,
  type ChatAssumedPrice,
  type ChatReadSession,
  type ChatToolName,
} from "./types";

// What one successful tool call put in front of the model, as stored for replay.
export interface StoredRead {
  tool: ChatToolName;
  ticker: string;
  sessions: ChatReadSession[];
  facts: AnalysisFact;
  assumedPrices: ChatAssumedPrice[];
}

// No length caps, unlike `analysisFactSchema`: a stored fact was already shown to the model, and
// refusing to read a long one back would silently drop it from the replay.
const storedFactSchema: z.ZodType<AnalysisFact> = z.lazy(() =>
  z.union([
    z.string(),
    z.null(),
    z.array(storedFactSchema),
    z.record(z.string(), storedFactSchema),
  ]),
);

const readSessionSchema = z.strictObject({ ticker: z.string(), session: sessionDateSchema });

export const assumedPriceSchema = z.strictObject({
  ticker: z.string(),
  price: decimalStringSchema,
  origin: z.enum(["typed", "estimated"]),
  close: z.strictObject({ price: decimalStringSchema, session: sessionDateSchema }).nullable(),
});

const storedReadSchema = z.strictObject({
  tool: z.enum(chatToolNames),
  ticker: z.string(),
  sessions: z.array(readSessionSchema),
  facts: storedFactSchema,
  assumedPrices: z.array(assumedPriceSchema).default([]),
});

// Postgres refuses a NUL and a lone surrogate in jsonb, and third-party text can carry either.
export function storableText(text: string): string {
  return text.toWellFormed().replaceAll("\u0000", "");
}

export function storableFact(fact: AnalysisFact): AnalysisFact {
  if (fact === null) return null;
  if (typeof fact === "string") return storableText(fact);
  if (isFactList(fact)) return fact.map(storableFact);
  return Object.fromEntries(Object.entries(fact).map(([key, value]) => [key, storableFact(value)]));
}

function isFactList(fact: AnalysisFact): fact is readonly AnalysisFact[] {
  return Array.isArray(fact);
}

export function parseReadSessions(value: unknown): ChatReadSession[] {
  const parsed = z.array(readSessionSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function parseAssumedPrices(value: unknown): ChatAssumedPrice[] {
  const parsed = z.array(assumedPriceSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function parseStoredReads(value: unknown): StoredRead[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = storedReadSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}
