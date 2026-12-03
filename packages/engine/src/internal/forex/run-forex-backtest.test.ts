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
import { forexDefaults, type AccountMoney, type Candle, type MarketView } from "../../api";
import { decimalString } from "../../test/support";
import { forexView, minorUnits, units } from "../../test/forex-support";
import { forexCandleSlotsInRange, forexSessionsInRange } from "./calendar";
import {
  MAX_FOREX_BACKTEST_BARS,
  type ForexBacktestConfig,
  type ForexSimulatedOperation,
} from "./forex-backtest-types";
import { runForexBacktest } from "./run-forex-backtest";

const PAIR = "EURUSD";
const UNITS = forexDefaults.minimumTradeSize;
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
> & { entryReference: string; stop: string; target?: string; exitReference: string };

// An operation the frictionless loop opens at `entryReference` and closes at `exitReference`,
// its money figures derived from the 1,000 units it holds: one pip (0.0001) is 0.10 USD, 10
// cents, and the fill and the exit are the reference mids themselves.
function operation(side: "buy" | "sell", fields: OperationFields): ForexSimulatedOperation {
  const pips = (from: string, to: string): number =>
    new Decimal(to).sub(from).div("0.0001").toNumber();
  const cents = (pipCount: number): number => pipCount * 10;
  const favourable =
    side === "buy"
      ? pips(fields.entryReference, fields.exitReference)
      : pips(fields.exitReference, fields.entryReference);
  return {
    id: fields.id,
    side,
    units: units(UNITS),
    lots: decimalString("0.01"),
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
    expect(result.operations[0]?.pnl).toEqual(usd(-750));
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
    // Held from 1.1065: +5 pips at 1.1070 (+50 cents), -70 pips at 1.0995 (-700 cents); closed
    // at 1.0990 for -75 pips, -750 cents, which is cash from then on.
    const realized = INITIAL_CAPITAL - 750;
    expect(result.marks).toEqual([
      mark("2024-07-01", INITIAL_CAPITAL, INITIAL_CAPITAL, false),
      mark("2024-07-02", INITIAL_CAPITAL, INITIAL_CAPITAL, false),
      mark("2024-07-03", INITIAL_CAPITAL, INITIAL_CAPITAL + 50, true),
      mark("2024-07-04", INITIAL_CAPITAL, INITIAL_CAPITAL - 700, true),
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
        // Flat again at 4 July's close of 1.1055, above 1.1050: a new entry.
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
    expect(result.operations.map((op) => op.pnl)).toEqual([usd(-1250), usd(-100)]);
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

  const hugeInstrument = {
    pair: PAIR,
    spreadPips: decimalString("0"),
    minimumTradeSize: units(100_000_000),
  };

  it("refuses, never throws, an operation's P&L beyond a safe integer of minor units", () => {
    const huge = definition({ long: { entry: closeAbove("1"), exit: [pipsStop("100")] } });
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
        { instrument: hugeInstrument },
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
      long: { entry: closeAbove("1"), exit: [pipsStop("100"), timeExit(1)] },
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
        { instrument: hugeInstrument },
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
