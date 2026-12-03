import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import type {
  Condition,
  ForexExitRule,
  ForexSideRules,
  ForexStrategyDefinition,
  IndicatorSpec,
  SessionDate,
} from "@fetha/contracts";
import type { AccountMoney, Candle, MarketView } from "../../api";
import { decimalString } from "../../test/support";
import {
  FOREX_PROVENANCE_BASE,
  forexQuote,
  forexView,
  minorUnits,
  units,
} from "../../test/forex-support";
import { forexCandleSlotsInRange, forexSessionsInRange } from "./calendar";
import {
  MAX_FOREX_BACKTEST_BARS,
  type ForexBacktestConfig,
  type ForexSimulatedOperation,
} from "./forex-backtest-types";
import { priceForexOperation } from "./price-forex-operation";
import { runForexBacktest } from "./run-forex-backtest";

const PAIR = "EURUSD";
const INITIAL_CAPITAL = 1_000_000;

// Every date below is in July 2024, inside US daylight saving time (UTC-4), so 17:00 New York is
// 21:00Z: the session dated D opens at 21:00Z on the calendar day before D and closes at 21:00Z
// on D (ADR-0088 section 1), Monday's session opening on Sunday.
const closeOf = (date: string): string => `${date}T21:00:00.000Z`;
const openOf = (date: string): string =>
  closeOf(new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10));

function candle(
  date: SessionDate,
  ohlc: string,
  rest: Partial<Pick<Candle, "timeframe" | "asOf">> = {},
): Candle {
  const [open, high, low, close] = ohlc.split(" ").map(decimalString);
  if (!open || !high || !low || !close) throw new Error(`candle: four prices expected: ${ohlc}`);
  return {
    ticker: PAIR,
    timeframe: rest.timeframe ?? "D1",
    session: date,
    asOf: rest.asOf ?? closeOf(date),
    open,
    high,
    low,
    close,
    tradedQuantity: 0,
  };
}

const usd = (minor: number): AccountMoney => ({ currency: "USD", minorUnits: minorUnits(minor) });

function mark(session: SessionDate, cash: number, equity: number, held: boolean) {
  return { session, at: closeOf(session), cash: usd(cash), equity: usd(equity), held };
}

function closeCompare(comparator: ">" | "<", value: string): Condition {
  return {
    kind: "compare",
    left: { kind: "price", field: "close" },
    comparator,
    right: { kind: "constant", value: decimalString(value) },
  };
}
const closeAbove = (value: string): Condition => closeCompare(">", value);
const closeBelow = (value: string): Condition => closeCompare("<", value);

const pipsStop = (pips: string): ForexExitRule => ({
  kind: "stop",
  level: { kind: "pips", pips: decimalString(pips) },
});
const conditionExit = (condition: Condition): ForexExitRule => ({ kind: "condition", condition });
const timeExit = (bars: number): ForexExitRule => ({ kind: "time", bars });
const oppositeSignal: ForexExitRule = { kind: "opposite_signal" };

function definition(sides: {
  long?: ForexSideRules;
  short?: ForexSideRules;
  timeframe?: ForexStrategyDefinition["timeframe"];
}): ForexStrategyDefinition {
  return {
    instrument: "fx_pair",
    name: "test",
    timeframe: sides.timeframe ?? "D1",
    ...(sides.long ? { long: sides.long } : {}),
    ...(sides.short ? { short: sides.short } : {}),
    sizing: { kind: "fixed_risk", fraction: decimalString("0.02") },
  };
}

// Zero spread, zero slippage and no swap rates: the frictionless run ADR-0089 section 6 prices
// with every cost at zero. Until sizing by risk arrives every operation holds the minimum trade
// size, 1,000 units by default.
function config(
  strategy: ForexStrategyDefinition,
  period: { from: SessionDate; to: SessionDate },
  overrides: Partial<ForexBacktestConfig> = {},
): ForexBacktestConfig {
  return {
    strategy: { id: "fx-test", definition: strategy },
    instrument: { pair: PAIR, spreadPips: decimalString("0") },
    account: { currency: "USD" },
    period,
    initialCapital: minorUnits(INITIAL_CAPITAL),
    slippagePips: decimalString("0"),
    walkForward: null,
    ...overrides,
  };
}

function run(view: MarketView, backtestConfig: ForexBacktestConfig) {
  const result = runForexBacktest({ view, config: backtestConfig });
  if (!result.ok) throw new Error(`expected a run, got ${JSON.stringify(result.error)}`);
  return result.value;
}

type OperationFields = Pick<
  ForexSimulatedOperation,
  "id" | "signalAt" | "openedAt" | "closedAt" | "closeReason"
> & {
  units: number;
  entryReference: string;
  stop: string;
  target?: string;
  exitReference: string;
};

// Sizing by risk on a 10,000.00 USD account at 2%: a budget of 200.00 USD. With no spread and no
// slippage a unit of EURUSD risks the stop distance in USD, so a 100-pip stop (0.0100) allows
// 20,000 units and a 300-pip stop (0.0300) 6,666, rounded down to a whole 1,000: 6,000. The
// margin bound (1:30 on 1.1, about 270,000 units) never binds here.
const TWENTY_THOUSAND = 20_000;
const SIX_THOUSAND = 6_000;

// An operation the frictionless run opens at `entryReference` and closes at `exitReference`, its
// money figures derived from the units it holds: one pip (0.0001) is 0.0001 USD a unit, so
// `units / 100` cents, and the fill and the exit are the reference mids themselves.
function operation(side: "buy" | "sell", fields: OperationFields): ForexSimulatedOperation {
  const pips = (from: string, to: string): number =>
    new Decimal(to).sub(from).div("0.0001").toNumber();
  const cents = (pipCount: number): number =>
    new Decimal(pipCount).times(fields.units).div(100).toNumber();
  const favourable =
    side === "buy"
      ? pips(fields.entryReference, fields.exitReference)
      : pips(fields.exitReference, fields.entryReference);
  return {
    id: fields.id,
    side,
    units: units(fields.units),
    lots: decimalString(new Decimal(fields.units).div(100_000).toFixed(2)),
    signalAt: fields.signalAt,
    openedAt: fields.openedAt,
    entryReference: decimalString(fields.entryReference),
    entry: decimalString(fields.entryReference),
    stop: decimalString(fields.stop),
    target: fields.target === undefined ? null : decimalString(fields.target),
    risk: usd(cents(Math.abs(pips(fields.entryReference, fields.stop)))),
    limitedBy: "risk",
    closedAt: fields.closedAt,
    exitReference: decimalString(fields.exitReference),
    exit: decimalString(fields.exitReference),
    closeReason: fields.closeReason,
    pricePnl: usd(cents(favourable)),
    swap: null,
    spread: usd(0),
    slippage: usd(0),
    pnl: usd(cents(favourable)),
  };
}

describe("runForexBacktest: fills at the next bar's open (ADR-0089 section 5, step 1)", () => {
  const longOnClose = definition({
    long: {
      entry: closeAbove("1.1050"),
      exit: [pipsStop("100"), conditionExit(closeBelow("1.1000"))],
    },
  });

  it("fills an entry signalled at a bar's close at the next bar's open mid, and a market exit likewise", () => {
    const bars = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      // Closes above 1.1050: the long is signalled at this bar's close, priced nowhere yet.
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      // Fills at this bar's open, 1.1065, not at the signal bar's close of 1.1060.
      candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
      // Closes below 1.1000: the condition exit is queued for the next open.
      candle("2024-07-04", "1.1070 1.1075 1.0990 1.0995"),
      candle("2024-07-05", "1.0990 1.1000 1.0980 1.0985"),
      candle("2024-07-08", "1.0985 1.1000 1.0980 1.0990"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(longOnClose, { from: "2024-07-01", to: "2024-07-08" }),
    );

    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: TWENTY_THOUSAND,
        signalAt: closeOf("2024-07-02"),
        openedAt: openOf("2024-07-03"),
        entryReference: "1.10650",
        // A 100-pip stop is a distance from the fill bar's open mid: 1.1065 - 0.0100.
        stop: "1.09650",
        closedAt: openOf("2024-07-05"),
        exitReference: "1.09900",
        closeReason: "condition",
      }),
    ]);
    // -75 pips on 20,000 units: -150.00 USD.
    expect(result.operations[0]?.pnl).toEqual(usd(-15_000));
    expect(result.missedEntries).toEqual([]);
    expect(result.signalAtEnd).toBeNull();
  });

  it("marks every bar of the period at its close: cash plus the open operation's P&L at the close mid", () => {
    const bars = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
      candle("2024-07-04", "1.1070 1.1075 1.0990 1.0995"),
      candle("2024-07-05", "1.0990 1.1000 1.0980 1.0985"),
      candle("2024-07-08", "1.0985 1.1000 1.0980 1.0990"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(longOnClose, { from: "2024-07-01", to: "2024-07-08" }),
    );
    // 20,000 units held from 1.1065, 2.00 USD a pip: +5 pips at 1.1070 (+1,000 cents), -70 pips
    // at 1.0995 (-14,000 cents); closed at 1.0990 for -75 pips, -15,000 cents, which is cash from
    // then on.
    const realized = INITIAL_CAPITAL - 15_000;
    expect(result.marks).toEqual([
      mark("2024-07-01", INITIAL_CAPITAL, INITIAL_CAPITAL, false),
      mark("2024-07-02", INITIAL_CAPITAL, INITIAL_CAPITAL, false),
      mark("2024-07-03", INITIAL_CAPITAL, INITIAL_CAPITAL + 1_000, true),
      mark("2024-07-04", INITIAL_CAPITAL, INITIAL_CAPITAL - 14_000, true),
      mark("2024-07-05", realized, realized, false),
      mark("2024-07-08", realized, realized, false),
    ]);
  });

  it("fills at the next bar present when a slot has no bar", () => {
    const bars = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      candle("2024-07-04", "1.1072 1.1080 1.1040 1.1070"),
      candle("2024-07-05", "1.1070 1.1090 1.1060 1.1080"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(longOnClose, { from: "2024-07-01", to: "2024-07-05" }),
    );
    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: TWENTY_THOUSAND,
        signalAt: closeOf("2024-07-02"),
        // 3 July has no bar: the order waits for 4 July's open, 21:00Z on the 3rd.
        openedAt: openOf("2024-07-04"),
        entryReference: "1.10720",
        stop: "1.09720",
        closedAt: closeOf("2024-07-05"),
        exitReference: "1.10800",
        closeReason: "period_end",
      }),
    ]);
  });

  it("opens a 240m bar at its slot's open, four hours before its close, not at the previous bar's close", () => {
    const fourHourly = definition({
      timeframe: "240m",
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] },
    });
    // The 2 July session opens at 21:00Z on 1 July; its six 240m slots close at 01:00Z, 05:00Z,
    // 09:00Z, 13:00Z, 17:00Z and 21:00Z.
    const bars = [
      candle("2024-07-02", "1.1000 1.1020 1.0990 1.1010", {
        timeframe: "240m",
        asOf: "2024-07-02T01:00:00.000Z",
      }),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060", {
        timeframe: "240m",
        asOf: "2024-07-02T05:00:00.000Z",
      }),
      candle("2024-07-02", "1.1063 1.1080 1.1040 1.1070", {
        timeframe: "240m",
        asOf: "2024-07-02T13:00:00.000Z",
      }),
      candle("2024-07-02", "1.1070 1.1090 1.1060 1.1075", {
        timeframe: "240m",
        asOf: "2024-07-02T17:00:00.000Z",
      }),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(fourHourly, { from: "2024-07-02", to: "2024-07-02" }),
    );
    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: TWENTY_THOUSAND,
        signalAt: "2024-07-02T05:00:00.000Z",
        // The 09:00Z slot has no bar; the 13:00Z bar opened at 09:00Z.
        openedAt: "2024-07-02T09:00:00.000Z",
        entryReference: "1.10630",
        stop: "1.09630",
        closedAt: "2024-07-02T17:00:00.000Z",
        exitReference: "1.10750",
        closeReason: "period_end",
      }),
    ]);
  });
});

describe("runForexBacktest: market exits in the order the side lists them (section 5, step 5)", () => {
  // Signalled on 2 July, filled at 3 July's open (1.1065). On 4 July the operation has been held
  // two bars (its fill bar counts as the first) and closes at 1.1055, below 1.1060: the time exit
  // and the condition exit both fire at that close.
  const bars = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
    candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
    candle("2024-07-04", "1.1070 1.1075 1.1045 1.1055"),
    candle("2024-07-05", "1.1050 1.1060 1.1040 1.1045"),
    candle("2024-07-08", "1.1045 1.1050 1.1040 1.1045"),
  ];
  const period = { from: "2024-07-01", to: "2024-07-08" };

  it.each([
    { exits: [pipsStop("100"), timeExit(2), conditionExit(closeBelow("1.1060"))], reason: "time" },
    {
      exits: [pipsStop("100"), conditionExit(closeBelow("1.1060")), timeExit(2)],
      reason: "condition",
    },
    {
      exits: [conditionExit(closeBelow("1.1060")), timeExit(2), pipsStop("100")],
      reason: "condition",
    },
  ] as const)("closes with the first listed exit that fires: $reason", ({ exits, reason }) => {
    const strategy = definition({ long: { entry: closeAbove("1.1050"), exit: [...exits] } });
    const result = run(forexView({ candles: bars }), config(strategy, period));
    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: TWENTY_THOUSAND,
        signalAt: closeOf("2024-07-02"),
        openedAt: openOf("2024-07-03"),
        entryReference: "1.10650",
        stop: "1.09650",
        closedAt: openOf("2024-07-05"),
        exitReference: "1.10500",
        closeReason: reason,
      }),
    ]);
  });

  it("counts the fill bar as the first bar held, and re-enters after a market exit", () => {
    const strategy = definition({
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("100"), timeExit(1)] },
    });
    const result = run(forexView({ candles: bars }), config(strategy, period));
    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: TWENTY_THOUSAND,
        signalAt: closeOf("2024-07-02"),
        openedAt: openOf("2024-07-03"),
        entryReference: "1.10650",
        stop: "1.09650",
        // Held one bar at 3 July's close: out at 4 July's open.
        closedAt: openOf("2024-07-04"),
        exitReference: "1.10700",
        closeReason: "time",
      }),
      operation("buy", {
        id: "fx-test:EURUSD:2",
        units: TWENTY_THOUSAND,
        // Flat again at 4 July's close of 1.1055, above 1.1050: a new entry, sized on the
        // 10,010.00 USD the first one left (+5 pips on 20,000 units): 200.20 USD over 0.0100 a
        // unit is 20,020 units, 20,000 in whole thousands.
        signalAt: closeOf("2024-07-04"),
        openedAt: openOf("2024-07-05"),
        entryReference: "1.10500",
        stop: "1.09500",
        closedAt: openOf("2024-07-08"),
        exitReference: "1.10450",
        closeReason: "time",
      }),
    ]);
  });
});

describe("runForexBacktest: reversal and period_end (section 5, steps 5 and 6)", () => {
  const bars = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
    candle("2024-07-03", "1.1065 1.1080 1.1035 1.1040"),
    // Closes below 1.0950: the short's entry is true while the long is held.
    candle("2024-07-04", "1.1040 1.1045 1.0940 1.0945"),
    candle("2024-07-05", "1.0940 1.0950 1.0930 1.0945"),
    candle("2024-07-08", "1.0945 1.0960 1.0935 1.0950"),
  ];
  const period = { from: "2024-07-01", to: "2024-07-08" };

  it("closes the long and opens the short at the same open when opposite_signal fires", () => {
    const strategy = definition({
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("300"), oppositeSignal] },
      short: {
        entry: closeBelow("1.0950"),
        exit: [
          pipsStop("300"),
          oppositeSignal,
          { kind: "target", level: { kind: "pips", pips: decimalString("500") } },
        ],
      },
    });
    const result = run(forexView({ candles: bars }), config(strategy, period));
    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: SIX_THOUSAND,
        signalAt: closeOf("2024-07-02"),
        openedAt: openOf("2024-07-03"),
        entryReference: "1.10650",
        stop: "1.07650",
        closedAt: openOf("2024-07-05"),
        exitReference: "1.09400",
        closeReason: "opposite_signal",
      }),
      operation("sell", {
        id: "fx-test:EURUSD:2",
        units: SIX_THOUSAND,
        signalAt: closeOf("2024-07-04"),
        openedAt: openOf("2024-07-05"),
        entryReference: "1.09400",
        // A short's stop sits above its entry, 1.0940 + 0.0300, and its target below it,
        // 1.0940 - 0.0500.
        stop: "1.12400",
        target: "1.04400",
        // Still held at the last bar: valued at its close mid, no order queued.
        closedAt: closeOf("2024-07-08"),
        exitReference: "1.09500",
        closeReason: "period_end",
      }),
    ]);
    // The long: -125 pips on 6,000 units, -75.00 USD. The short is sized on the equity at 4 July's
    // close, 10,000.00 - 120 pips x 0.60 USD = 9,928.00 USD: a budget of 198.56 USD over 0.0300 a
    // unit is 6,618 units, 6,000 in whole thousands; -10 pips on it is -6.00 USD.
    expect(result.operations.map((op) => op.pnl)).toEqual([usd(-7_500), usd(-600)]);
  });

  it("ignores the other side's entry while holding when the held side has no opposite_signal", () => {
    const strategy = definition({
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("300")] },
      short: { entry: closeBelow("1.0950"), exit: [pipsStop("300")] },
    });
    const result = run(forexView({ candles: bars }), config(strategy, period));
    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: SIX_THOUSAND,
        signalAt: closeOf("2024-07-02"),
        openedAt: openOf("2024-07-03"),
        entryReference: "1.10650",
        stop: "1.07650",
        closedAt: closeOf("2024-07-08"),
        exitReference: "1.09500",
        closeReason: "period_end",
      }),
    ]);
  });

  it("closes at the last bar with period_end even when a market exit fires at that close", () => {
    const strategy = definition({
      long: {
        entry: closeAbove("1.1050"),
        exit: [pipsStop("300"), conditionExit(closeBelow("1.0950"))],
      },
    });
    const result = run(
      forexView({ candles: bars.slice(0, 4) }),
      config(strategy, { from: "2024-07-01", to: "2024-07-04" }),
    );
    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: SIX_THOUSAND,
        signalAt: closeOf("2024-07-02"),
        openedAt: openOf("2024-07-03"),
        entryReference: "1.10650",
        stop: "1.07650",
        closedAt: closeOf("2024-07-04"),
        exitReference: "1.09450",
        closeReason: "period_end",
      }),
    ]);
  });

  it("queues no entry at the last bar: a signal there opens nothing", () => {
    const strategy = definition({ long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] } });
    const result = run(
      forexView({ candles: bars.slice(0, 2) }),
      config(strategy, { from: "2024-07-01", to: "2024-07-02" }),
    );
    expect(result.operations).toEqual([]);
    expect(result.signalAtEnd?.side).toBe("buy");
  });
});

describe("runForexBacktest: entries that are not taken (section 5, step 5)", () => {
  it("records a conflicting_sides missed entry when both sides' entries are true, and opens nothing", () => {
    const strategy = definition({
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] },
      short: { entry: closeAbove("1.1040"), exit: [pipsStop("100")] },
    });
    const bars = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-03" }),
    );
    expect(result.operations).toEqual([]);
    expect(result.missedEntries).toEqual([
      { signalAt: closeOf("2024-07-02"), side: null, reason: "conflicting_sides" },
    ]);
    expect(result.signalAtEnd).toBeNull();
  });

  it("leaves an entry untaken and unrecorded while a level's reading is null", () => {
    // atr(2) is first read at the 12th bar (6 x length); four bars never reach it.
    const strategy = definition({
      long: {
        entry: closeAbove("1.1050"),
        exit: [{ kind: "stop", level: { kind: "atr", length: 2, multiple: decimalString("2") } }],
      },
    });
    const bars = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
      candle("2024-07-04", "1.1070 1.1080 1.1040 1.1070"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-04" }),
    );
    expect(result.operations).toEqual([]);
    expect(result.missedEntries).toEqual([]);
    expect(result.signalAtEnd).toBeNull();
  });
});

describe("runForexBacktest: signalAtEnd (section 5, step 6)", () => {
  const flat = "1.1000 1.1010 1.0990 1.1000";
  // The last bar opens at 1.1000, reaches 1.1070 and 1.0990 and closes at 1.1060, above 1.1050.
  const breakout = "1.1000 1.1070 1.0990 1.1060";

  it("reports an atr and a pips level as distances in price units at the pipette scale", () => {
    const atr1: IndicatorSpec = { kind: "atr", length: 1 };
    const strategy = definition({
      long: {
        entry: closeAbove("1.1050"),
        exit: [
          { kind: "stop", level: { kind: "atr", length: 1, multiple: decimalString("2") } },
          { kind: "target", level: { kind: "pips", pips: decimalString("50") } },
        ],
      },
    });
    // atr(1) needs six bars; five warm-up bars before the period make the last bar the seventh.
    const bars = [
      candle("2024-06-24", flat),
      candle("2024-06-25", flat),
      candle("2024-06-26", flat),
      candle("2024-06-27", flat),
      candle("2024-06-28", flat),
      candle("2024-07-01", flat),
      candle("2024-07-02", breakout),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-02" }),
    );
    // Wilder's ATR over one bar is that bar's true range: max(1.1070 - 1.0990,
    // |1.1070 - 1.1000|, |1.0990 - 1.1000|) = 0.0080. The stop is 2 x 0.0080 from the entry
    // reference; the target 50 pips = 0.0050.
    expect(result.signalAtEnd).toEqual({
      side: "buy",
      at: closeOf("2024-07-02"),
      session: "2024-07-02",
      stop: { kind: "distance", distance: "0.01600" },
      target: { kind: "distance", distance: "0.00500" },
      indicators: [{ indicator: atr1, value: "0.00800" }],
    });
    expect(result.operations).toEqual([]);
  });

  it("reports an indicator level as the price read at the last bar", () => {
    const donchianLow: IndicatorSpec = { kind: "donchian_low", length: 2 };
    const bollingerUpper: IndicatorSpec = {
      kind: "bollinger_upper",
      length: 2,
      deviations: decimalString("2"),
    };
    const strategy = definition({
      long: {
        entry: closeAbove("1.1050"),
        exit: [
          { kind: "stop", level: { kind: "indicator", indicator: donchianLow } },
          { kind: "target", level: { kind: "indicator", indicator: bollingerUpper } },
        ],
      },
    });
    const bars = [
      candle("2024-06-28", flat),
      candle("2024-07-01", flat),
      candle("2024-07-02", breakout),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-02" }),
    );
    // donchian_low(2): the lowest low of the two bars before the last, 1.0990. Bollinger over
    // the closes 1.1000 and 1.1060: mean 1.1030, population deviation 0.0030, upper band
    // 1.1030 + 2 x 0.0030 = 1.1090.
    expect(result.signalAtEnd).toEqual({
      side: "buy",
      at: closeOf("2024-07-02"),
      session: "2024-07-02",
      stop: { kind: "level", price: "1.09900" },
      target: { kind: "level", price: "1.10900" },
      indicators: [
        { indicator: donchianLow, value: "1.09900" },
        { indicator: bollingerUpper, value: "1.10900" },
      ],
    });
  });

  it("reports the side a short signals, read as if flat, with no target when the side has none", () => {
    const strategy = definition({
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("300")] },
      short: { entry: closeBelow("1.0950"), exit: [pipsStop("40")] },
    });
    const bars = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      candle("2024-07-03", "1.1065 1.1080 1.1035 1.1040"),
      candle("2024-07-04", "1.1040 1.1045 1.0940 1.0945"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-04" }),
    );
    // The long is still held at the last bar; the short's entry is read as if flat.
    expect(result.signalAtEnd).toEqual({
      side: "sell",
      at: closeOf("2024-07-04"),
      session: "2024-07-04",
      stop: { kind: "distance", distance: "0.00400" },
      target: null,
      indicators: [],
    });
  });

  it("is null when no entry is true, when both are, and while a level's reading is null", () => {
    const longOnly = (stop: ForexExitRule) =>
      definition({ long: { entry: closeAbove("1.1050"), exit: [stop] } });
    const lastBars = (last: string) => [candle("2024-07-01", flat), candle("2024-07-02", last)];
    const period = { from: "2024-07-01", to: "2024-07-02" };

    expect(
      run(forexView({ candles: lastBars(flat) }), config(longOnly(pipsStop("50")), period))
        .signalAtEnd,
    ).toBeNull();
    const bothSides = definition({
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("50")] },
      short: { entry: closeAbove("1.1040"), exit: [pipsStop("50")] },
    });
    expect(
      run(forexView({ candles: lastBars(breakout) }), config(bothSides, period)).signalAtEnd,
    ).toBeNull();
    const unreadStop = longOnly({
      kind: "stop",
      level: { kind: "indicator", indicator: { kind: "sma", length: 5 } },
    });
    expect(
      run(forexView({ candles: lastBars(breakout) }), config(unreadStop, period)).signalAtEnd,
    ).toBeNull();
    const unreadTarget = definition({
      long: {
        entry: closeAbove("1.1050"),
        exit: [
          pipsStop("50"),
          { kind: "target", level: { kind: "indicator", indicator: { kind: "sma", length: 5 } } },
        ],
      },
    });
    expect(
      run(forexView({ candles: lastBars(breakout) }), config(unreadTarget, period)).signalAtEnd,
    ).toBeNull();
  });
});

describe("runForexBacktest: conditions and levels on indicator readings (section 5, Readings)", () => {
  it("enters on a reading at the signal bar and rests the target where the signal bar read it", () => {
    const donchianHigh: IndicatorSpec = { kind: "donchian_high", length: 2 };
    const bollingerUpper: IndicatorSpec = {
      kind: "bollinger_upper",
      length: 2,
      deviations: decimalString("2"),
    };
    const strategy = definition({
      long: {
        entry: {
          kind: "compare",
          left: { kind: "price", field: "close" },
          comparator: ">",
          right: { kind: "indicator", indicator: donchianHigh },
        },
        exit: [
          pipsStop("100"),
          { kind: "target", level: { kind: "indicator", indicator: bollingerUpper } },
        ],
      },
    });
    const bars = [
      candle("2024-07-01", "1.1000 1.1010 1.0990 1.1000"),
      candle("2024-07-02", "1.1000 1.1010 1.0990 1.1000"),
      // donchian_high(2) here is the higher high of 1 and 2 July, 1.1010, and the close of 1.1030
      // is above it. Bollinger over the closes 1.1000 and 1.1030: mean 1.1015, population
      // deviation 0.0015, upper band 1.1015 + 2 x 0.0015 = 1.1045.
      candle("2024-07-03", "1.1000 1.1040 1.0995 1.1030"),
      candle("2024-07-04", "1.1032 1.1040 1.1020 1.1035"),
      candle("2024-07-05", "1.1035 1.1042 1.1025 1.1040"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-05" }),
    );
    expect(result.operations).toEqual([
      operation("buy", {
        id: "fx-test:EURUSD:1",
        units: TWENTY_THOUSAND,
        signalAt: closeOf("2024-07-03"),
        openedAt: openOf("2024-07-04"),
        entryReference: "1.10320",
        stop: "1.09320",
        target: "1.10450",
        closedAt: closeOf("2024-07-05"),
        exitReference: "1.10400",
        closeReason: "period_end",
      }),
    ]);
  });
});

describe("runForexBacktest: the bars it walks (section 5, Inputs and Bars)", () => {
  const strategy = definition({ long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] } });

  it(`walks up to MAX_FOREX_BACKTEST_BARS (${String(MAX_FOREX_BACKTEST_BARS)}) bars and refuses one more`, () => {
    const hourly = definition({
      timeframe: "60m",
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] },
    });
    const sessions = forexSessionsInRange("2021-01-04", "2024-12-31");
    const bars = forexCandleSlotsInRange(sessions, "60m")
      .slice(0, MAX_FOREX_BACKTEST_BARS + 1)
      .map((slot) =>
        candle(slot.session, "1.1000 1.1010 1.0990 1.1000", { timeframe: "60m", asOf: slot.close }),
      );
    const lastDate = bars.at(-1)?.session ?? "";
    const period = { from: lastDate, to: lastDate };
    const lastSessionBars = bars.filter((bar) => bar.session === lastDate).length;
    const atCap = runForexBacktest({
      view: forexView({ candles: bars.slice(1) }),
      config: config(hourly, period),
    });
    expect(atCap.ok && atCap.value.marks.length).toBe(lastSessionBars);
    const overCap = runForexBacktest({
      view: forexView({ candles: bars }),
      config: config(hourly, period),
    });
    expect(overCap).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "view.candles" },
    });
  });

  it("reads only the pair's bars at the strategy timeframe visible at the close of period.to", () => {
    const base = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
    ];
    const noise = [
      candle("2024-07-02", "1.2000 1.2000 1.2000 1.2000", {
        timeframe: "60m",
        asOf: "2024-07-02T10:00:00.000Z",
      }),
      { ...candle("2024-07-03", "1.1000 1.1000 1.1000 1.1000"), ticker: "GBPUSD" },
      candle("2024-07-04", "1.3000 1.3000 1.3000 1.3000"),
    ];
    const period = { from: "2024-07-01", to: "2024-07-03" };
    expect(run(forexView({ candles: [...noise, ...base] }), config(strategy, period))).toEqual(
      run(forexView({ candles: base }), config(strategy, period)),
    );
  });

  it("ends at the close of the last session at or before period.to", () => {
    const bars = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
      candle("2024-07-05", "1.1070 1.1090 1.1060 1.1080"),
      candle("2024-07-08", "1.1080 1.1095 1.1070 1.1090"),
    ];
    // 7 July is a Sunday: the run ends at Friday 5 July's close, and 8 July's bar is not seen.
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-07" }),
    );
    expect(result.marks.at(-1)?.at).toBe(closeOf("2024-07-05"));
    expect(result.operations.map((op) => [op.closedAt, op.exitReference, op.closeReason])).toEqual([
      [closeOf("2024-07-05"), "1.10800", "period_end"],
    ]);
  });

  it("is insufficient_data when no bar of the pair falls in the period", () => {
    const result = runForexBacktest({
      view: forexView({ candles: [candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010")] }),
      config: config(strategy, { from: "2024-07-08", to: "2024-07-09" }),
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "insufficient_data",
        needed: {
          from: openOf("2024-07-08"),
          to: closeOf("2024-07-09"),
          instruments: [PAIR],
          timeframes: ["D1"],
          collections: ["candles"],
        },
      },
    });
  });

  it.each([
    {
      name: "a period whose from is after its to",
      overrides: { period: { from: "2024-07-05", to: "2024-07-01" } },
      path: "config.period",
    },
    {
      name: "a period before 1987",
      overrides: { period: { from: "1986-12-31", to: "2024-07-01" } },
      path: "config.period.from",
    },
    {
      name: "a period after 2099",
      overrides: { period: { from: "2024-07-01", to: "2100-01-01" } },
      path: "config.period.to",
    },
    {
      name: "a period date that is not a date",
      overrides: { period: { from: "2024-02-30", to: "2024-07-01" } },
      path: "config.period.from",
    },
    {
      name: "a zero initial capital",
      overrides: { initialCapital: minorUnits(0) },
      path: "config.initialCapital",
    },
    {
      name: "a fractional initial capital",
      overrides: { initialCapital: minorUnits(10.5) },
      path: "config.initialCapital",
    },
    {
      name: "an instrument that is not a pair",
      overrides: { instrument: { pair: "EUR/USD" } },
      path: "config.instrument.pair",
    },
    {
      name: "an account currency the engine does not know",
      overrides: { account: { currency: "XAU" as never } },
      path: "config.account.currency",
    },
    {
      name: "an instrument without a spread",
      overrides: { instrument: { pair: PAIR } },
      path: "config.instrument.spreadPips",
    },
    {
      name: "a negative slippage",
      overrides: { slippagePips: decimalString("-0.5") },
      path: "config.slippagePips",
    },
    {
      name: "a risk fraction of zero",
      overrides: {
        strategy: {
          id: "fx-test",
          definition: { ...strategy, sizing: { kind: "fixed_risk", fraction: decimalString("0") } },
        },
      },
      path: "config.strategy.definition.sizing.fraction",
    },
  ] satisfies { name: string; overrides: Partial<ForexBacktestConfig>; path: string }[])(
    "refuses $name with invalid_input at $path",
    ({ overrides, path }) => {
      const result = runForexBacktest({
        view: forexView({ candles: [candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010")] }),
        config: config(strategy, { from: "2024-07-01", to: "2024-07-01" }, overrides),
      });
      expect(result).toMatchObject({ ok: false, error: { code: "invalid_input", path } });
    },
  );

  it("refuses a forex candle that breaks ADR-0088's rule, through forexViewError", () => {
    const early = candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010", {
      asOf: "2024-07-01T20:00:00.000Z",
    });
    const result = runForexBacktest({
      view: forexView({ candles: [early] }),
      config: config(strategy, { from: "2024-07-01", to: "2024-07-01" }),
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "view.candles[0].asOf" },
    });
  });

  it.each([
    {
      name: "a D1 bar stamped after its session's close",
      timeframe: "D1",
      asOf: "2024-07-02T22:00:00.000Z",
    },
    {
      name: "a 240m bar stamped between two slot closes",
      timeframe: "240m",
      asOf: "2024-07-02T03:00:00.000Z",
    },
  ] as const)("refuses $name: every bar is exactly one slot", ({ timeframe, asOf }) => {
    const strategyOnTimeframe = definition({
      timeframe,
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] },
    });
    const result = runForexBacktest({
      view: forexView({
        candles: [
          candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010", {
            timeframe,
            asOf: closeOf("2024-07-01"),
          }),
          candle("2024-07-02", "1.1000 1.1020 1.0990 1.1010", { timeframe, asOf }),
        ],
      }),
      config: config(strategyOnTimeframe, { from: "2024-07-01", to: "2024-07-03" }),
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "view.candles[1].asOf" },
    });
  });

  // One step of 100,000,000 units with a 20-pip stop risks 0.0020 x 100,000,000 = 200,000.00 USD,
  // exactly 2% of a 10,000,000.00 USD account, and its margin at 1 (1:30) is 3,333,333.33 USD:
  // every operation holds 100,000,000 units.
  const hugeInstrument = {
    pair: PAIR,
    spreadPips: decimalString("0"),
    minimumTradeSize: units(100_000_000),
  };
  const hugeCapital = { initialCapital: minorUnits(1_000_000_000) };

  it("refuses, never throws, an operation's P&L beyond a safe integer of minor units", () => {
    const huge = definition({ long: { entry: closeAbove("1"), exit: [pipsStop("20")] } });
    const bars = [
      candle("2024-07-01", "1 2 1 2"),
      // 100,000,000 units held from 1 to 900,000,000,000: about 9e21 cents.
      candle("2024-07-02", "1 900000000000 1 900000000000"),
    ];
    const result = runForexBacktest({
      view: forexView({ candles: bars }),
      config: config(
        huge,
        { from: "2024-07-01", to: "2024-07-02" },
        { instrument: hugeInstrument, ...hugeCapital },
      ),
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "invalid_input",
        path: "view.candles",
        message: "pricePnl exceeds a safe integer of minor units",
      },
    });
  });

  it("refuses, never throws, a bar's equity beyond a safe integer even when no operation's is", () => {
    const huge = definition({
      long: { entry: closeAbove("1"), exit: [pipsStop("20"), timeExit(1)] },
    });
    const bars = [
      candle("2024-07-01", "1 2 1 2"),
      candle("2024-07-02", "1 900000000000 1 900000000000"),
      // Out at this open, 1, the price it was bought at: a P&L of zero.
      candle("2024-07-03", "1 2 1 2"),
    ];
    const result = runForexBacktest({
      view: forexView({ candles: bars }),
      config: config(
        huge,
        { from: "2024-07-01", to: "2024-07-03" },
        { instrument: hugeInstrument, ...hugeCapital },
      ),
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "invalid_input",
        path: "view.candles",
        message: "equity exceeds a safe integer of minor units",
      },
    });
  });
});

describe("runForexBacktest: 240m slots across a session boundary", () => {
  it("fills at the next session's first slot when the signal is the session's last bar", () => {
    const strategy = definition({
      timeframe: "240m",
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] },
    });
    const slots = forexCandleSlotsInRange(forexSessionsInRange("2024-07-02", "2024-07-03"), "240m");
    const bars = slots.map((slot, index) =>
      candle(
        slot.session,
        index === 5 ? "1.1000 1.1070 1.0990 1.1060" : "1.1000 1.1010 1.0990 1.1000",
        {
          timeframe: "240m",
          asOf: slot.close,
        },
      ),
    );
    const result = run(
      forexView({ candles: bars.slice(0, 7) }),
      config(strategy, { from: "2024-07-02", to: "2024-07-03" }),
    );
    expect(result.operations.map((op) => [op.signalAt, op.openedAt, op.closedAt])).toEqual([
      [closeOf("2024-07-02"), openOf("2024-07-03"), "2024-07-03T01:00:00.000Z"],
    ]);
  });
});

describe("runForexBacktest: fills and costs (ADR-0089 section 6)", () => {
  const longOnClose = definition({
    long: {
      entry: closeAbove("1.1050"),
      exit: [pipsStop("100"), conditionExit(closeBelow("1.1000"))],
    },
  });
  const bars = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
    candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
    candle("2024-07-04", "1.1070 1.1075 1.0990 1.0995"),
    candle("2024-07-05", "1.0990 1.1000 1.0980 1.0985"),
    candle("2024-07-08", "1.0985 1.1000 1.0980 1.0990"),
  ];
  // A 2-pip spread (s = 0.0002) and half a pip of slippage (g = 0.00005).
  const costly = (to: SessionDate) =>
    config(
      longOnClose,
      { from: "2024-07-01", to },
      {
        instrument: { pair: PAIR, spreadPips: decimalString("2") },
        slippagePips: decimalString("0.5"),
      },
    );
  // Sizing covers the round trip s + 2g = 0.0003: a unit risks 0.0100 + 0.0003 = 0.0103 USD, so
  // 200.00 USD buys 19,417 units, 19,000 in whole thousands, and risks 195.70 USD.
  const sized = { units: units(19_000), lots: decimalString("0.19"), risk: usd(19_570) };

  it("buys at the open mid plus half the spread and the slippage, and sells a market exit at the mid less both", () => {
    const result = run(forexView({ candles: bars }), costly("2024-07-08"));
    expect(result.operations).toEqual([
      {
        id: "fx-test:EURUSD:1",
        side: "buy",
        ...sized,
        signalAt: closeOf("2024-07-02"),
        openedAt: openOf("2024-07-03"),
        entryReference: "1.10650",
        // 1.1065 + 0.0001 + 0.00005
        entry: "1.10665",
        stop: "1.09650",
        target: null,
        limitedBy: "risk",
        closedAt: openOf("2024-07-05"),
        exitReference: "1.09900",
        // 1.0990 - 0.0001 - 0.00005
        exit: "1.09885",
        closeReason: "condition",
        // (1.09885 - 1.10665) x 19,000 = -148.20 USD
        pricePnl: usd(-14_820),
        swap: null,
        // the whole spread, 0.0002 x 19,000 = 3.80 USD, and two slippages, 0.0001 x 19,000
        spread: usd(380),
        slippage: usd(190),
        pnl: usd(-14_820),
      },
    ]);
    // Marked at 3 July's close mid from the fill: (1.1070 - 1.10665) x 19,000 = 6.65 USD.
    expect(result.marks[2]?.equity).toEqual(usd(INITIAL_CAPITAL + 665));
  });

  it("values a period_end close at the close mid, paying neither spread nor slippage on that side", () => {
    const result = run(forexView({ candles: bars.slice(0, 4) }), costly("2024-07-04"));
    expect(result.operations).toMatchObject([
      {
        ...sized,
        entry: "1.10665",
        closedAt: closeOf("2024-07-04"),
        exitReference: "1.09950",
        exit: "1.09950",
        closeReason: "period_end",
        // (1.0995 - 1.10665) x 19,000 = -135.85 USD
        pricePnl: usd(-13_585),
        // half a spread and one slippage, both at the entry
        spread: usd(190),
        slippage: usd(95),
        pnl: usd(-13_585),
      },
    ]);
  });

  it("sizes a reversal's entry on the equity at the signal bar's close, not on the cash after the exit", () => {
    const strategy = definition({
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("300"), oppositeSignal] },
      short: { entry: closeBelow("1.0950"), exit: [pipsStop("100"), oppositeSignal] },
    });
    const reversal = [
      candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
      candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
      candle("2024-07-03", "1.1065 1.1080 1.1035 1.1040"),
      candle("2024-07-04", "1.1040 1.1045 1.0940 1.0945"),
      // Both orders fill at this open, far below 4 July's close.
      candle("2024-07-05", "1.0200 1.0250 1.0150 1.0220"),
      candle("2024-07-08", "1.0220 1.0260 1.0180 1.0230"),
    ];
    const result = run(
      forexView({ candles: reversal }),
      config(strategy, { from: "2024-07-01", to: "2024-07-08" }),
    );
    // The long holds 6,000 units. At 4 July's close it is down 120 pips, 72.00 USD: the equity is
    // 9,928.00 USD, a budget of 198.56 USD, 19,856 units at 0.0100 a unit: 19,000. The cash after
    // its exit at 1.0200 (-519.00 USD) would have allowed only 18,000.
    expect(result.operations.map((op) => [op.side, op.units, op.entryReference])).toEqual([
      ["buy", 6_000, "1.10650"],
      ["sell", 19_000, "1.02000"],
    ]);
  });

  it("sizes by margin when the margin bound is the smaller one", () => {
    const tightStop = definition({ long: { entry: closeAbove("1.1050"), exit: [pipsStop("1")] } });
    const result = run(
      forexView({ candles: bars.slice(0, 3) }),
      config(tightStop, { from: "2024-07-01", to: "2024-07-03" }),
    );
    // A 1-pip stop would allow 2,000,000 units; a unit's margin at 1.1065 and 1:30 (both
    // currencies major) is 0.036883 USD, so 10,000.00 USD carries 271,125 units: 271,000.
    expect(result.operations).toMatchObject([
      { units: 271_000, limitedBy: "margin", risk: usd(2_710) },
    ]);
  });
});

describe("runForexBacktest: a stop's distance realizes exactly -risk (ADR-0089 section 6)", () => {
  it("sizes as priceForexOperation does and loses exactly its risk when it leaves at the stop's price", () => {
    const pair = "USDJPY";
    const jpy = (date: SessionDate, ohlc: string) => ({ ...candle(date, ohlc), ticker: pair });
    const bars = [
      jpy("2024-07-01", "150.000 150.200 149.800 150.100"),
      jpy("2024-07-02", "150.100 150.700 150.050 150.600"),
      jpy("2024-07-03", "150.000 150.300 149.500 149.600"),
      // The condition exit queued at 3 July's close fills at this open, the stop's own price.
      jpy("2024-07-04", "149.000 149.200 148.900 149.100"),
      jpy("2024-07-05", "149.100 149.200 149.000 149.100"),
    ];
    const strategy = definition({
      long: {
        entry: closeAbove("150.500"),
        exit: [pipsStop("100"), conditionExit(closeBelow("149.800"))],
      },
    });
    const instrument = { pair, spreadPips: decimalString("1") };
    const view = forexView({ candles: bars });
    const result = run(
      view,
      config(strategy, { from: "2024-07-01", to: "2024-07-05" }, { instrument }),
    );
    const [operation] = result.operations;
    const pricing = priceForexOperation(
      {
        view,
        at: openOf("2024-07-03"),
        account: { currency: "USD" },
        instrument,
        side: "buy",
        size: {
          kind: "fixed_risk",
          fraction: decimalString("0.02"),
          capital: minorUnits(INITIAL_CAPITAL),
        },
        entry: decimalString("150.000"),
        stop: decimalString("149.000"),
      },
      FOREX_PROVENANCE_BASE,
    );
    if (!pricing.ok) throw new Error(JSON.stringify(pricing.error));
    // Yen convert to dollars at 1 / USDJPY, at the stop for the risk: a unit risks
    // (1.00 + 0.01) / 149 USD, 200.00 USD buys 29,504 units, 29,000 in whole thousands, and the
    // risk is 1.01 x 29,000 / 149 = 196.577 USD.
    expect(operation).toMatchObject({
      units: 29_000,
      risk: usd(19_658),
      stop: "149.000",
      exitReference: "149.000",
      exit: "148.995",
      closeReason: "condition",
    });
    expect(operation?.units).toBe(pricing.value.units);
    expect(operation?.risk).toEqual(pricing.value.risk);
    expect(operation?.pnl.minorUnits).toBe(0 - Number(pricing.value.risk?.minorUnits));
  });
});

describe("runForexBacktest: conversion to the account currency (ADR-0088 section 5)", () => {
  const pair = "EURGBP";
  const eurgbp = (date: SessionDate, ohlc: string) => ({ ...candle(date, ohlc), ticker: pair });
  const gbpusd = (date: SessionDate, close: string) => ({
    ...candle(date, `${close} ${close} ${close} ${close}`),
    ticker: "GBPUSD",
  });
  const bars = [
    eurgbp("2024-07-01", "0.8500 0.8510 0.8490 0.8500"),
    eurgbp("2024-07-02", "0.8500 0.8560 0.8495 0.8555"),
    eurgbp("2024-07-03", "0.8560 0.8580 0.8540 0.8570"),
    eurgbp("2024-07-04", "0.8570 0.8600 0.8560 0.8595"),
    eurgbp("2024-07-05", "0.8600 0.8610 0.8590 0.8605"),
  ];
  const strategy = definition({
    long: { entry: closeAbove("0.8550"), exit: [pipsStop("100"), timeExit(2)] },
  });
  const crossConfig = (overrides: Partial<ForexBacktestConfig> = {}) =>
    config(
      strategy,
      { from: "2024-07-01", to: "2024-07-05" },
      { instrument: { pair, spreadPips: decimalString("0") }, ...overrides },
    );

  it("sizes at the GBPUSD reading visible at the fill and books the P&L at the one visible at the exit", () => {
    const view = forexView({
      candles: [...bars, gbpusd("2024-07-02", "1.2500"), gbpusd("2024-07-04", "1.3000")],
    });
    const result = run(view, crossConfig());
    // At the fill (21:00Z on 2 July) GBPUSD reads 1.2500: a unit risks 0.0100 x 1.25 = 0.0125
    // USD, so 200.00 USD buys 16,000 units. At the exit (21:00Z on 4 July) it reads 1.3000:
    // (0.8600 - 0.8560) x 16,000 x 1.3 = 83.20 USD.
    expect(result.operations).toMatchObject([
      {
        units: 16_000,
        risk: usd(20_000),
        entryReference: "0.85600",
        exitReference: "0.86000",
        closeReason: "time",
        pricePnl: usd(8_320),
      },
    ]);
    // Marked at 3 July's close, the 2 July reading has been followed by a closed session.
    expect(result.notes).toEqual([
      {
        code: "stale_price",
        message:
          "GBPUSD: priced from session 2024-07-02, and a later forex session has closed since",
      },
    ]);
  });

  it("is insufficient_data when no pair converts the quote currency at the fill", () => {
    const result = runForexBacktest({ view: forexView({ candles: bars }), config: crossConfig() });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "insufficient_data",
        needed: {
          from: openOf("2024-07-03"),
          to: openOf("2024-07-03"),
          instruments: ["GBPUSD", "USDGBP"],
          timeframes: [],
          collections: ["candles", "quotes"],
        },
      },
    });
  });

  it("is insufficient_data when a rollover's booking has no price to convert at", () => {
    const view = forexView({
      candles: bars,
      quotes: [
        forexQuote("GBPUSD", "2024-07-02T12:00:00.000Z", { bid: "1.2500", ask: "1.2500" }),
        // The latest quote at Wednesday's rollover carries no price.
        forexQuote("GBPUSD", "2024-07-03T20:00:00.000Z", {}),
      ],
    });
    const swapping = crossConfig({
      instrument: {
        pair,
        spreadPips: decimalString("0"),
        swap: { kind: "pips_per_night", long: decimalString("-0.5"), short: decimalString("0.1") },
      },
    });
    expect(runForexBacktest({ view, config: swapping })).toEqual({
      ok: false,
      error: {
        code: "insufficient_data",
        needed: {
          from: "2024-07-03T21:00:00.000Z",
          to: "2024-07-03T21:00:00.000Z",
          instruments: [pair, "GBPUSD", "USDGBP"],
          timeframes: [],
          collections: ["candles", "quotes"],
        },
      },
    });
  });
});

describe("runForexBacktest: a conversion that disappears after the fill (ADR-0089 section 6)", () => {
  // EURGBP in a USD account converts through GBPUSD. The long fills at 3 July's open, where a
  // priced quote is visible, and its time exit fills at 5 July's open (4 July has no bar). A later
  // GBPUSD quote with no price leaves no reading from its stamp on.
  const pair = "EURGBP";
  const eurgbp = (date: SessionDate, ohlc: string) => ({ ...candle(date, ohlc), ticker: pair });
  const bars = [
    eurgbp("2024-07-01", "0.8500 0.8510 0.8490 0.8500"),
    eurgbp("2024-07-02", "0.8500 0.8560 0.8495 0.8555"),
    eurgbp("2024-07-03", "0.8560 0.8580 0.8540 0.8570"),
    eurgbp("2024-07-05", "0.8600 0.8610 0.8590 0.8605"),
    eurgbp("2024-07-08", "0.8600 0.8610 0.8590 0.8605"),
  ];
  const strategy = definition({
    long: { entry: closeAbove("0.8550"), exit: [pipsStop("100"), timeExit(1)] },
  });
  const swap = {
    kind: "pips_per_night" as const,
    long: decimalString("-0.5"),
    short: decimalString("0.1"),
  };

  it.each([
    {
      name: "the mark at 3 July's close",
      unpricedAt: "2024-07-03T20:00:00.000Z",
      withSwap: false,
      neededAt: closeOf("2024-07-03"),
      instruments: ["GBPUSD", "USDGBP"],
    },
    {
      name: "the exit at 5 July's open",
      unpricedAt: "2024-07-03T22:00:00.000Z",
      withSwap: false,
      neededAt: openOf("2024-07-05"),
      instruments: ["GBPUSD", "USDGBP"],
    },
    {
      name: "the rollover booked with the exit at 5 July's open",
      unpricedAt: "2024-07-03T22:00:00.000Z",
      withSwap: true,
      neededAt: openOf("2024-07-05"),
      instruments: [pair, "GBPUSD", "USDGBP"],
    },
  ])("is insufficient_data at $name", ({ unpricedAt, withSwap, neededAt, instruments }) => {
    const view = forexView({
      candles: bars,
      quotes: [
        forexQuote("GBPUSD", "2024-07-02T12:00:00.000Z", { bid: "1.2500", ask: "1.2500" }),
        forexQuote("GBPUSD", unpricedAt, {}),
      ],
    });
    const result = runForexBacktest({
      view,
      config: config(
        strategy,
        { from: "2024-07-01", to: "2024-07-08" },
        {
          instrument: {
            pair,
            spreadPips: decimalString("0"),
            ...(withSwap ? { swap } : {}),
          },
        },
      ),
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "insufficient_data",
        needed: {
          from: neededAt,
          to: neededAt,
          instruments,
          timeframes: [],
          collections: ["candles", "quotes"],
        },
      },
    });
  });
});

describe("runForexBacktest: swap, one booking per rollover (ADR-0089 section 5, step 3)", () => {
  // Filled at 3 July's open (21:00Z on 2 July, itself a rollover, not booked: r > openedAt) and
  // out at 5 July's open (21:00Z on 4 July): the Wednesday rollover books three nights and the
  // Thursday one, a holiday in New York, one.
  const bars = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
    candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
    candle("2024-07-04", "1.1070 1.1075 1.1045 1.1055"),
    candle("2024-07-05", "1.1050 1.1060 1.1040 1.1045"),
  ];
  const strategy = definition({
    long: { entry: closeAbove("1.1050"), exit: [pipsStop("100"), timeExit(2)] },
  });
  const swapConfig = (pips: string) =>
    config(
      strategy,
      { from: "2024-07-01", to: "2024-07-05" },
      {
        instrument: {
          pair: PAIR,
          spreadPips: decimalString("0"),
          swap: { kind: "pips_per_night", long: decimalString(pips), short: decimalString("0") },
        },
      },
    );

  it("books every rollover the operation crosses into its P&L and into each bar's equity", () => {
    const result = run(forexView({ candles: bars }), swapConfig("-0.5"));
    // 20,000 units x 0.0001 x -0.5 pips = -1.00 USD a night: -3.00 on Wednesday, -1.00 on
    // Thursday. The price moved -15 pips, -30.00 USD.
    expect(result.operations).toMatchObject([
      {
        units: TWENTY_THOUSAND,
        closedAt: openOf("2024-07-05"),
        pricePnl: usd(-3_000),
        swap: { nights: 4, amount: usd(-400) },
        pnl: usd(-3_400),
      },
    ]);
    // 3 July's close is Wednesday's rollover: +5 pips (+10.00) less 3.00 of swap; 4 July's close
    // is Thursday's: -10 pips (-20.00) less 4.00.
    expect(result.marks.slice(2, 4).map((mark) => mark.equity)).toEqual([
      usd(INITIAL_CAPITAL + 700),
      usd(INITIAL_CAPITAL - 2_400),
    ]);
    expect(result.swapBookingsRoundedToZero).toBe(0);
  });

  it("rounds each booking on its own and counts the ones that round to zero", () => {
    const result = run(forexView({ candles: bars }), swapConfig("0.002"));
    // A night is 20,000 x 0.0001 x 0.002 = 0.004 USD: Wednesday's three nights 0.012 round to one
    // cent, Thursday's 0.004 to none, where the unrounded 0.016 would have been two.
    expect(result.operations[0]?.swap).toEqual({ nights: 4, amount: usd(1) });
    expect(result.swapBookingsRoundedToZero).toBe(1);
  });
});

describe("runForexBacktest: missed entries (ADR-0089 section 6, Sizing)", () => {
  it("misses an entry whose target is not strictly on the winning side of the fill's mid", () => {
    const strategy = definition({
      long: {
        entry: closeAbove("1.1050"),
        exit: [
          pipsStop("100"),
          { kind: "target", level: { kind: "indicator", indicator: { kind: "sma", length: 2 } } },
        ],
      },
    });
    const bars = [
      candle("2024-07-01", "1.1000 1.1010 1.0990 1.1000"),
      // sma(2) here is 1.1030, below the 1.1065 the entry fills at.
      candle("2024-07-02", "1.1000 1.1070 1.0995 1.1060"),
      candle("2024-07-03", "1.1065 1.1070 1.1040 1.1045"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-03" }),
    );
    expect(result.operations).toEqual([]);
    expect(result.missedEntries).toEqual([
      { signalAt: closeOf("2024-07-02"), side: "buy", reason: "levels_crossed" },
    ]);
  });

  it("misses an entry whose stop the fill bar opened through", () => {
    const strategy = definition({
      long: {
        entry: closeAbove("1.1050"),
        exit: [
          {
            kind: "stop",
            level: { kind: "indicator", indicator: { kind: "donchian_low", length: 2 } },
          },
        ],
      },
    });
    const bars = [
      candle("2024-07-01", "1.1000 1.1010 1.0990 1.1000"),
      candle("2024-07-02", "1.1000 1.1010 1.0990 1.1000"),
      // donchian_low(2) here is 1.0990; the next bar opens at 1.0985, below it.
      candle("2024-07-03", "1.1000 1.1070 1.0995 1.1060"),
      candle("2024-07-04", "1.0985 1.0990 1.0980 1.0985"),
    ];
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-04" }),
    );
    expect(result.missedEntries).toEqual([
      { signalAt: closeOf("2024-07-03"), side: "buy", reason: "levels_crossed" },
    ]);
  });

  it("misses an entry no whole minimum trade size fits the budget of", () => {
    const strategy = definition({ long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] } });
    const bars = [
      candle("2024-07-01", "1.1000 1.1010 1.0990 1.1000"),
      candle("2024-07-02", "1.1000 1.1070 1.0995 1.1060"),
      candle("2024-07-03", "1.1065 1.1070 1.1040 1.1045"),
    ];
    // 2% of 1.00 USD is 0.02 USD; 1,000 units with a 100-pip stop risk 10.00 USD.
    const result = run(
      forexView({ candles: bars }),
      config(
        strategy,
        { from: "2024-07-01", to: "2024-07-03" },
        { initialCapital: minorUnits(100) },
      ),
    );
    expect(result.operations).toEqual([]);
    expect(result.missedEntries).toEqual([
      { signalAt: closeOf("2024-07-02"), side: "buy", reason: "unsizeable" },
    ]);
  });

  it("misses every entry while the equity at the signal bar is at or below zero", () => {
    const always = definition({
      long: { entry: closeAbove("0"), exit: [pipsStop("100"), timeExit(1)] },
    });
    const bars = [
      candle("2024-07-01", "1.1000 1.1010 1.0990 1.1000"),
      candle("2024-07-02", "1.1000 1.1010 1.0995 1.1000"),
      // The time exit fills at this open, a gap to 0.5000.
      candle("2024-07-03", "0.5000 0.5010 0.4990 0.5000"),
      candle("2024-07-04", "0.5000 0.5010 0.4990 0.5000"),
      candle("2024-07-05", "0.5000 0.5010 0.4990 0.5000"),
    ];
    // 1,000.00 USD at 2% with a 100-pip stop: 2,000 units, which lose (0.5 - 1.1) x 2,000 =
    // -1,200.00 USD and leave -200.00 USD of cash.
    const result = run(
      forexView({ candles: bars }),
      config(
        always,
        { from: "2024-07-01", to: "2024-07-05" },
        { initialCapital: minorUnits(100_000) },
      ),
    );
    expect(result.operations).toMatchObject([{ units: 2_000, pnl: usd(-120_000) }]);
    expect(result.missedEntries).toEqual([
      { signalAt: closeOf("2024-07-03"), side: "buy", reason: "unsizeable" },
      { signalAt: closeOf("2024-07-04"), side: "buy", reason: "unsizeable" },
    ]);
  });

  it("refuses, never throws, an operation sized beyond 100,000,000 units", () => {
    const strategy = definition({ long: { entry: closeAbove("1.1050"), exit: [pipsStop("100")] } });
    const bars = [
      candle("2024-07-01", "1.1000 1.1010 1.0990 1.1000"),
      candle("2024-07-02", "1.1000 1.1070 1.0995 1.1060"),
      candle("2024-07-03", "1.1065 1.1070 1.1040 1.1045"),
    ];
    const result = runForexBacktest({
      view: forexView({ candles: bars }),
      config: config(
        strategy,
        { from: "2024-07-01", to: "2024-07-03" },
        { initialCapital: minorUnits(9_000_000_000_000_000) },
      ),
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "config.initialCapital" },
    });
  });
});
