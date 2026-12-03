import type { ForexAccountCurrency } from "@fetha/contracts";
import type { Candle, MarketView } from "@fetha/engine";

import { barsOf } from "./forex-bars";
import {
  forexPairSchema,
  type ForexBar,
  type ForexHourlyBar,
  type ForexPair,
  type ForexSource,
  type ForexTimeframe,
} from "./forex-types";

// The survivorship note ADR-0004 asks of a dataset, for a pair that cannot be delisted: what the
// provider's candles are (docs/adr/0089 section 10).
const DATASET_NOTES: Record<ForexSource, string[]> = {
  twelve_data: [
    "Twelve Data hourly mid bars (no bid or ask), fetched with the user's own key; 240m and D1 bars are aggregated from them on the forex day closing at 17:00 New York.",
  ],
  oanda: [
    "OANDA complete hourly candles (mid, bid and ask), fetched with the user's own token; 240m and D1 bars are aggregated from the mid on the forex day closing at 17:00 New York.",
  ],
};

// ADR-0088 section 5's referenced instruments beyond the pair itself: the conversion candidates
// in the engine's order, leaving out any that repeats a currency and the pair's reciprocal.
export function conversionCandidates(
  pair: ForexPair,
  accountCurrency: ForexAccountCurrency,
): ForexPair[] {
  const base = pair.slice(0, 3);
  const quote = pair.slice(3);
  if (quote === accountCurrency) return [];
  const route = [
    quote + accountCurrency,
    accountCurrency + quote,
    `${quote}USD`,
    `USD${quote}`,
    `USD${accountCurrency}`,
    `${accountCurrency}USD`,
  ];
  const candidates: ForexPair[] = [];
  for (const candidate of route) {
    const parsed = forexPairSchema.safeParse(candidate);
    if (!parsed.success || candidate === pair || candidate === quote + base) continue;
    if (!candidates.includes(parsed.data)) candidates.push(parsed.data);
  }
  return candidates;
}

type Aggregate = (hourly: readonly ForexHourlyBar[], timeframe: ForexTimeframe) => ForexBar[];

function candlesOf(
  pair: ForexPair,
  bars: readonly ForexBar[],
  timeframe: ForexTimeframe,
  until: Date,
): Candle[] {
  return bars
    .filter((bar) => Date.parse(bar.asOf) <= until.getTime())
    .map((bar) => ({
      ticker: pair,
      timeframe,
      session: bar.session,
      asOf: bar.asOf,
      open: bar.mid.open,
      high: bar.mid.high,
      low: bar.mid.low,
      close: bar.mid.close,
      tradedQuantity: bar.volume ?? 0,
    }));
}

export interface ForexViewInput {
  pair: ForexPair;
  timeframe: ForexTimeframe;
  until: Date;
  source: ForexSource;
  accountCurrency: ForexAccountCurrency;
  hourly: ReadonlyMap<ForexPair, readonly ForexHourlyBar[]>;
}

function memoizedBars(
  hourly: ReadonlyMap<ForexPair, readonly ForexHourlyBar[]>,
  aggregate: Aggregate,
): (pair: ForexPair, timeframe: ForexTimeframe) => readonly ForexBar[] | undefined {
  const memo = new Map<string, ForexBar[]>();
  return (pair, timeframe) => {
    const series = hourly.get(pair);
    if (series === undefined) return undefined;
    const key = `${pair}:${timeframe}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const bars = aggregate(series, timeframe);
    memo.set(key, bars);
    return bars;
  };
}

function viewOf(
  { pair, timeframe, until, source, accountCurrency }: Omit<ForexViewInput, "hourly">,
  barsFor: (pair: ForexPair, timeframe: ForexTimeframe) => readonly ForexBar[] | undefined,
): MarketView {
  const conversions = conversionCandidates(pair, accountCurrency).flatMap((candidate) => {
    const bars = barsFor(candidate, "60m");
    return bars === undefined ? [] : candlesOf(candidate, bars, "60m", until);
  });
  return {
    calendar: [],
    candles: [...candlesOf(pair, barsFor(pair, timeframe) ?? [], timeframe, until), ...conversions],
    corporateActions: [],
    optionSeries: [],
    optionPrices: [],
    quotes: [],
    macro: [],
    dividendYields: [],
    impliedVolatilityIndex: [],
    datasetNotes: DATASET_NOTES[source],
  };
}

// The one place a forex view is built (docs/adr/0090 section 11): the pair at the strategy's
// timeframe and its conversion candidates' hourly candles, all cut at `until`. No quotes (the
// spread is the user's setting) and an empty calendar: no forex method reads it.
export function buildForexView(input: ForexViewInput): MarketView {
  return viewOf(input, memoizedBars(input.hourly, barsOf));
}

// The desk's D1 view of every pair, aggregating each cached series once per timeframe however
// many pairs read it as a conversion candidate.
export function forexDeskViews(
  {
    pairs,
    until,
    source,
    accountCurrency,
    hourly,
  }: Omit<ForexViewInput, "pair" | "timeframe"> & { pairs: readonly ForexPair[] },
  aggregate: Aggregate = barsOf,
): Map<ForexPair, MarketView> {
  const barsFor = memoizedBars(hourly, aggregate);
  return new Map(
    pairs.map((pair) => [
      pair,
      viewOf({ pair, timeframe: "D1", until, source, accountCurrency }, barsFor),
    ]),
  );
}
