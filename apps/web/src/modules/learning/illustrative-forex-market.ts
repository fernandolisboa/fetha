import {
  decimalStringSchema,
  forexUnitsSchema,
  instantSchema,
  minorUnitsSchema,
  type DecimalString,
  type ForexUnits,
  type Instant,
  type MinorUnits,
} from "@fetha/contracts";
import {
  engine,
  type AccountMoney,
  type ForexAccountValuation,
  type ForexOperation,
  type ForexOperationPricing,
  type MarketView,
} from "@fetha/engine";

// A second fixed, fictitious market (ADR-0081 addendum, PR 4 part 2): every forex lesson's own
// number is real engine output over these fixed inputs, never hand-typed (CLAUDE.md principle
// 1). Every scenario below holds a USD account: ADR-0088 defers BRL equivalents, so the forex
// lessons never show one. No scenario needs `view.calendar` or a candle (forex sessions come
// from the engine's own rule, ADR-0088 section 1); every reading below is a `quote`, which the
// engine never holds to that rule, or a plain given `entry`, needing no market row at all.
export const FOREX_ACCOUNT_CASH: AccountMoney = {
  currency: "USD",
  minorUnits: minorUnitsSchema.parse(1_000_000),
};
export const FOREX_SIZING_CAPITAL: MinorUnits = minorUnitsSchema.parse(1_000_000);
export const FOREX_SIZING_FRACTION: DecimalString = decimalStringSchema.parse("0.01");
export const FOREX_MARGIN_SCENARIO_CASH: AccountMoney = {
  currency: "USD",
  minorUnits: minorUnitsSchema.parse(100_000),
};
export const FOREX_MARGIN_SCENARIO_UNITS: ForexUnits = forexUnitsSchema.parse(27000);
export const FOREX_MARGIN_SCENARIO_ENTRY: DecimalString = decimalStringSchema.parse("1.1000");
export const FOREX_MARGIN_SCENARIO_ADVERSE_PRICE: DecimalString =
  decimalStringSchema.parse("1.0700");
export const FOREX_ROLLOVER_NIGHTS_WEDNESDAY = 3;
export const FOREX_SPREAD_BID: DecimalString = decimalStringSchema.parse("1.09995");
export const FOREX_SPREAD_ASK: DecimalString = decimalStringSchema.parse("1.10005");

const AT: Instant = instantSchema.parse("2026-01-07T12:00:00.000Z");
const EURUSD_ENTRY: DecimalString = decimalStringSchema.parse("1.1000");
const USDJPY_ENTRY: DecimalString = decimalStringSchema.parse("154.010");
const EURJPY_ENTRY: DecimalString = decimalStringSchema.parse("165.00");
const AUDUSD_ENTRY: DecimalString = decimalStringSchema.parse("0.6600");
const STANDARD_LOT: ForexUnits = forexUnitsSchema.parse(100000);
const MINI_LOT: ForexUnits = forexUnitsSchema.parse(10000);
const MICRO_LOT: ForexUnits = forexUnitsSchema.parse(1000);

const EMPTY_VIEW: MarketView = {
  calendar: [],
  candles: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

const USDJPY_CONVERSION_VIEW: MarketView = {
  ...EMPTY_VIEW,
  quotes: [
    {
      ticker: "USDJPY",
      asOf: instantSchema.parse("2026-01-07T10:00:00.000Z"),
      last: USDJPY_ENTRY,
      bid: null,
      ask: null,
    },
  ],
};

const EURUSD_TWO_SIDED_VIEW: MarketView = {
  ...EMPTY_VIEW,
  quotes: [
    {
      ticker: "EURUSD",
      asOf: instantSchema.parse("2026-01-07T10:00:00.000Z"),
      last: null,
      bid: FOREX_SPREAD_BID,
      ask: FOREX_SPREAD_ASK,
    },
  ],
};

const MARGIN_SCENARIO_VIEW: MarketView = {
  ...EMPTY_VIEW,
  quotes: [
    {
      ticker: "EURUSD",
      asOf: instantSchema.parse("2026-01-07T10:00:00.000Z"),
      last: FOREX_MARGIN_SCENARIO_ADVERSE_PRICE,
      bid: null,
      ask: null,
    },
  ],
};

const TUESDAY_SWAP_VIEW: MarketView = {
  ...EMPTY_VIEW,
  quotes: [
    {
      ticker: "EURUSD",
      asOf: instantSchema.parse("2026-01-06T09:00:00.000Z"),
      last: decimalStringSchema.parse("1.1"),
      bid: null,
      ask: null,
    },
  ],
};

const WEDNESDAY_SWAP_VIEW: MarketView = {
  ...EMPTY_VIEW,
  quotes: [
    {
      ticker: "EURUSD",
      asOf: instantSchema.parse("2026-01-07T10:00:00.000Z"),
      last: decimalStringSchema.parse("1.1"),
      bid: null,
      ask: null,
    },
  ],
};

async function price(
  input: Parameters<typeof engine.priceForexOperation>[0],
): Promise<ForexOperationPricing> {
  const result = await engine.priceForexOperation(input);
  if (!result.ok) {
    throw new Error(`illustrative-forex-market pricing failed: ${result.error.code}`);
  }
  return result.value;
}

async function mark(
  input: Parameters<typeof engine.markForexAccount>[0],
): Promise<ForexAccountValuation> {
  const result = await engine.markForexAccount(input);
  if (!result.ok) {
    throw new Error(`illustrative-forex-market valuation failed: ${result.error.code}`);
  }
  return result.value;
}

function marginScenarioOperation(): ForexOperation {
  return {
    id: "learning-margin-scenario",
    instrument: { pair: "EURUSD" },
    side: "buy",
    units: FOREX_MARGIN_SCENARIO_UNITS,
    entry: FOREX_MARGIN_SCENARIO_ENTRY,
    openedAt: instantSchema.parse("2026-01-02T12:00:00.000Z"),
  };
}

function swapOperation(openedAt: Instant): ForexOperation {
  return {
    id: "learning-swap-scenario",
    instrument: {
      pair: "EURUSD",
      swap: {
        kind: "pips_per_night",
        long: decimalStringSchema.parse("-0.71"),
        short: decimalStringSchema.parse("0.63"),
      },
    },
    side: "buy",
    units: STANDARD_LOT,
    entry: EURUSD_ENTRY,
    openedAt,
  };
}

export interface ForexIllustrativeExamples {
  eurusdStandard: ForexOperationPricing;
  eurusdMini: ForexOperationPricing;
  eurusdMicro: ForexOperationPricing;
  eurusdSpread: ForexOperationPricing;
  eurusdSwapOneNight: ForexOperationPricing;
  usdjpyStandard: ForexOperationPricing;
  eurjpyStandard: ForexOperationPricing;
  audusdStandard: ForexOperationPricing;
  sizingByRisk: ForexOperationPricing;
  marginScenario: ForexAccountValuation;
  swapOneNightTuesday: ForexAccountValuation;
  swapTripleWednesday: ForexAccountValuation;
}

// Server-side, deterministic, no DB: resolved once per render of a forex lesson's blocks, the
// same way `loadIllustrativeExamples` resolves the options fixture.
export async function loadForexIllustrativeExamples(): Promise<ForexIllustrativeExamples> {
  const [
    eurusdStandard,
    eurusdMini,
    eurusdMicro,
    eurusdSpread,
    eurusdSwapOneNight,
    usdjpyStandard,
    eurjpyStandard,
    audusdStandard,
    sizingByRisk,
    marginScenario,
    swapOneNightTuesday,
    swapTripleWednesday,
  ] = await Promise.all([
    price({
      view: EMPTY_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: { pair: "EURUSD" },
      side: "buy",
      size: { kind: "units", units: STANDARD_LOT },
      entry: EURUSD_ENTRY,
    }),
    price({
      view: EMPTY_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: { pair: "EURUSD" },
      side: "buy",
      size: { kind: "units", units: MINI_LOT },
      entry: EURUSD_ENTRY,
    }),
    price({
      view: EMPTY_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: { pair: "EURUSD" },
      side: "buy",
      size: { kind: "units", units: MICRO_LOT },
      entry: EURUSD_ENTRY,
    }),
    price({
      view: EURUSD_TWO_SIDED_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: { pair: "EURUSD", spreadPips: decimalStringSchema.parse("3") },
      side: "buy",
      size: { kind: "units", units: STANDARD_LOT },
    }),
    price({
      view: EMPTY_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: {
        pair: "EURUSD",
        swap: {
          kind: "pips_per_night",
          long: decimalStringSchema.parse("-0.71"),
          short: decimalStringSchema.parse("0.63"),
        },
      },
      side: "buy",
      size: { kind: "units", units: STANDARD_LOT },
      entry: EURUSD_ENTRY,
    }),
    price({
      view: EMPTY_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: { pair: "USDJPY" },
      side: "buy",
      size: { kind: "units", units: STANDARD_LOT },
      entry: USDJPY_ENTRY,
    }),
    price({
      view: USDJPY_CONVERSION_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: { pair: "EURJPY" },
      side: "buy",
      size: { kind: "units", units: STANDARD_LOT },
      entry: EURJPY_ENTRY,
    }),
    price({
      view: EMPTY_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: { pair: "AUDUSD" },
      side: "buy",
      size: { kind: "units", units: STANDARD_LOT },
      entry: AUDUSD_ENTRY,
    }),
    price({
      view: EMPTY_VIEW,
      at: AT,
      account: { currency: "USD" },
      instrument: { pair: "EURUSD", minimumTradeSize: forexUnitsSchema.parse(1000) },
      side: "buy",
      size: { kind: "fixed_risk", fraction: FOREX_SIZING_FRACTION, capital: FOREX_SIZING_CAPITAL },
      entry: EURUSD_ENTRY,
      stop: decimalStringSchema.parse("1.0970"),
    }),
    mark({
      view: MARGIN_SCENARIO_VIEW,
      at: AT,
      account: { currency: "USD" },
      cash: minorUnitsSchema.parse(FOREX_MARGIN_SCENARIO_CASH.minorUnits),
      operations: [marginScenarioOperation()],
    }),
    mark({
      view: TUESDAY_SWAP_VIEW,
      at: instantSchema.parse("2026-01-06T22:00:00.000Z"),
      account: { currency: "USD" },
      cash: minorUnitsSchema.parse(FOREX_ACCOUNT_CASH.minorUnits),
      operations: [swapOperation(instantSchema.parse("2026-01-06T09:00:00.000Z"))],
    }),
    mark({
      view: WEDNESDAY_SWAP_VIEW,
      at: instantSchema.parse("2026-01-07T22:00:00.000Z"),
      account: { currency: "USD" },
      cash: minorUnitsSchema.parse(FOREX_ACCOUNT_CASH.minorUnits),
      operations: [swapOperation(instantSchema.parse("2026-01-07T12:00:00.000Z"))],
    }),
  ]);

  return {
    eurusdStandard,
    eurusdMini,
    eurusdMicro,
    eurusdSpread,
    eurusdSwapOneNight,
    usdjpyStandard,
    eurjpyStandard,
    audusdStandard,
    sizingByRisk,
    marginScenario,
    swapOneNightTuesday,
    swapTripleWednesday,
  };
}
