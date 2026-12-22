import { z } from "zod";

import type {
  ChatCallUsage,
  ChatModelClient,
  ChatModelInput,
  ChatModelRequest,
  ChatModelStep,
} from "./model-client";
import { chatStoredSubjectKinds } from "./types";

// The scripted model of the e2e run, where no provider key exists (`readE2EChatReplay`). It
// answers from what it is shown, so the real tools, the figure check and the replay of history
// are all exercised.
export const E2E_CHAT_MODEL_OPTION = { id: "replay:test", label: "Modelo de teste" } as const;

const INVENTED_REPLY = "Sem fonte nenhuma, eu diria que vale R$ 987.654,32.";

const usage: ChatCallUsage = {
  model: E2E_CHAT_MODEL_OPTION.label,
  uncachedInputTokens: 0,
  cachedInputTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  estimatedCostUsd: null,
};

const contextSchema = z.object({
  subject: z.object({ kind: z.string(), underlying: z.string() }),
});
const assetFactsSchema = z.object({ close: z.string(), session: z.string() });
const OPERATION_KINDS: readonly string[] = [...chatStoredSubjectKinds, "draft_operation"];
const WRITTEN_PRICE =
  /\b([A-Z][A-Z0-9]{3,11}) (?:está )?a (?:R\$ )?(\d{1,6}(?:,\d{1,4})?)(?!,?\d)/g;
const WRITTEN_LEG = /\b(compra|venda) (\d+) ([A-Z][A-Z0-9]{3,11})\b/gi;

const pricingSchema = z.object({ maxLoss: z.string() });
const operationFactsSchema = z.object({
  prices: z
    .array(
      z.object({
        ticker: z.string(),
        price: z.string(),
        origin: z.string(),
        lastClose: z.string().nullable(),
      }),
    )
    .min(1),
  pricing: pricingSchema,
});
const comparisonFactsSchema = z.object({
  current: z.object({ pricing: pricingSchema }),
  variation: z.object({ pricing: pricingSchema }),
});
const replayedReadsSchema = z.array(z.object({ tool: z.string(), facts: z.unknown() }));

function blockOf(message: string, tag: string): unknown {
  const match = new RegExp(`<${tag}>\\n(.*)\\n</${tag}>`).exec(message);
  return match?.[1] === undefined ? null : (JSON.parse(match[1]) as unknown);
}

function questionOf(message: string): string {
  const closing = /<\/(?:context|facts_read)>\n\n/g;
  let start = 0;
  while (closing.exec(message)) start = closing.lastIndex;
  return message.slice(start);
}

function quote({ close, session }: z.infer<typeof assetFactsSchema>): string {
  return `fechamento de ${close} no pregão de ${session}`;
}

function replayedAsset(message: string): z.infer<typeof assetFactsSchema> | null {
  const reads = replayedReadsSchema.safeParse(blockOf(message, "facts_read"));
  if (!reads.success) return null;
  const asset = assetFactsSchema.safeParse(
    reads.data.find((read) => read.tool === "read_asset")?.facts,
  );
  return asset.success ? asset.data : null;
}

function readSubjectAsset(current: string): ChatModelStep {
  const context = contextSchema.safeParse(blockOf(current, "context"));
  if (!context.success) return { kind: "unusable", usage };
  const ticker = context.data.subject.underlying;
  return {
    kind: "tool_calls",
    calls: [{ id: "replay-read", name: "read_asset", input: { ticker } }],
    usage,
  };
}

function operationCall(asked: string): { name: string; input: unknown } {
  const prices = [...asked.matchAll(WRITTEN_PRICE)].map(([, ticker, price]) => ({
    ticker,
    price,
  }));
  const written = prices.length > 0 ? { prices } : {};
  const legs = [...asked.matchAll(WRITTEN_LEG)].map(([, side, quantity, ticker]) => ({
    side: side?.toLowerCase() === "compra" ? "buy" : "sell",
    ticker,
    quantity: Number(quantity),
  }));
  return asked.toLowerCase().includes("variação") && legs.length > 0
    ? { name: "compare_operation", input: { legs, ...written } }
    : { name: "read_operation", input: written };
}

function operationReply(facts: unknown): string | null {
  const comparison = comparisonFactsSchema.safeParse(facts);
  if (comparison.success) {
    const { current, variation } = comparison.data;
    return `Na variação a perda máxima é de ${variation.pricing.maxLoss}; na operação atual, ${current.pricing.maxLoss}.`;
  }
  const operation = operationFactsSchema.safeParse(facts);
  const [underlying] = operation.data?.prices ?? [];
  if (!operation.success || !underlying) return null;
  const { maxLoss } = operation.data.pricing;
  const close = underlying.lastClose ? ` (último fechamento: ${underlying.lastClose})` : "";
  return underlying.origin === "typed"
    ? `Com a ${underlying.ticker} a ${underlying.price}, que você digitou${close}, a perda máxima é de ${maxLoss}.`
    : `No fechamento, a ${underlying.ticker} vale ${underlying.price} e a perda máxima é de ${maxLoss}.`;
}

function operationStep(current: string, input: ChatModelInput): ChatModelStep {
  if (input.kind === "start") {
    return {
      kind: "tool_calls",
      calls: [{ id: "replay-read", ...operationCall(questionOf(current)) }],
      usage,
    };
  }
  const content = input.kind === "tool_results" ? input.results[0] : undefined;
  if (!content || content.isError) {
    return { kind: "reply", text: "Não consegui ler essa operação.", usage };
  }
  const text = operationReply(JSON.parse(content.content));
  return text === null ? { kind: "unusable", usage } : { kind: "reply", text, usage };
}

function stepFor(request: ChatModelRequest, input: ChatModelInput): ChatModelStep {
  const current = request.messages.at(-1)?.text ?? "";
  if (questionOf(current).toLowerCase().includes("sem fonte")) {
    return { kind: "reply", text: INVENTED_REPLY, usage };
  }
  const context = contextSchema.safeParse(blockOf(current, "context"));
  if (context.success && OPERATION_KINDS.includes(context.data.subject.kind)) {
    return operationStep(current, input);
  }
  const [first] = request.messages;
  const followsUp = request.messages.length > 1 && first !== undefined;
  const asked = followsUp ? `Antes você perguntou: "${questionOf(first.text)}". ` : "";
  if (input.kind === "start") {
    const replayed = followsUp ? replayedAsset(first.text) : null;
    // With the facts left out (a newer close, or another session's prices), it reads again.
    return replayed
      ? { kind: "reply", text: `${asked}O que eu li continua valendo: ${quote(replayed)}.`, usage }
      : readSubjectAsset(current);
  }
  const content = input.kind === "tool_results" ? input.results[0] : undefined;
  if (!content || content.isError) {
    return { kind: "reply", text: "Não consegui ler os dados desse ativo.", usage };
  }
  const asset = assetFactsSchema.safeParse(JSON.parse(content.content));
  return asset.success
    ? { kind: "reply", text: `${asked}Pelo que li, o ${quote(asset.data)}.`, usage }
    : { kind: "unusable", usage };
}

export function createE2EReplayChatClient(): ChatModelClient {
  return {
    open(request) {
      return { next: (input) => Promise.resolve(stepFor(request, input)) };
    },
  };
}
