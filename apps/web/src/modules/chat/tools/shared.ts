import { Decimal } from "decimal.js";
import { z } from "zod";
import type { AnalysisFacts, DecimalString, SessionDate } from "@fetha/contracts";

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
export const MAX_FACT_TEXT = 200;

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
  session: SessionDate | null,
  facts: AnalysisFacts,
  structure: PricedStructure | null = null,
): ChatToolOutcome {
  return { ok: true, ticker, facts, session, structure };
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

// Cut between code points, never inside a surrogate pair, to at most `max` UTF-16 units (what the
// facts schema counts).
export function clipped(text: string, max: number = MAX_FACT_TEXT): string {
  if (text.length <= max) return text;
  let kept = "";
  for (const point of text) {
    if (kept.length + point.length > max - 1) break;
    kept += point;
  }
  return `${kept.trimEnd()}…`;
}

const DIGIT_RUN = /\d(?:[\d.,/]*\d)?/g;
const LETTER_OR_DIGIT = /[\p{L}\p{N}_]/u;

// The same runs the figure check reads as figures (contracts `figuresIn`): "PETR4" is a name.
function masked(text: string): string {
  return text.replace(DIGIT_RUN, (run: string, start: number) =>
    LETTER_OR_DIGIT.test(text.charAt(start - 1)) ||
    LETTER_OR_DIGIT.test(text.charAt(start + run.length))
      ? run
      : "[número]",
  );
}

// Text written outside Fetha must never make a figure a trusted fact (docs/adr/0094 section 5).
// It is masked after being cut, since a cut can separate digits from the letters that made them
// part of a name.
export function thirdPartyText(text: string): string {
  const safe = masked(clipped(text));
  return safe.length <= MAX_FACT_TEXT ? safe : masked(clipped(safe, MAX_FACT_TEXT - 20));
}
