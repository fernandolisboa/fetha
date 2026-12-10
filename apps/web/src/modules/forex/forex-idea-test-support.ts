import type {
  DecimalString,
  ForexAccount,
  ForexInstrument,
  ForexPair,
  ForexStrategyDefinition,
  ForexTimeframe,
  Instant,
  MinorUnits,
} from "@fetha/contracts";
import { engine, type Candle, type MarketView } from "@fetha/engine";

import { computeForexIdeaDefinitionDigest } from "./forex-idea-digest";
import { forexCandleSlots } from "./forex-calendar";
import type { ForexIdeaTimeLimit } from "./find-forex-ideas";
import type { NewForexIdea, ForexIdeaSide } from "./forex-ideas-repository";
import type { ForexHourlyBar, ForexSource } from "./forex-types";

const decimal = (value: string): DecimalString => value as DecimalString;
const HOUR_MS = 3_600_000;

function hourBar(
  time: string,
  [open, high, low, close]: [string, string, string, string],
): ForexHourlyBar {
  return {
    time,
    mid: { open, high, low, close } as ForexHourlyBar["mid"],
    bid: null,
    ask: null,
    volume: null,
  };
}

// Only a D1 slot's opening and closing hour decide whether `barsOf` (forex-bars.ts) produces
// that day's bar at all: the first hour carries the day's own open, the one just before close
// carries its high/low/close, reproducing an exact daily OHLC through the real hourly cache a
// scoring run reads.
export function fixtureDayBars(
  slot: { open: string; close: string },
  [open, high, low, close]: [string, string, string, string],
): ForexHourlyBar[] {
  const lastHour = new Date(Date.parse(slot.close) - HOUR_MS).toISOString();
  return [
    hourBar(slot.open, [open, open, open, open]),
    hourBar(lastHour, [open, high, low, close]),
  ];
}

export function fixtureD1Slot(session: string) {
  const slots = forexCandleSlots(
    new Date("2026-01-01T00:00:00Z"),
    new Date("2026-12-01T00:00:00Z"),
    "D1",
  );
  const slot = slots.find((candidate) => candidate.session === session);
  if (!slot) throw new Error(`no D1 slot for ${session}`);
  return slot;
}

export const FIXTURE_PAIR: ForexPair = "EURUSD";
export const FIXTURE_CAPITAL = 1_000_000 as MinorUnits;
export const FIXTURE_ACCOUNT: ForexAccount = { currency: "USD" };
export const FIXTURE_INSTRUMENT: ForexInstrument = { pair: FIXTURE_PAIR, spreadPips: decimal("1") };

const EMPTY_VIEW: Omit<MarketView, "candles"> = {
  calendar: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

function candle(
  timeframe: ForexTimeframe,
  session: string,
  asOf: string,
  [open, high, low, close]: [string, string, string, string],
): Candle {
  return {
    ticker: FIXTURE_PAIR,
    timeframe,
    session,
    asOf,
    open: decimal(open),
    high: decimal(high),
    low: decimal(low),
    close: decimal(close),
    tradedQuantity: 0,
  };
}

export const FIXTURE_DEFINITION: ForexStrategyDefinition = {
  instrument: "fx_pair",
  name: "forex-ideas-repository fixture",
  timeframe: "D1",
  long: {
    entry: {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimal("0.5") },
    },
    exit: [{ kind: "stop", level: { kind: "pips", pips: decimal("50") } }],
  },
  sizing: { kind: "fixed_risk", fraction: decimal("0.02") },
};

// A real, engine-produced idea (docs/adr/0090 section 12): a tiny D1 view, one
// `runForexBacktest` for `signalAtEnd`, then one `priceForexOperation`, so every nested schema
// (`ForexEntrySignal`, `ForexOperationPricing`) is genuinely valid rather than hand-typed and
// possibly wrong.
export async function buildFixtureIdea(
  overrides: { strategyId?: string; source?: ForexSource; signalAt?: Instant } = {},
): Promise<NewForexIdea> {
  const candles = [
    candle("D1", "2026-01-05", "2026-01-05T22:00:00.000Z", ["1.0", "1.0", "1.0", "1.0"]),
    candle("D1", "2026-01-06", "2026-01-06T22:00:00.000Z", ["1.0", "1.0", "1.0", "1.1"]),
  ];
  const view: MarketView = { ...EMPTY_VIEW, candles };
  const [, last] = candles;
  if (last === undefined) throw new Error("fixture setup: no last candle");

  const run = await engine.runForexBacktest({
    view,
    config: {
      strategy: { id: "fixture", definition: FIXTURE_DEFINITION },
      instrument: FIXTURE_INSTRUMENT,
      account: FIXTURE_ACCOUNT,
      period: { from: last.session, to: last.session },
      initialCapital: FIXTURE_CAPITAL,
      slippagePips: decimal("0"),
      walkForward: null,
    },
  });
  if (!run.ok || run.value.signalAtEnd === null) {
    throw new Error("fixture setup: the engine produced no signal");
  }
  const signal = run.value.signalAtEnd;

  const priced = await engine.priceForexOperation({
    view,
    at: signal.at,
    account: FIXTURE_ACCOUNT,
    instrument: FIXTURE_INSTRUMENT,
    side: signal.side,
    size: { kind: "fixed_risk", fraction: decimal("0.02"), capital: FIXTURE_CAPITAL },
    entry: last.close,
    stop: decimal("0.9950"),
  });
  if (!priced.ok) throw new Error("fixture setup: pricing failed");

  const signalAt = overrides.signalAt ?? signal.at;
  const side: ForexIdeaSide = signal.side;
  const timeLimit: ForexIdeaTimeLimit = {
    bars: 20,
    endSession: "2026-02-05",
    endAt: "2026-02-05T22:00:00.000Z",
  };

  return {
    strategyId: overrides.strategyId ?? "fx-trend-sma-50-200",
    definition: FIXTURE_DEFINITION,
    definitionDigest: computeForexIdeaDefinitionDigest(FIXTURE_DEFINITION),
    pair: FIXTURE_PAIR,
    timeframe: "D1",
    side,
    signalAt,
    signalSession: signal.session,
    signalBar: { open: last.open, high: last.high, low: last.low, close: last.close },
    source: overrides.source ?? "twelve_data",
    settings: {
      account: FIXTURE_ACCOUNT,
      instrument: FIXTURE_INSTRUMENT,
      capitalMinor: FIXTURE_CAPITAL,
      fraction: decimal("0.02"),
      slippagePips: decimal("0"),
    },
    signal,
    pricing: priced.value,
    pricingBrl: { status: "not_needed" },
    timeLimit,
    engineVersion: engine.capabilities().engineVersion,
  };
}
