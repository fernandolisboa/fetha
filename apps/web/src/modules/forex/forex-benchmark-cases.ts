import { engine, type Candle, type MarketView } from "@fetha/engine";
import {
  forexStrategyDefinitionInputSchema,
  type Condition,
  type DecimalString,
  type ForexAccount,
  type ForexInstrument,
  type ForexStrategyDefinition,
  type ForexTimeframe,
  type MinorUnits,
} from "@fetha/contracts";

import { forexStrategyById } from "./strategy-catalog";

const decimal = (value: string): DecimalString => value as DecimalString;

const PAIR = "EURUSD";
const ACCOUNT: ForexAccount = { currency: "USD" };
const INSTRUMENT: ForexInstrument = { pair: PAIR, spreadPips: decimal("1") };
const CAPITAL = 1_000_000 as MinorUnits;

// docs/adr/0089 section 5 and 11: the slowest definition the engine admits over
// `MAX_FOREX_BACKTEST_BARS` walked bars is `rsi(1..21)` on `60m` (110.9M work units, under the
// 120M budget). An `or` of 21 distinct readings, one `rsi` length each, reproduces that work
// without depending on the engine's own internal test support (packages/engine/src/test is
// private to the package).
function worstAdmittedDefinition(): ForexStrategyDefinition {
  const conditions = Array.from({ length: 21 }, (_, index): Condition => ({
    kind: "compare",
    left: { kind: "price", field: "close" },
    comparator: ">",
    right: { kind: "indicator", indicator: { kind: "rsi", length: index + 1 } },
  })) as [Condition, ...Condition[]];
  return {
    instrument: "fx_pair",
    name: "forex-benchmark worst-admitted",
    timeframe: "60m",
    long: {
      entry: { kind: "or", conditions },
      exit: [{ kind: "stop", level: { kind: "pips", pips: decimal("50") } }],
    },
    sizing: { kind: "fixed_risk", fraction: decimal("0.02") },
  };
}

function catalogDefinition(id: string): ForexStrategyDefinition {
  const entry = forexStrategyById(id);
  if (entry === null) throw new Error(`forex-benchmark-cases: unknown catalog strategy ${id}`);
  return entry.definition;
}

export const forexBenchmarkCaseIds = [
  "worst-admitted",
  "trend-full",
  "donchian-full",
  "revert-full",
] as const;
export type ForexBenchmarkCaseId = (typeof forexBenchmarkCaseIds)[number];

export function isForexBenchmarkCaseId(value: string): value is ForexBenchmarkCaseId {
  return (forexBenchmarkCaseIds as readonly string[]).includes(value);
}

interface ForexBenchmarkCase {
  definition: ForexStrategyDefinition;
  timeframe: ForexTimeframe;
  bars: number;
}

// docs/adr/0090 section 5, "The benchmark": the four cases the real route's `maxDuration` is
// measured against. `trend-full` and `donchian-full` are the catalog's `D1` references at a
// full cache (520 walked bars); `revert-full` is the `240m` reference at a full cache (3,110
// walked bars); `worst-admitted` is the slowest definition the engine admits at all, over
// `MAX_FOREX_BACKTEST_BARS` (20,000) walked `60m` bars.
export function forexBenchmarkCase(id: ForexBenchmarkCaseId): ForexBenchmarkCase {
  switch (id) {
    case "worst-admitted":
      return { definition: worstAdmittedDefinition(), timeframe: "60m", bars: 20_000 };
    case "trend-full":
      return { definition: catalogDefinition("fx-trend-sma-50-200"), timeframe: "D1", bars: 520 };
    case "donchian-full":
      return { definition: catalogDefinition("fx-donchian-20-10"), timeframe: "D1", bars: 520 };
    case "revert-full":
      return {
        definition: catalogDefinition("fx-bollinger-rsi-revert"),
        timeframe: "240m",
        bars: 3_110,
      };
  }
}

// A deterministic, in-process series: no two calls with the same `timeframe` and `count` ever
// differ, and no network or database I/O backs it. The small drift keeps every reading (sma,
// rsi, bollinger, adx, donchian...) fed varying prices instead of the degenerate, flat series a
// constant price would give them.
function syntheticCandles(timeframe: ForexTimeframe, count: number): Candle[] {
  const calendar = engine.forexCalendar({ from: "2000-01-03", to: "2030-12-31", timeframe });
  if (!calendar.ok) {
    throw new Error("forex-benchmark-cases: the calendar refused the synthetic range");
  }
  const slots = calendar.value.slots.slice(0, count);
  if (slots.length !== count) {
    throw new Error(
      `forex-benchmark-cases: only ${String(slots.length)} ${timeframe} slots available, need ${String(count)}`,
    );
  }

  let price = 1.1;
  return slots.map((slot, index) => {
    const drift = Math.sin(index / 7) * 0.001 + Math.cos(index / 13) * 0.0006;
    const open = price;
    price = Math.max(0.5, price + drift);
    const high = Math.max(open, price) + 0.0004;
    const low = Math.min(open, price) - 0.0004;
    return {
      ticker: PAIR,
      timeframe,
      session: slot.session,
      asOf: slot.close,
      open: decimal(open.toFixed(5)),
      high: decimal(high.toFixed(5)),
      low: decimal(low.toFixed(5)),
      close: decimal(price.toFixed(5)),
      tradedQuantity: 0,
    };
  });
}

function emptyViewFields(): Omit<MarketView, "candles"> {
  return {
    calendar: [],
    corporateActions: [],
    optionSeries: [],
    optionPrices: [],
    quotes: [],
    macro: [],
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

export interface ForexBenchmarkResult {
  bars: number;
  ms: number;
  ok: boolean;
}

// Times exactly one `runForexBacktest`, over the case's own synthetic series, with
// `performance.now()` (docs/adr/0090 section 5). Never throws on an engine refusal: `ok: false`
// is itself a measurement (how long the engine took to refuse), useful if a case ever drifts
// out of the work budget again.
// The three catalog cases run with the same `walkForward: { windowSessions: 130 }` as
// `computeForexSummary`'s own call to the engine (docs/adr/0090 section 10), so the benchmark
// measures the route's real shape; `worst-admitted` has no catalog strategy behind it and stays
// without walk-forward, the worst case for raw bar-walking work alone.
const CATALOG_WALK_FORWARD_WINDOW_SESSIONS = 130;

export function walkForwardFor(id: ForexBenchmarkCaseId): { windowSessions: number } | null {
  return id === "worst-admitted" ? null : { windowSessions: CATALOG_WALK_FORWARD_WINDOW_SESSIONS };
}

export async function runForexBenchmarkCase(
  id: ForexBenchmarkCaseId,
): Promise<ForexBenchmarkResult> {
  const benchmarkCase = forexBenchmarkCase(id);
  forexStrategyDefinitionInputSchema.parse(benchmarkCase.definition);
  const candles = syntheticCandles(benchmarkCase.timeframe, benchmarkCase.bars);
  const first = candles[0];
  const last = candles.at(-1);
  if (first === undefined || last === undefined) {
    throw new Error("forex-benchmark-cases: no candles generated");
  }
  const view: MarketView = { ...emptyViewFields(), candles };

  const started = performance.now();
  const run = await engine.runForexBacktest({
    view,
    config: {
      strategy: { id, definition: benchmarkCase.definition },
      instrument: INSTRUMENT,
      account: ACCOUNT,
      period: { from: first.session, to: last.session },
      initialCapital: CAPITAL,
      slippagePips: decimal("0"),
      walkForward: walkForwardFor(id),
    },
  });
  const ms = performance.now() - started;

  return { bars: benchmarkCase.bars, ms, ok: run.ok };
}
