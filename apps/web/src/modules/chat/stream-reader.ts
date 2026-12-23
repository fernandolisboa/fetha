import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { z } from "zod";

import { chatDraftSchema } from "./request-schema";
import {
  chatEfforts,
  chatFailureReasons,
  chatMarketSubjectKinds,
  chatRefusalCodes,
  chatStoredSubjectKinds,
  chatToolNames,
  type AskChatBody,
  type ChatRefusalCode,
  type ChatStreamEvent,
} from "./types";

const dateSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

const assumedPriceSchema = z.object({
  ticker: z.string(),
  price: decimalStringSchema,
  origin: z.enum(["typed", "estimated"]),
  close: z.object({ price: decimalStringSchema, session: sessionDateSchema }).nullable(),
});

const subjectSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(chatMarketSubjectKinds), ticker: z.string() }),
  z.object({ kind: z.enum(chatStoredSubjectKinds), ticker: z.string(), id: z.string() }),
  z.object({
    kind: z.literal("draft_operation"),
    ticker: z.string(),
    draft: chatDraftSchema,
  }),
]);

const exchangeSchema = z.object({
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

const eventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("accepted"),
    conversation: z.object({
      id: z.string(),
      title: z.string(),
      subject: subjectSchema,
      lastAskedAt: dateSchema,
    }),
    exchangeId: z.string(),
  }),
  z.object({
    type: z.literal("progress"),
    step: z.enum(["thinking", "checking", "correcting", "searching_web", ...chatToolNames]),
    ticker: z.string().nullable(),
  }),
  z.object({
    type: z.literal("settled"),
    exchange: exchangeSchema,
    cost: z.object({ estimatedUsd: z.string().nullable(), partial: z.boolean() }),
    quota: z.object({ used: z.number(), cap: z.number() }),
  }),
]);

export async function readChatStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: ChatStreamEvent) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  const emit = (line: string) => {
    if (line.trim() !== "") onEvent(eventSchema.parse(JSON.parse(line)));
  };
  for (;;) {
    const { done, value } = await reader.read();
    buffered += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    lines.forEach(emit);
    if (done) break;
  }
  emit(buffered);
}

export type AskChatResult =
  | { kind: "stream"; body: ReadableStream<Uint8Array> }
  | { kind: "refused"; code: ChatRefusalCode }
  | { kind: "failed" };

const refusalSchema = z.object({ code: z.enum(chatRefusalCodes) });

export async function askChatQuestion(
  question: AskChatBody,
  fetcher: typeof fetch = fetch,
): Promise<AskChatResult> {
  try {
    const response = await fetcher("/api/chat/questions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(question),
    });
    if (response.ok && response.body) return { kind: "stream", body: response.body };
    const refusal = refusalSchema.safeParse(await response.json());
    return refusal.success ? { kind: "refused", code: refusal.data.code } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}
