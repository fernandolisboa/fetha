import { Decimal } from "decimal.js";
import { z } from "zod";
import type { AnalysisFacts, DecimalString } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { formatPriceBRL } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";
import { isMarketIndex, latestCandle, type CandleRow } from "@/modules/market-data";

import type { ChatToolName } from "../types";
import type { ChatToolContext, ChatToolDefinition, ChatToolOutcome, PricedStructure } from "./tool";

export const INVALID_INPUT = "Invalid input for this tool. Follow its input schema.";
export const UNKNOWN_TICKER = "Unknown ticker: Fetha holds no data for it.";
export const UNAVAILABLE = "Fetha cannot compute this with the data it holds.";

export const CONTRACT_SIZE = 100;
export const MAX_THIRD_PARTY_TEXT = 200;

export function defineTool<Input>(definition: {
  name: ChatToolName;
  description: string;
  schema: z.ZodType<Input>;
  execute: (context: ChatToolContext, input: Input) => Promise<ChatToolOutcome>;
}): ChatToolDefinition {
  const { name, description, schema, execute } = definition;
  const inputSchema: Record<string, unknown> = { ...z.toJSONSchema(schema, { io: "input" }) };
  delete inputSchema.$schema;
  return {
    name,
    description,
    inputSchema,
    run(context, input) {
      const parsed = schema.safeParse(input);
      return parsed.success
        ? execute(context, parsed.data)
        : Promise.resolve(failed(INVALID_INPUT));
    },
  };
}

export function failed(error: string): ChatToolOutcome {
  return { ok: false, error };
}

export function marketFacts(
  ticker: string,
  facts: AnalysisFacts,
  structure: PricedStructure | null = null,
): ChatToolOutcome {
  return { ok: true, ticker, facts, readsMarketData: true, structure };
}

// The newest candle is what makes a ticker an asset Fetha knows; option series have none.
export function assetCandle(db: Database, ticker: string): Promise<CandleRow | null> {
  return latestCandle(db, ticker);
}

export function priceText(ticker: string, price: DecimalString): string {
  return isMarketIndex(ticker) ? `${formatDecimal(price)} pontos` : formatPriceBRL(price);
}

export function changeText(from: DecimalString, to: DecimalString): string | null {
  const base = new Decimal(from);
  if (base.isZero()) return null;
  return formatPercent(new Decimal(to).minus(base).dividedBy(base).toFixed(6) as DecimalString);
}

export function clipped(text: string): string {
  return text.length <= MAX_THIRD_PARTY_TEXT
    ? text
    : `${text.slice(0, MAX_THIRD_PARTY_TEXT - 1).trimEnd()}…`;
}
