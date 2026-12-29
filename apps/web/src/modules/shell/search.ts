import { decimalStringSchema, optionRightSchema, sessionDateSchema } from "@fetha/contracts";
import { z } from "zod";

import { formatDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { sessionDateToDisplayDate } from "@/modules/market-data/client";

import { t } from "./strings";

const instrumentHitSchema = z.object({ ticker: z.string() });

const optionSeriesHitSchema = z.object({
  ticker: z.string(),
  underlying: z.string(),
  right: optionRightSchema,
  strike: decimalStringSchema,
  expiry: z.string(),
});

const strategyHitSchema = z.object({ id: z.string(), name: z.string() });

function searchOutcomeSchema<Hit extends z.ZodType>(hit: Hit) {
  return z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), results: z.array(hit) }),
    z.object({ status: z.literal("error"), error: z.literal("rate_limited") }),
  ]);
}

export const searchOutcomesSchema = z.object({
  instruments: searchOutcomeSchema(instrumentHitSchema),
  optionSeries: searchOutcomeSchema(optionSeriesHitSchema),
  strategies: searchOutcomeSchema(strategyHitSchema),
});

export type InstrumentSearchHit = z.infer<typeof instrumentHitSchema>;
export type OptionSeriesSearchHit = z.infer<typeof optionSeriesHitSchema>;
export type StrategySearchHit = z.infer<typeof strategyHitSchema>;
export type SearchOutcomes = z.infer<typeof searchOutcomesSchema>;

export type MergedSearchOutcome =
  | {
      kind: "ok";
      instruments: InstrumentSearchHit[];
      optionSeries: OptionSeriesSearchHit[];
      strategies: StrategySearchHit[];
      throttled: boolean;
    }
  | { kind: "rate_limited" };

function resultsOf<Hit>(outcome: { status: "ok"; results: Hit[] } | { status: "error" }): Hit[] {
  return outcome.status === "ok" ? outcome.results : [];
}

export function mergeSearchOutcomes(outcomes: SearchOutcomes): MergedSearchOutcome {
  const statuses = [outcomes.instruments, outcomes.optionSeries, outcomes.strategies].map(
    (outcome) => outcome.status,
  );
  if (statuses.every((status) => status === "error")) {
    return { kind: "rate_limited" };
  }
  return {
    kind: "ok",
    instruments: resultsOf(outcomes.instruments),
    optionSeries: resultsOf(outcomes.optionSeries),
    strategies: resultsOf(outcomes.strategies),
    throttled: statuses.includes("error"),
  };
}

export function instrumentHref(ticker: string): string {
  return `/ativos/${encodeURIComponent(ticker)}`;
}

export function optionSeriesHref(ticker: string): string {
  return `/opcoes/${encodeURIComponent(ticker)}`;
}

export function strategyHref(strategyId: string): string {
  return `/estrategias/${encodeURIComponent(strategyId)}`;
}

const FOREX_MODULE_NAMES = ["forex", "fx", "cambio", "moedas"] as const;
const FOREX_HREF = "/forex";

export interface ModuleSearchHit {
  href: typeof FOREX_HREF;
}

function foldQuery(query: string): string {
  return query.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export function matchForexModule(query: string, pairs: readonly string[]): ModuleSearchHit[] {
  const needle = foldQuery(query);
  if (needle.length < 2) return [];
  const byName = FOREX_MODULE_NAMES.some((name) => name.startsWith(needle));
  const asPair = needle.replace("/", "").toUpperCase();
  return byName || pairs.includes(asPair) ? [{ href: FOREX_HREF }] : [];
}

export function optionSeriesSummary(hit: OptionSeriesSearchHit): string {
  const expiry = formatDate(sessionDateToDisplayDate(sessionDateSchema.parse(hit.expiry)));
  return [hit.underlying, t.search.optionRight[hit.right], formatDecimal(hit.strike), expiry].join(
    " · ",
  );
}
