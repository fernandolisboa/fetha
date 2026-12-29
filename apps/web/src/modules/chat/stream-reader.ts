import { z } from "zod";

import {
  chatRefusalCodes,
  chatToolNames,
  type AskChatBody,
  type ChatRefusalCode,
  type ChatStreamEvent,
} from "./types";
import { costSchema, exchangeSchema, quotaSchema, summarySchema } from "./wire-schema";

const eventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("accepted"),
    conversation: summarySchema,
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
    cost: costSchema,
    quota: quotaSchema,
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
