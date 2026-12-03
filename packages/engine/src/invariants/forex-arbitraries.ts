import fc from "fast-check";
import type {
  DecimalString,
  ForexAccountCurrency,
  ForexInstrument,
  ForexSwapRates,
  ForexUnits,
  Instant,
  MinorUnits,
} from "@fetha/contracts";
import type {
  Candle,
  ForexOperation,
  MarkForexAccountInput,
  MarketView,
  PriceForexOperationInput,
  Quote,
} from "../api";
import { forexSessionOfInstant } from "../internal/forex/calendar";
import { assertDefined } from "../internal/invariant";

const WINDOW_START_MS = Date.UTC(2024, 6, 1);
const HOUR_MS = 3_600_000;
export const WINDOW_HOURS = 288;
const FUTURE_HOURS = { min: 300, max: 400 };

const decimal = (value: string): DecimalString => value as DecimalString;
export const instantAtHour = (hour: number): Instant =>
  new Date(WINDOW_START_MS + hour * HOUR_MS).toISOString();

type PairSpec = { base: number; scale: number };

// Prices as integer ticks around a plausible level, at the pair's pipette scale.
export const PAIRS: Record<string, PairSpec> = {
  EURUSD: { base: 108000, scale: 5 },
  GBPUSD: { base: 127000, scale: 5 },
  USDJPY: { base: 155000, scale: 3 },
  EURJPY: { base: 167000, scale: 3 },
  USDCAD: { base: 137000, scale: 5 },
};
export const PAIR_NAMES = Object.keys(PAIRS);

function priceOf(pair: string, tick: number): DecimalString {
  const spec = assertDefined(PAIRS[pair], `forex arbitraries: unknown pair ${pair}`);
  return decimal(((spec.base + tick) / 10 ** spec.scale).toFixed(spec.scale));
}

const tickArbitrary = fc.integer({ min: -2000, max: 2000 });

// A conformant candle (ADR-0088 section 1) closes no earlier than its slot: an hourly candle at
// a whole hour of the session it ends in, a daily one at its session's close. Hours are whole
// UTC hours and every open is one too, so the session an hour ends in has opened an hour before.
function candleRow(
  pair: string,
  hour: number,
  tick: number,
  daily: boolean,
  conformant: boolean,
): Candle {
  const stamp = instantAtHour(hour);
  const session = forexSessionOfInstant(new Date(Date.parse(stamp) - 1).toISOString());
  const price = priceOf(pair, tick);
  return {
    ticker: pair,
    timeframe: daily ? "D1" : "60m",
    session: session.date,
    asOf: daily && conformant ? session.close : stamp,
    open: price,
    high: price,
    low: price,
    close: price,
    tradedQuantity: 0,
  };
}

function quoteRow(pair: string, hour: number, tick: number, kind: number, spread: number): Quote {
  const bid = priceOf(pair, tick);
  const ask = priceOf(pair, tick + spread);
  return {
    ticker: pair,
    asOf: instantAtHour(hour),
    bid: kind === 0 ? bid : null,
    ask: kind === 0 ? ask : null,
    last: kind === 1 ? bid : null,
  };
}

function rowsArbitrary(hours: { min: number; max: number }, maxRows: number, conformant: boolean) {
  const perPair = (pair: string) =>
    fc.record({
      candles: fc.uniqueArray(
        fc
          .record({ hour: fc.integer(hours), tick: tickArbitrary, daily: fc.boolean() })
          .map((row) => candleRow(pair, row.hour, row.tick, row.daily, conformant)),
        { selector: (candle) => `${candle.timeframe}|${candle.asOf}`, maxLength: maxRows },
      ),
      quotes: fc
        .uniqueArray(
          fc.record({
            hour: fc.integer(hours),
            tick: tickArbitrary,
            kind: fc.integer({ min: 0, max: 2 }),
            spread: fc.integer({ min: 0, max: 30 }),
          }),
          { selector: (row) => row.hour, maxLength: maxRows },
        )
        .map((rows) => rows.map((row) => quoteRow(pair, row.hour, row.tick, row.kind, row.spread))),
    });
  return fc.tuple(...PAIR_NAMES.map(perPair)).map((byPair) => ({
    candles: byPair.flatMap((rows) => rows.candles),
    quotes: byPair.flatMap((rows) => rows.quotes),
  }));
}

function viewOf(rows: { candles: Candle[]; quotes: Quote[] }): MarketView {
  return {
    calendar: [],
    candles: rows.candles,
    corporateActions: [],
    optionSeries: [],
    optionPrices: [],
    quotes: rows.quotes,
    macro: [],
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

export const forexViewArbitrary = rowsArbitrary({ min: 0, max: WINDOW_HOURS - 1 }, 12, true).map(
  viewOf,
);

// Rows strictly after every `at` the arbitraries below pick, their daily candles stamped inside
// the session a visible one could not be: invisible, they must change nothing.
export const futureRowsArbitrary = rowsArbitrary(FUTURE_HOURS, 4, false);

const accountCurrencyArbitrary = fc.constantFrom<ForexAccountCurrency>("USD", "GBP", "JPY", "CAD");

const swapArbitrary: fc.Arbitrary<ForexSwapRates | undefined> = fc.option(
  fc.oneof(
    fc
      .tuple(fc.integer({ min: -500, max: 500 }), fc.integer({ min: -500, max: 500 }))
      .map(([long, short]) => ({
        kind: "annual_rate" as const,
        long: decimal((long / 10000).toFixed(4)),
        short: decimal((short / 10000).toFixed(4)),
      })),
    fc
      .tuple(fc.integer({ min: -200, max: 200 }), fc.integer({ min: -200, max: 200 }))
      .map(([long, short]) => ({
        kind: "pips_per_night" as const,
        long: decimal((long / 100).toFixed(2)),
        short: decimal((short / 100).toFixed(2)),
      })),
  ),
  { nil: undefined },
);

export const forexInstrumentArbitrary: fc.Arbitrary<ForexInstrument> = fc
  .record({
    pair: fc.constantFrom(...PAIR_NAMES),
    margin: fc.option(
      fc.oneof(
        fc
          .integer({ min: 1, max: 500 })
          .map((ratio) => ({ kind: "leverage" as const, ratio: decimal(String(ratio)) })),
        fc
          .integer({ min: 1, max: 1000 })
          .map((rate) => ({ kind: "rate" as const, rate: decimal((rate / 1000).toFixed(3)) })),
      ),
      { nil: undefined },
    ),
    spreadPips: fc.option(
      fc.integer({ min: 0, max: 50 }).map((tenths) => decimal((tenths / 10).toFixed(1))),
      { nil: undefined },
    ),
    swap: swapArbitrary,
  })
  .map(({ pair, margin, spreadPips, swap }) => ({
    pair,
    ...(margin ? { margin } : {}),
    ...(spreadPips ? { spreadPips } : {}),
    ...(swap ? { swap } : {}),
  }));

const unitsArbitrary = fc.integer({ min: 1, max: 2_000_000 }).map((u) => u as ForexUnits);

export const atHourArbitrary = fc.integer({ min: 150, max: WINDOW_HOURS - 1 });

export const priceForexOperationInputArbitrary: fc.Arbitrary<PriceForexOperationInput> = fc
  .record({
    view: forexViewArbitrary,
    atHour: atHourArbitrary,
    currency: accountCurrencyArbitrary,
    instrument: forexInstrumentArbitrary,
    side: fc.constantFrom("buy" as const, "sell" as const),
    units: unitsArbitrary,
    entryTick: fc.option(tickArbitrary, { nil: undefined }),
    stopTicks: fc.option(fc.integer({ min: 1, max: 400 }), { nil: undefined }),
    targetTicks: fc.option(fc.integer({ min: 1, max: 800 }), { nil: undefined }),
  })
  .map((r) => {
    const sign = r.side === "buy" ? 1 : -1;
    const entryTick = r.entryTick ?? 0;
    return {
      view: r.view,
      at: instantAtHour(r.atHour),
      account: { currency: r.currency },
      instrument: r.instrument,
      side: r.side,
      size: { kind: "units" as const, units: r.units },
      ...(r.entryTick === undefined ? {} : { entry: priceOf(r.instrument.pair, entryTick) }),
      ...(r.stopTicks === undefined
        ? {}
        : { stop: priceOf(r.instrument.pair, entryTick - sign * r.stopTicks) }),
      ...(r.targetTicks === undefined
        ? {}
        : { target: priceOf(r.instrument.pair, entryTick + sign * r.targetTicks) }),
    };
  });

const operationArbitrary = (index: number, atHour: number): fc.Arbitrary<ForexOperation> =>
  fc
    .record({
      instrument: forexInstrumentArbitrary,
      side: fc.constantFrom("buy" as const, "sell" as const),
      units: unitsArbitrary,
      entryTick: tickArbitrary,
      openedHour: fc.integer({ min: 0, max: atHour }),
    })
    .map((r) => ({
      id: `op-${String(index)}`,
      instrument: r.instrument,
      side: r.side,
      units: r.units,
      entry: priceOf(r.instrument.pair, r.entryTick),
      openedAt: instantAtHour(r.openedHour),
    }));

export const markForexAccountInputArbitrary: fc.Arbitrary<MarkForexAccountInput> = fc
  .record({
    view: forexViewArbitrary,
    atHour: atHourArbitrary,
    currency: accountCurrencyArbitrary,
    cash: fc.integer({ min: 0, max: 100_000_000 }),
    count: fc.integer({ min: 0, max: 3 }),
  })
  .chain((r) =>
    fc
      .tuple(...Array.from({ length: r.count }, (_, i) => operationArbitrary(i, r.atHour)))
      .map((operations) => ({
        view: r.view,
        at: instantAtHour(r.atHour),
        account: { currency: r.currency },
        cash: r.cash as MinorUnits,
        operations,
      })),
  );
