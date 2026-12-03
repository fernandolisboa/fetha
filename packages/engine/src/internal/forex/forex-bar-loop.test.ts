import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import type {
  Condition,
  ForexExitRule,
  ForexStrategyDefinition,
  IndicatorSpec,
  SessionDate,
} from "@fetha/contracts";
import {
  MAX_FOREX_BACKTEST_BARS,
  type Candle,
  type ForexBacktestConfig,
  type ForexSimulatedOperation,
  type MarketView,
} from "../../api";
import { decimalString } from "../../test/support";
import {
  FOREX_PROVENANCE_BASE,
  backtestConfig as config,
  closeAbove,
  closeBelow,
  closeOf,
  forexDefinition as definition,
  forexQuote,
  forexView,
  minorUnits,
  ohlcCandle as candle,
  openOf,
  pipsStop,
  units,
  usd,
} from "../../test/forex-support";
import { forexCandleSlotsInRange, forexSessionsInRange } from "./calendar";
import { markForexAccount } from "./mark-forex-account";
import { priceForexOperation } from "./price-forex-operation";
import { walkForexBars } from "./forex-bar-loop";

const PAIR = "EURUSD";
const INITIAL_CAPITAL = 1_000_000;

function mark(session: SessionDate, cash: number, equity: number, held: boolean) {
  return { session, at: closeOf(session), cash: usd(cash), equity: usd(equity), held };
}

const conditionExit = (condition: Condition): ForexExitRule => ({ kind: "condition", condition });
const timeExit = (bars: number): ForexExitRule => ({ kind: "time", bars });
const oppositeSignal: ForexExitRule = { kind: "opposite_signal" };

function run(view: MarketView, backtestConfig: ForexBacktestConfig) {
  const result = walkForexBars({ view, config: backtestConfig });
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

describe("walkForexBars: fills at the next bar's open (ADR-0089 section 5, step 1)", () => {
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

describe("walkForexBars: market exits in the order the side lists them (section 5, step 5)", () => {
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

describe("walkForexBars: reversal and period_end (section 5, steps 5 and 6)", () => {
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

describe("walkForexBars: entries that are not taken (section 5, step 5)", () => {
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

describe("walkForexBars: signalAtEnd (section 5, step 6)", () => {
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

describe("walkForexBars: conditions and levels on indicator readings (section 5, Readings)", () => {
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

describe("walkForexBars: the bars it walks (section 5, Inputs and Bars)", () => {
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
    const atCap = walkForexBars({
      view: forexView({ candles: bars.slice(1) }),
      config: config(hourly, period),
    });
    expect(atCap.ok && atCap.value.marks.length).toBe(lastSessionBars);
    const overCap = walkForexBars({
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
    const result = walkForexBars({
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
    {
      name: "a definition whose long side has no stop",
      overrides: {
        strategy: {
          id: "fx-test",
          definition: { ...strategy, long: { entry: closeAbove("1.1050"), exit: [] } },
        },
      },
      path: "config.strategy.definition.long.exit",
    },
    {
      name: "a timeframe outside the forex set",
      overrides: {
        strategy: { id: "fx-test", definition: { ...strategy, timeframe: "15m" as never } },
      },
      path: "config.strategy.definition.timeframe",
    },
    {
      name: "a constant that is not a decimal, which used to throw from the condition evaluator",
      overrides: {
        strategy: {
          id: "fx-test",
          definition: {
            ...strategy,
            long: {
              entry: {
                kind: "compare",
                left: { kind: "price", field: "close" },
                comparator: ">",
                right: { kind: "constant", value: "abc" as never },
              },
              exit: [pipsStop("50")],
            },
          },
        },
      },
      path: "config.strategy.definition.long.entry",
    },
    {
      name: "a spread of 33 characters",
      overrides: { instrument: { pair: PAIR, spreadPips: decimalString(`1.${"0".repeat(31)}`) } },
      path: "config.instrument.spreadPips",
    },
    {
      name: "a slippage of 33 characters",
      overrides: { slippagePips: decimalString(`0.${"5".repeat(31)}`) },
      path: "config.slippagePips",
    },
    {
      name: "an empty strategy id",
      overrides: { strategy: { id: "", definition: strategy } },
      path: "config.strategy.id",
    },
    {
      name: "a strategy id of 129 characters, which every operation id would repeat",
      overrides: { strategy: { id: "s".repeat(129), definition: strategy } },
      path: "config.strategy.id",
    },
    {
      name: "a walk-forward window of zero sessions",
      overrides: { walkForward: { windowSessions: 0 } },
      path: "config.walkForward.windowSessions",
    },
    {
      name: "a walk-forward window of a fractional number of sessions",
      overrides: { walkForward: { windowSessions: 1.5 } },
      path: "config.walkForward.windowSessions",
    },
  ] satisfies { name: string; overrides: Partial<ForexBacktestConfig>; path: string }[])(
    "refuses $name with invalid_input at $path",
    ({ overrides, path }) => {
      const result = walkForexBars({
        view: forexView({ candles: [candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010")] }),
        config: config(strategy, { from: "2024-07-01", to: "2024-07-01" }, overrides),
      });
      expect(result).toMatchObject({ ok: false, error: { code: "invalid_input", path } });
    },
  );

  it("admits a strategy id of 128 characters, and refuses a longer one without echoing it", () => {
    const run = (id: string) =>
      walkForexBars({
        view: forexView({ candles: [candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010")] }),
        config: config(
          strategy,
          { from: "2024-07-01", to: "2024-07-01" },
          { strategy: { id, definition: strategy } },
        ),
      });
    expect(run("s".repeat(128)).ok).toBe(true);
    expect(run("s".repeat(129))).toEqual({
      ok: false,
      error: {
        code: "invalid_input",
        path: "config.strategy.id",
        message: "must be from 1 to 128 characters",
      },
    });
  });

  it("refuses a forex candle that breaks ADR-0088's rule, through forexViewError", () => {
    const early = candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010", {
      asOf: "2024-07-01T20:00:00.000Z",
    });
    const result = walkForexBars({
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
    const result = walkForexBars({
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
    const result = walkForexBars({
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
    const result = walkForexBars({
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

describe("walkForexBars: 240m slots across a session boundary", () => {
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

describe("walkForexBars: fills and costs (ADR-0089 section 6)", () => {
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

describe("walkForexBars: a stop's distance realizes exactly -risk (ADR-0089 section 6)", () => {
  it("sizes as priceForexOperation does and loses exactly its risk when a bar reaches the stop without a gap and no slippage", () => {
    const pair = "USDJPY";
    const jpy = (date: SessionDate, ohlc: string) => ({ ...candle(date, ohlc), ticker: pair });
    const bars = [
      jpy("2024-07-01", "150.000 150.200 149.800 150.100"),
      jpy("2024-07-02", "150.100 150.700 150.050 150.600"),
      jpy("2024-07-03", "150.000 150.300 149.500 149.600"),
      // Opens above the stop at 149.000 and trades through it: the stop fills at its own price.
      jpy("2024-07-04", "149.600 149.700 148.900 149.100"),
      jpy("2024-07-05", "149.100 149.200 149.000 149.100"),
    ];
    const strategy = definition({
      long: { entry: closeAbove("150.500"), exit: [pipsStop("100")] },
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
    // risk is 1.01 x 29,000 / 149 = 196.577 USD. The exit sells at 149.000 - 0.005 from an entry
    // of 150.000 + 0.005, converted at the stop's own 149.000: -1.01 x 29,000 / 149, the same.
    expect(operation).toMatchObject({
      units: 29_000,
      risk: usd(19_658),
      entry: "150.005",
      stop: "149.000",
      closedAt: closeOf("2024-07-04"),
      exitReference: "149.000",
      exit: "148.995",
      closeReason: "stop",
      slippage: usd(0),
    });
    expect(operation?.units).toBe(pricing.value.units);
    expect(operation?.risk).toEqual(pricing.value.risk);
    expect(operation?.pnl.minorUnits).toBe(0 - Number(pricing.value.risk?.minorUnits));
  });
});

const targetPips = (pips: string): ForexExitRule => ({
  kind: "target",
  level: { kind: "pips", pips: decimalString(pips) },
});

function withFraction(
  strategy: ForexStrategyDefinition,
  fraction: string,
): ForexStrategyDefinition {
  return { ...strategy, sizing: { kind: "fixed_risk", fraction: decimalString(fraction) } };
}

// A 2-pip spread (s = 0.0002) and half a pip of slippage (g = 0.00005) on EURUSD.
function costlyConfig(
  strategy: ForexStrategyDefinition,
  to: SessionDate,
  overrides: Partial<ForexBacktestConfig> = {},
): ForexBacktestConfig {
  return config(
    strategy,
    { from: "2024-07-01", to },
    {
      instrument: { pair: PAIR, spreadPips: decimalString("2") },
      slippagePips: decimalString("0.5"),
      ...overrides,
    },
  );
}

type IntrabarRow = {
  rule: string;
  bar: string;
  exitReference: string;
  exit: string;
  closeReason: "stop" | "target" | "period_end";
  pnl: number;
  spread: number;
  slippage: number;
  assumed: number;
};

describe("walkForexBars: intrabar stop and target (ADR-0089 section 7)", () => {
  const bracket = {
    long: {
      entry: closeAbove("1.1050"),
      exit: [pipsStop("100"), targetPips("100")],
    },
    short: {
      entry: closeBelow("1.0950"),
      exit: [pipsStop("100"), targetPips("100")],
    },
  };

  // The long is signalled at 2 July's close and fills at 3 July's open mid 1.1065: it buys at
  // 1.1065 + 0.0001 + 0.00005 = 1.10665, with its stop at 1.0965 and its target at 1.1165, 100 pips
  // from the open mid. A unit risks 0.0100 + 0.0003 USD, so 200.00 USD buys 19,000 units and
  // risks 195.70 USD. A pip is 1.90 USD.
  const longLead = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
    candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
  ];
  // The short is signalled at 2 July's close and fills at 3 July's open mid 1.0940: it sells at
  // 1.0940 - 0.00015 = 1.09385, with its stop at 1.1040 and its target at 1.0840.
  const shortLead = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1000 1.1005 1.0940 1.0945"),
    candle("2024-07-03", "1.0940 1.0960 1.0920 1.0930"),
  ];

  // Long: a stop fill sells at 1.0965 - 0.00015 = 1.09635, (1.09635 - 1.10665) x 19,000 =
  // -195.70 USD, exactly -risk; a target fill sells at the limit 1.1165 - 0.0001 = 1.1164, no
  // slippage, (1.1164 - 1.10665) x 19,000 = +185.25 USD. The spread figure is half a spread at
  // the entry and half at the exit, 0.0002 x 19,000 = 3.80 USD; the slippage 0.95 USD a market
  // fill.
  const longRows: IntrabarRow[] = [
    {
      rule: "1: opens through the stop: exits from the open, a market fill, the loss not clamped to the stop",
      // (1.0950 - 0.00015 - 1.10665) x 19,000 = -224.20 USD
      bar: "1.0950 1.0990 1.0940 1.0960",
      exitReference: "1.09500",
      exit: "1.09485",
      closeReason: "stop",
      pnl: -22_420,
      spread: 380,
      slippage: 190,
      assumed: 0,
    },
    {
      rule: "2: opens through the target: exits at the target, a limit fill, not at the better open",
      bar: "1.1180 1.1200 1.1100 1.1190",
      exitReference: "1.11650",
      exit: "1.11640",
      closeReason: "target",
      pnl: 18_525,
      spread: 380,
      slippage: 95,
      assumed: 0,
    },
    {
      rule: "3: reaches both: the stop is assumed first and the bar counted",
      bar: "1.1070 1.1170 1.0960 1.1000",
      exitReference: "1.09650",
      exit: "1.09635",
      closeReason: "stop",
      pnl: -19_570,
      spread: 380,
      slippage: 190,
      assumed: 1,
    },
    {
      rule: "4: reaches only the stop, touching it exactly",
      bar: "1.1070 1.1075 1.0965 1.0970",
      exitReference: "1.09650",
      exit: "1.09635",
      closeReason: "stop",
      pnl: -19_570,
      spread: 380,
      slippage: 190,
      assumed: 0,
    },
    {
      rule: "4: reaches only the target, touching it exactly",
      bar: "1.1070 1.1165 1.1060 1.1100",
      exitReference: "1.11650",
      exit: "1.11640",
      closeReason: "target",
      pnl: 18_525,
      spread: 380,
      slippage: 95,
      assumed: 0,
    },
    {
      rule: "none: a bar inside both levels keeps it, valued at the last close",
      // (1.1100 - 1.10665) x 19,000 = +63.65 USD, half a spread and one slippage at the entry
      bar: "1.1070 1.1164 1.0966 1.1100",
      exitReference: "1.11000",
      exit: "1.11000",
      closeReason: "period_end",
      pnl: 6_365,
      spread: 190,
      slippage: 95,
      assumed: 0,
    },
  ];

  it.each(longRows)("long, rule $rule", (row) => {
    const result = run(
      forexView({ candles: [...longLead, candle("2024-07-04", row.bar)] }),
      costlyConfig(definition({ long: bracket.long }), "2024-07-04"),
    );
    expect(result.operations).toEqual([
      {
        id: "fx-test:EURUSD:1",
        side: "buy",
        units: units(19_000),
        lots: decimalString("0.19"),
        signalAt: closeOf("2024-07-02"),
        openedAt: openOf("2024-07-03"),
        entryReference: "1.10650",
        entry: "1.10665",
        stop: "1.09650",
        target: "1.11650",
        risk: usd(19_570),
        limitedBy: "risk",
        closedAt: closeOf("2024-07-04"),
        exitReference: row.exitReference,
        exit: row.exit,
        closeReason: row.closeReason,
        pricePnl: usd(row.pnl),
        swap: null,
        spread: usd(row.spread),
        slippage: usd(row.slippage),
        pnl: usd(row.pnl),
      },
    ]);
    const held = row.closeReason === "period_end";
    const cash = held ? INITIAL_CAPITAL : INITIAL_CAPITAL + row.pnl;
    expect(result.marks.at(-1)).toEqual(mark("2024-07-04", cash, INITIAL_CAPITAL + row.pnl, held));
    expect(result.intrabarStopAssumedBars).toBe(row.assumed);
  });

  // Short: a stop fill buys at 1.1040 + 0.00015 = 1.10415, (1.09385 - 1.10415) x 19,000 =
  // -195.70 USD; a target fill buys at the limit 1.0840 + 0.0001 = 1.0841, +185.25 USD.
  const shortRows: IntrabarRow[] = [
    {
      rule: "1: opens through the stop: exits from the open, a market fill",
      // (1.09385 - 1.10515) x 19,000 = -214.70 USD
      bar: "1.1050 1.1060 1.1030 1.1055",
      exitReference: "1.10500",
      exit: "1.10515",
      closeReason: "stop",
      pnl: -21_470,
      spread: 380,
      slippage: 190,
      assumed: 0,
    },
    {
      rule: "2: opens through the target: exits at the target, a limit fill",
      bar: "1.0830 1.0850 1.0820 1.0840",
      exitReference: "1.08400",
      exit: "1.08410",
      closeReason: "target",
      pnl: 18_525,
      spread: 380,
      slippage: 95,
      assumed: 0,
    },
    {
      rule: "3: reaches both: the stop is assumed first and the bar counted",
      bar: "1.0930 1.1045 1.0835 1.0900",
      exitReference: "1.10400",
      exit: "1.10415",
      closeReason: "stop",
      pnl: -19_570,
      spread: 380,
      slippage: 190,
      assumed: 1,
    },
    {
      rule: "4: reaches only the stop, touching it exactly",
      bar: "1.0930 1.1040 1.0925 1.1000",
      exitReference: "1.10400",
      exit: "1.10415",
      closeReason: "stop",
      pnl: -19_570,
      spread: 380,
      slippage: 190,
      assumed: 0,
    },
    {
      rule: "4: reaches only the target, touching it exactly",
      bar: "1.0930 1.0935 1.0840 1.0850",
      exitReference: "1.08400",
      exit: "1.08410",
      closeReason: "target",
      pnl: 18_525,
      spread: 380,
      slippage: 95,
      assumed: 0,
    },
  ];

  it.each(shortRows)("short, rule $rule", (row) => {
    const result = run(
      forexView({ candles: [...shortLead, candle("2024-07-04", row.bar)] }),
      costlyConfig(definition({ short: bracket.short }), "2024-07-04"),
    );
    expect(result.operations).toMatchObject([
      {
        side: "sell",
        units: 19_000,
        entryReference: "1.09400",
        entry: "1.09385",
        stop: "1.10400",
        target: "1.08400",
        risk: usd(19_570),
        closedAt: closeOf("2024-07-04"),
        exitReference: row.exitReference,
        exit: row.exit,
        closeReason: row.closeReason,
        pricePnl: usd(row.pnl),
        spread: usd(row.spread),
        slippage: usd(row.slippage),
        pnl: usd(row.pnl),
      },
    ]);
    expect(result.intrabarStopAssumedBars).toBe(row.assumed);
  });

  it("exposes an operation to the bar it was filled in: a stop reached there closes at that bar's close", () => {
    const result = run(
      forexView({
        candles: [...longLead.slice(0, 2), candle("2024-07-03", "1.1065 1.1080 1.0950 1.1000")],
      }),
      costlyConfig(definition({ long: bracket.long }), "2024-07-03"),
    );
    expect(result.operations).toMatchObject([
      {
        openedAt: openOf("2024-07-03"),
        closedAt: closeOf("2024-07-03"),
        exitReference: "1.09650",
        exit: "1.09635",
        closeReason: "stop",
        pnl: usd(-19_570),
      },
    ]);
    expect(result.marks.at(-1)).toEqual(
      mark("2024-07-03", INITIAL_CAPITAL - 19_570, INITIAL_CAPITAL - 19_570, false),
    );
  });

  it("counts every bar on which the stop was assumed first", () => {
    const strategy = definition({
      long: { entry: closeAbove("1.1050"), exit: [pipsStop("100"), targetPips("100")] },
    });
    const result = run(
      forexView({
        candles: [
          ...longLead,
          candle("2024-07-04", "1.1070 1.1170 1.0960 1.1060"),
          // Signalled again at 4 July's close: fills at 1.1060, stop 1.0960, target 1.1160.
          candle("2024-07-05", "1.1060 1.1165 1.0955 1.1000"),
        ],
      }),
      costlyConfig(strategy, "2024-07-05"),
    );
    expect(result.operations.map((op) => [op.closedAt, op.closeReason])).toEqual([
      [closeOf("2024-07-04"), "stop"],
      [closeOf("2024-07-05"), "stop"],
    ]);
    expect(result.intrabarStopAssumedBars).toBe(2);
  });
});

describe("walkForexBars: stop-out (ADR-0089 section 8)", () => {
  // The whole equity at risk behind a 1,000-pip stop: the long buys at 1.10665 with its stop at
  // 1.0065. A unit risks 0.1000 + 0.0003 USD, so 10,000.00 USD buys 99,700 units, 99,000 in
  // whole thousands, risking 9,929.70 USD; their margin at 1:30, 3,651.45 USD at the fill, never
  // binds. Marked at a price P, the account holds 10,000.00 + (P - 1.10665) x 99,000 USD of
  // equity against a used margin of 99,000 x P / 30, and is stopped out at or below half of it.
  const allIn = withFraction(
    definition({ long: { entry: closeAbove("1.1050"), exit: [pipsStop("1000")] } }),
    "1",
  );
  const lead = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
  ];
  const fillBar = candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070");
  const allInOperation = {
    side: "buy",
    units: 99_000,
    entry: "1.10665",
    stop: "1.00650",
    risk: usd(992_970),
  };

  it("stops the account out at the bar's adverse extreme, a market fill, in the bar the operation was filled in", () => {
    const result = run(
      forexView({ candles: [...lead, candle("2024-07-03", "1.1065 1.1080 1.0200 1.0300")] }),
      costlyConfig(allIn, "2024-07-03"),
    );
    // At the low, 1.0200: equity 10,000.00 - 0.08665 x 99,000 = 1,421.65 USD, at or below half
    // of 99,000 x 1.0200 / 30 = 3,366.00. It sells at 1.0200 - 0.00015 = 1.01985:
    // -0.0868 x 99,000 = -8,593.20 USD, a whole spread of 19.80 and two slippages of 4.95.
    expect(result.operations).toMatchObject([
      {
        ...allInOperation,
        openedAt: openOf("2024-07-03"),
        closedAt: closeOf("2024-07-03"),
        exitReference: "1.02000",
        exit: "1.01985",
        closeReason: "stop_out",
        pricePnl: usd(-859_320),
        spread: usd(1_980),
        slippage: usd(990),
        pnl: usd(-859_320),
      },
    ]);
    expect(result.marks.at(-1)).toEqual(mark("2024-07-03", 140_680, 140_680, false));
    expect(result.negativeCash).toBe(false);
  });

  it.each([
    {
      level: "the default 0.5",
      account: { currency: "USD" as const },
      closeReason: "period_end",
      exitReference: "1.06000",
      exit: "1.06000",
      pnl: -461_835,
    },
    {
      level: "the account's own 1",
      account: { currency: "USD" as const, stopOutLevel: decimalString("1") },
      closeReason: "stop_out",
      exitReference: "1.03500",
      exit: "1.03485",
      pnl: -710_820,
    },
  ])(
    "reads the stop-out level from the account, else $level",
    ({ account, closeReason, exitReference, exit, pnl }) => {
      // At the low, 1.0350: equity 10,000.00 - 0.07165 x 99,000 = 2,906.65 USD against a used
      // margin of 99,000 x 1.035 / 30 = 3,415.50: above half of it, at or below all of it. Held,
      // it is valued at 1.0600: -0.04665 x 99,000 = -4,618.35 USD; stopped out, it sells at
      // 1.03485: -0.0718 x 99,000 = -7,108.20 USD.
      const result = run(
        forexView({
          candles: [...lead, fillBar, candle("2024-07-04", "1.1060 1.1070 1.0350 1.0600")],
        }),
        costlyConfig(allIn, "2024-07-04", { account }),
      );
      expect(result.operations).toMatchObject([
        { ...allInOperation, closedAt: closeOf("2024-07-04"), exitReference, exit, closeReason },
      ]);
      expect(result.operations[0]?.pnl).toEqual(usd(pnl));
    },
  );

  it("fills the stop when the account is not out at the stop's own price, though the bar's extreme would stop it out", () => {
    // Half the equity at risk: 5,000.00 USD buys 49,000 units, risking 4,914.70 USD. At the stop,
    // 1.0065: equity 10,000.00 - 0.10015 x 49,000 = 5,092.65 USD, above half of
    // 49,000 x 1.0065 / 30 = 1,643.95. At the low, 0.9000, it would be -125.85 USD.
    const result = run(
      forexView({
        candles: [...lead, fillBar, candle("2024-07-04", "1.1000 1.1010 0.9000 0.9500")],
      }),
      costlyConfig(withFraction(allIn, "0.5"), "2024-07-04"),
    );
    expect(result.operations).toMatchObject([
      {
        units: 49_000,
        risk: usd(491_470),
        closedAt: closeOf("2024-07-04"),
        exitReference: "1.00650",
        exit: "1.00635",
        closeReason: "stop",
        pnl: usd(-491_470),
      },
    ]);
  });

  it("stops the account out at the extreme when it is already out at the stop's own price", () => {
    // At the stop, 1.0065: equity 10,000.00 - 0.10015 x 99,000 = 85.15 USD, at or below half of
    // 99,000 x 1.0065 / 30 = 3,321.45. It sells at the low: 1.0000 - 0.00015 = 0.99985,
    // -0.1068 x 99,000 = -10,573.20 USD, leaving -573.20 USD of cash.
    const result = run(
      forexView({
        candles: [...lead, fillBar, candle("2024-07-04", "1.1000 1.1010 1.0000 1.0050")],
      }),
      costlyConfig(allIn, "2024-07-04"),
    );
    expect(result.operations).toMatchObject([
      {
        ...allInOperation,
        closedAt: closeOf("2024-07-04"),
        exitReference: "1.00000",
        exit: "0.99985",
        closeReason: "stop_out",
        pnl: usd(-1_057_320),
      },
    ]);
    expect(result.marks.at(-1)).toEqual(mark("2024-07-04", -57_320, -57_320, false));
    expect(result.negativeCash).toBe(true);
  });

  it("stops the account out at the open when the bar gaps through the stop and it is out there", () => {
    // At the open, 0.9900: equity 10,000.00 - 0.11665 x 99,000 = -1,548.35 USD, out. It sells at
    // the open as a market fill: 0.9900 - 0.00015 = 0.98985, -0.1168 x 99,000 = -11,563.20 USD.
    const result = run(
      forexView({
        candles: [...lead, fillBar, candle("2024-07-04", "0.9900 0.9950 0.9850 0.9900")],
      }),
      costlyConfig(allIn, "2024-07-04"),
    );
    expect(result.operations).toMatchObject([
      {
        closedAt: closeOf("2024-07-04"),
        exitReference: "0.99000",
        exit: "0.98985",
        closeReason: "stop_out",
        pnl: usd(-1_156_320),
      },
    ]);
    expect(result.negativeCash).toBe(true);
  });

  it("goes on with the cash a stop-out leaves, and misses an entry signalled on no positive equity as unsizeable", () => {
    const result = run(
      forexView({
        candles: [
          ...lead,
          fillBar,
          candle("2024-07-04", "1.1000 1.1010 1.0000 1.0050"),
          // Closes above 1.1050 again: the long is signalled on -573.20 USD of equity.
          candle("2024-07-05", "1.0050 1.1100 1.0040 1.1060"),
          candle("2024-07-08", "1.1060 1.1070 1.1050 1.1065"),
        ],
      }),
      costlyConfig(allIn, "2024-07-08"),
    );
    expect(result.operations.map((op) => op.closeReason)).toEqual(["stop_out"]);
    expect(result.missedEntries).toEqual([
      { signalAt: closeOf("2024-07-05"), side: "buy", reason: "unsizeable" },
    ]);
    expect(result.marks.slice(-2)).toEqual([
      mark("2024-07-05", -57_320, -57_320, false),
      mark("2024-07-08", -57_320, -57_320, false),
    ]);
  });

  it("loses a target the bar touched to the stop-out its extreme reaches", () => {
    const bracketed = withFraction(
      definition({
        long: { entry: closeAbove("1.1050"), exit: [pipsStop("1000"), targetPips("100")] },
      }),
      "1",
    );
    // The high reaches the target at 1.1165; the low, 1.0200, stops the account out as in the
    // first case.
    const result = run(
      forexView({
        candles: [...lead, fillBar, candle("2024-07-04", "1.1070 1.1170 1.0200 1.0300")],
      }),
      costlyConfig(bracketed, "2024-07-04"),
    );
    expect(result.operations).toMatchObject([
      {
        target: "1.11650",
        closedAt: closeOf("2024-07-04"),
        exitReference: "1.02000",
        exit: "1.01985",
        closeReason: "stop_out",
        pnl: usd(-859_320),
      },
    ]);
    expect(result.intrabarStopAssumedBars).toBe(0);
  });

  it("fills a target the bar opened through before any extreme, so the stop-out is not tested there", () => {
    const bracketed = withFraction(
      definition({
        long: { entry: closeAbove("1.1050"), exit: [pipsStop("1000"), targetPips("100")] },
      }),
      "1",
    );
    // Section 7, rule 2: the limit fills at the bar's first price. (1.1164 - 1.10665) x 99,000 =
    // +965.25 USD, one slippage of 4.95 at the entry.
    const result = run(
      forexView({
        candles: [...lead, fillBar, candle("2024-07-04", "1.1180 1.1200 1.0200 1.0300")],
      }),
      costlyConfig(bracketed, "2024-07-04"),
    );
    expect(result.operations).toMatchObject([
      {
        exitReference: "1.11650",
        exit: "1.11640",
        closeReason: "target",
        slippage: usd(495),
        pnl: usd(96_525),
      },
    ]);
  });

  it("mirrors on a short: marked at the bar's high", () => {
    const allInShort = withFraction(
      definition({ short: { entry: closeBelow("1.0950"), exit: [pipsStop("1000")] } }),
      "1",
    );
    // Sells at 1.09385 with its stop at 1.1940, 99,000 units. At the high, 1.1800: equity
    // 10,000.00 - 0.08615 x 99,000 = 1,471.15 USD, at or below half of 99,000 x 1.18 / 30 =
    // 3,894.00. It buys at 1.1800 + 0.00015 = 1.18015: -0.0863 x 99,000 = -8,543.70 USD.
    const result = run(
      forexView({
        candles: [
          candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
          candle("2024-07-02", "1.1000 1.1005 1.0940 1.0945"),
          candle("2024-07-03", "1.0940 1.0960 1.0920 1.0930"),
          candle("2024-07-04", "1.0950 1.1800 1.0940 1.1700"),
        ],
      }),
      costlyConfig(allInShort, "2024-07-04"),
    );
    expect(result.operations).toMatchObject([
      {
        side: "sell",
        units: 99_000,
        entry: "1.09385",
        stop: "1.19400",
        closedAt: closeOf("2024-07-04"),
        exitReference: "1.18000",
        exit: "1.18015",
        closeReason: "stop_out",
        pnl: usd(-854_370),
      },
    ]);
  });
});

describe("walkForexBars: conversion to the account currency (ADR-0088 section 5)", () => {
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
    const result = walkForexBars({ view: forexView({ candles: bars }), config: crossConfig() });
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
    expect(walkForexBars({ view, config: swapping })).toEqual({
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

describe("walkForexBars: a conversion that disappears after the fill (ADR-0089 section 6)", () => {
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
  const strategy = (timeBars: number) =>
    definition({
      long: { entry: closeAbove("0.8550"), exit: [pipsStop("100"), timeExit(timeBars)] },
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
    {
      // Held through 5 July's bar, the account is tested at its low with GBPUSD read at its open.
      name: "the stop-out test inside 5 July's bar",
      unpricedAt: "2024-07-03T22:00:00.000Z",
      withSwap: false,
      timeBars: 2,
      neededAt: openOf("2024-07-05"),
      instruments: ["GBPUSD", "USDGBP"],
    },
    {
      name: "the rollover booked before the stop-out test inside 5 July's bar",
      unpricedAt: "2024-07-03T22:00:00.000Z",
      withSwap: true,
      timeBars: 2,
      neededAt: openOf("2024-07-05"),
      instruments: [pair, "GBPUSD", "USDGBP"],
    },
  ])(
    "is insufficient_data at $name",
    ({ unpricedAt, withSwap, timeBars, neededAt, instruments }) => {
      const view = forexView({
        candles: bars,
        quotes: [
          forexQuote("GBPUSD", "2024-07-02T12:00:00.000Z", { bid: "1.2500", ask: "1.2500" }),
          forexQuote("GBPUSD", unpricedAt, {}),
        ],
      });
      const result = walkForexBars({
        view,
        config: config(
          strategy(timeBars ?? 1),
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
    },
  );
});

describe("walkForexBars: swap, one booking per rollover (ADR-0089 section 5, step 3)", () => {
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

  it("books an intrabar exit through the open of the bar it exits in, not through that bar's close", () => {
    const stopped = [
      ...bars.slice(0, 3),
      // Reaches the stop at 1.0965 on Thursday: Wednesday's rollover, at this bar's open, is
      // booked; Thursday's, at its close, is not.
      candle("2024-07-04", "1.1070 1.1075 1.0960 1.0970"),
    ];
    const result = run(forexView({ candles: stopped }), {
      ...swapConfig("-0.5"),
      period: { from: "2024-07-01", to: "2024-07-04" },
    });
    // -100 pips on 20,000 units, -200.00 USD, and three nights at -1.00 USD.
    expect(result.operations).toMatchObject([
      {
        closedAt: closeOf("2024-07-04"),
        closeReason: "stop",
        pricePnl: usd(-20_000),
        swap: { nights: 3, amount: usd(-300) },
        pnl: usd(-20_300),
      },
    ]);
  });

  it("rounds each booking on its own and counts the ones that round to zero", () => {
    const result = run(forexView({ candles: bars }), swapConfig("0.002"));
    // A night is 20,000 x 0.0001 x 0.002 = 0.004 USD: Wednesday's three nights 0.012 round to one
    // cent, Thursday's 0.004 to none, where the unrounded 0.016 would have been two.
    expect(result.operations[0]?.swap).toEqual({ nights: 4, amount: usd(1) });
    expect(result.swapBookingsRoundedToZero).toBe(1);
  });
});

describe("walkForexBars: missed entries (ADR-0089 section 6, Sizing)", () => {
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
    const result = walkForexBars({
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

describe("walkForexBars: what the run's curve and notes read (ADR-0089 sections 5 and 9)", () => {
  it("finds the first tradable bar: the first bar of the period at which every reading the definition uses is known", () => {
    // sma(3) is first read at the third bar present, 3 July; the stop's sma(2) earlier.
    const strategy = definition({
      long: {
        entry: {
          kind: "compare",
          left: { kind: "price", field: "close" },
          comparator: ">",
          right: { kind: "indicator", indicator: { kind: "sma", length: 3 } },
        },
        exit: [
          { kind: "stop", level: { kind: "indicator", indicator: { kind: "sma", length: 2 } } },
        ],
      },
    });
    const bars = [
      candle("2024-07-01", "1.1000 1.1010 1.0990 1.1000"),
      candle("2024-07-02", "1.1000 1.1010 1.0990 1.1000"),
      candle("2024-07-03", "1.1000 1.1010 1.0990 1.1000"),
      candle("2024-07-04", "1.1000 1.1010 1.0990 1.1000"),
    ];
    const view = forexView({ candles: bars });
    expect(
      run(view, config(strategy, { from: "2024-07-01", to: "2024-07-04" })).firstTradableSession,
    ).toBe("2024-07-03");
    // Warm-up bars before period.from count: the first bar of the period is already tradable.
    expect(
      run(view, config(strategy, { from: "2024-07-04", to: "2024-07-04" })).firstTradableSession,
    ).toBe("2024-07-04");
    // Two bars never read sma(3).
    expect(
      run(
        forexView({ candles: bars.slice(0, 2) }),
        config(strategy, { from: "2024-07-01", to: "2024-07-02" }),
      ).firstTradableSession,
    ).toBeNull();
  });

  it("finds the first bar of the period tradable when the definition reads no indicator", () => {
    const strategy = definition({ long: { entry: closeAbove("2"), exit: [pipsStop("100")] } });
    const result = run(
      forexView({ candles: [candle("2024-07-02", "1.1000 1.1010 1.0990 1.1000")] }),
      config(strategy, { from: "2024-07-01", to: "2024-07-02" }),
    );
    expect(result.firstTradableSession).toBe("2024-07-02");
  });

  it("counts the slots between the period's first and last bar that have no bar", () => {
    const strategy = definition({ long: { entry: closeAbove("2"), exit: [pipsStop("100")] } });
    // D1: 3 and 5 July are missing between 2 and 8 July; 1 July lies before the first bar.
    const daily = run(
      forexView({
        candles: [
          candle("2024-07-02", "1.1000 1.1010 1.0990 1.1000"),
          candle("2024-07-04", "1.1000 1.1010 1.0990 1.1000"),
          candle("2024-07-08", "1.1000 1.1010 1.0990 1.1000"),
        ],
      }),
      config(strategy, { from: "2024-07-01", to: "2024-07-09" }),
    );
    expect(daily.missingBars).toBe(2);
    // 240m: the session of 2 July has six slots; the bars close the first and the fourth, so the
    // second and third are missing, and the fifth and sixth lie after the last bar.
    const slots = forexCandleSlotsInRange(forexSessionsInRange("2024-07-02", "2024-07-02"), "240m");
    const fourHourly = run(
      forexView({
        candles: [0, 3].map((slot) =>
          candle("2024-07-02", "1.1000 1.1010 1.0990 1.1000", {
            timeframe: "240m",
            asOf: slots[slot]?.close ?? "",
          }),
        ),
      }),
      config(
        definition({
          long: { entry: closeAbove("2"), exit: [pipsStop("100")] },
          timeframe: "240m",
        }),
        {
          from: "2024-07-02",
          to: "2024-07-02",
        },
      ),
    );
    expect(fourHourly.missingBars).toBe(2);
  });
});

describe("walkForexBars: warm-up stays flat (ADR-0089 section 9, The curve)", () => {
  // The long reads sma(2), first known at the second bar; the short reads sma(4), first known at
  // the fourth, 4 July, the first tradable bar. Closes rise by 10 pips a bar, so the long's
  // close > sma(2) is true from 2 July on and the short never signals.
  const sma = (comparator: ">" | "<", length: number): Condition => ({
    kind: "compare",
    left: { kind: "price", field: "close" },
    comparator,
    right: { kind: "indicator", indicator: { kind: "sma", length } },
  });
  const strategy = definition({
    long: { entry: sma(">", 2), exit: [pipsStop("100")] },
    short: { entry: sma("<", 4), exit: [pipsStop("100")] },
  });
  const bars = [
    candle("2024-07-01", "1.0990 1.1005 1.0985 1.1000"),
    candle("2024-07-02", "1.1000 1.1015 1.0995 1.1010"),
    candle("2024-07-03", "1.1010 1.1025 1.1005 1.1020"),
    candle("2024-07-04", "1.1020 1.1035 1.1015 1.1030"),
    candle("2024-07-05", "1.1030 1.1045 1.1025 1.1040"),
    candle("2024-07-08", "1.1040 1.1055 1.1035 1.1050"),
  ];

  it("queues no entry before the first tradable bar: the first entry is the first signal at or after it, and the curve is flat until then", () => {
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-08" }),
    );
    expect(result.firstTradableSession).toBe("2024-07-04");
    expect(result.missedEntries).toEqual([]);
    expect(result.operations.map((op) => [op.signalAt, op.openedAt])).toEqual([
      [closeOf("2024-07-04"), openOf("2024-07-05")],
    ]);
    expect(result.marks.slice(0, 4)).toEqual([
      mark("2024-07-01", INITIAL_CAPITAL, INITIAL_CAPITAL, false),
      mark("2024-07-02", INITIAL_CAPITAL, INITIAL_CAPITAL, false),
      mark("2024-07-03", INITIAL_CAPITAL, INITIAL_CAPITAL, false),
      mark("2024-07-04", INITIAL_CAPITAL, INITIAL_CAPITAL, false),
    ]);
  });

  it("reports no signalAtEnd while the last bar is before the first tradable bar", () => {
    const result = run(
      forexView({ candles: bars.slice(0, 3) }),
      config(strategy, { from: "2024-07-01", to: "2024-07-03" }),
    );
    expect(result.firstTradableSession).toBeNull();
    expect(result.signalAtEnd).toBeNull();
    expect(result.operations).toEqual([]);
  });
});

describe("walkForexBars: the period is bounded by its slots (2 x MAX_FOREX_BACKTEST_BARS)", () => {
  const flat = "1.1000 1.1000 1.1000 1.1000";
  const longOnly = (timeframe: "60m" | "240m" | "D1") =>
    definition({ long: { entry: closeAbove("2"), exit: [pipsStop("50")] }, timeframe });
  const nthSessionFrom = (from: string, count: number): string => {
    const sessions = forexSessionsInRange(from, "2099-12-31").slice(0, count);
    const last = sessions.at(-1);
    if (sessions.length !== count || !last) throw new Error("test setup: too few sessions");
    return last.date;
  };
  const runFor = (timeframe: "60m" | "240m" | "D1", from: string, to: string) =>
    walkForexBars({
      view: forexView({ candles: [] }),
      config: config(longOnly(timeframe), { from, to }),
    });
  const periodRefusal = {
    ok: false,
    error: { code: "invalid_input", path: "config.period" },
  };

  it.each([
    { timeframe: "60m" as const, admitted: 1_666 },
    { timeframe: "240m" as const, admitted: 6_666 },
  ])(
    "$timeframe: $admitted whole sessions fit under 40,000 slots, one more does not",
    ({ timeframe, admitted }) => {
      const from = "2000-01-03";
      const fits = runFor(timeframe, from, nthSessionFrom(from, admitted));
      expect(fits).toMatchObject({ ok: false, error: { code: "insufficient_data" } });
      expect(runFor(timeframe, from, nthSessionFrom(from, admitted + 1))).toMatchObject(
        periodRefusal,
      );
    },
  );

  it("D1: every session from 1987 to 2099 fits, so the bound never refuses a daily period", () => {
    expect(runFor("D1", "1987-01-02", "2099-12-31")).toMatchObject({
      ok: false,
      error: { code: "insufficient_data" },
    });
  });

  it("refuses two 60m bars decades apart before walking any bar", () => {
    const early = candle("1990-01-02", flat, {
      timeframe: "60m",
      asOf: "1990-01-01T23:00:00.000Z",
    });
    const late = candle("2090-01-03", flat, {
      timeframe: "60m",
      asOf: "2090-01-02T23:00:00.000Z",
    });
    expect(
      walkForexBars({
        view: forexView({ candles: [early, late] }),
        config: config(longOnly("60m"), { from: "1990-01-02", to: "2090-01-03" }),
      }),
    ).toMatchObject(periodRefusal);
  });
});

describe("walkForexBars: a used margin that rounds to zero is no margin level (markForexAccount's guard)", () => {
  it("fills the stop on a gap that takes equity below zero, as markForexAccount reports no stop-out there", () => {
    // 10,000.00 USD at 2% with a 50-pip stop: 40,000 units. A margin rate of 0.000000001 makes
    // the used margin 0.000044 USD, zero minor units. The 3 July bar opens at 0.8500, far through
    // the stop: equity there is 10,000.00 + (0.8500 - 1.1010) x 40,000 = -40.00.
    const instrument = {
      pair: PAIR,
      spreadPips: decimalString("0"),
      margin: { kind: "rate" as const, rate: decimalString("0.000000001") },
    };
    const strategy = definition({ long: { entry: closeAbove("1.1000"), exit: [pipsStop("50")] } });
    const result = run(
      forexView({
        candles: [
          candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
          candle("2024-07-02", "1.1010 1.1020 1.1000 1.1010"),
          candle("2024-07-03", "0.8500 0.8600 0.8400 0.8500"),
        ],
      }),
      config(strategy, { from: "2024-07-01", to: "2024-07-03" }, { instrument }),
    );
    expect(result.operations).toMatchObject([
      { units: 40_000, closeReason: "stop", closedAt: closeOf("2024-07-03"), exit: "0.85000" },
    ]);

    const marked = markForexAccount(
      {
        view: forexView({
          quotes: [forexQuote(PAIR, openOf("2024-07-03"), { bid: "0.8500", ask: "0.8500" })],
        }),
        at: openOf("2024-07-03"),
        account: { currency: "USD" },
        cash: minorUnits(INITIAL_CAPITAL),
        operations: [
          {
            id: "op",
            instrument,
            side: "buy",
            units: units(40_000),
            entry: decimalString("1.1010"),
            openedAt: openOf("2024-07-02"),
          },
        ],
      },
      FOREX_PROVENANCE_BASE,
    );
    expect(marked).toMatchObject({
      ok: true,
      value: { stopOut: false, totals: { equity: usd(-4_000), usedMargin: usd(0) } },
    });
  });
});

describe("walkForexBars: a period_end valuation is not a trade, so it raises no negative_cash", () => {
  const instrument = {
    pair: PAIR,
    spreadPips: decimalString("0"),
    margin: { kind: "rate" as const, rate: decimalString("0.000000001") },
    swap: {
      kind: "pips_per_night" as const,
      long: decimalString("-1000"),
      short: decimalString("0"),
    },
  };
  const strategy = definition({ long: { entry: closeAbove("1.1000"), exit: [pipsStop("50")] } });
  const bars = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1010 1.1020 1.1000 1.1010"),
    candle("2024-07-03", "1.1010 1.1020 1.1000 1.1010"),
  ];

  it("values a held operation whose swap took cash below zero without the flag", () => {
    // 40,000 units at -1,000 pips a night: -4,000.00 a night, Tuesday 1 + Wednesday 3 = 16,000.00
    // booked by 3 July's close; the used margin rounds to zero, so no stop-out intervenes.
    const result = run(
      forexView({ candles: bars }),
      config(strategy, { from: "2024-07-01", to: "2024-07-03" }, { instrument }),
    );
    expect(result.operations).toMatchObject([
      { closeReason: "period_end", swap: { nights: 4, amount: usd(-1_600_000) } },
    ]);
    expect(result.negativeCash).toBe(false);
  });

  it("still raises it when an exit inside the run leaves cash below zero", () => {
    const withExit = definition({
      long: { entry: closeAbove("1.1000"), exit: [timeExit(2), pipsStop("50")] },
    });
    const result = run(
      forexView({ candles: [...bars, candle("2024-07-04", "1.1010 1.1020 1.1000 1.1010")] }),
      config(withExit, { from: "2024-07-01", to: "2024-07-04" }, { instrument }),
    );
    expect(result.operations[0]).toMatchObject({ closeReason: "time" });
    expect(result.negativeCash).toBe(true);
  });
});

describe("walkForexBars: a stop-out on a bar that opened through the stop fills at the open", () => {
  const jpy = (date: string, ohlc: string): Candle => ({ ...candle(date, ohlc), ticker: "USDJPY" });

  it("closes at 148.500, the first price there was, not at the bar's low of 147.900", () => {
    // 10,000.00 USD at 2% with a 100.5-pip stop (1.005 JPY, 0.0067450 USD a unit at the stop's
    // conversion): 29,000 units, entry 150.005, stop 149.000. At 2.95:1 the used margin is
    // 29,000 / 2.95 = 9,830.51 USD; with a stop-out level of 1 the account is not out at the fill
    // bar (equity 10,000.00) but is at 148.500: 10,000.00 + (148.500 - 150.005) x 29,000 / 148.500
    // = 9,706.09 <= 9,830.51.
    const strategy = definition({
      long: { entry: closeAbove("150"), exit: [pipsStop("100.5")] },
    });
    const result = run(
      forexView({
        candles: [
          jpy("2024-07-01", "150.000 150.100 149.900 150.005"),
          jpy("2024-07-02", "150.005 150.200 150.005 150.100"),
          jpy("2024-07-03", "148.500 148.600 147.900 148.200"),
        ],
      }),
      config(
        strategy,
        { from: "2024-07-01", to: "2024-07-03" },
        {
          instrument: {
            pair: "USDJPY",
            spreadPips: decimalString("0"),
            margin: { kind: "leverage", ratio: decimalString("2.95") },
          },
          account: { currency: "USD", stopOutLevel: decimalString("1") },
        },
      ),
    );
    expect(result.operations).toMatchObject([
      {
        units: 29_000,
        entry: "150.005",
        stop: "149.000",
        closedAt: closeOf("2024-07-03"),
        closeReason: "stop_out",
        exitReference: "148.500",
        exit: "148.500",
      },
    ]);
  });

  it("pays half the spread and the slippage on that fill, as any market fill", () => {
    const strategy = definition({
      long: { entry: closeAbove("150"), exit: [pipsStop("100.5")] },
    });
    const result = run(
      forexView({
        candles: [
          jpy("2024-07-01", "150.000 150.100 149.900 150.005"),
          jpy("2024-07-02", "150.005 150.200 150.005 150.100"),
          jpy("2024-07-03", "148.500 148.600 147.900 148.200"),
        ],
      }),
      config(
        strategy,
        { from: "2024-07-01", to: "2024-07-03" },
        {
          instrument: {
            pair: "USDJPY",
            spreadPips: decimalString("2"),
            margin: { kind: "leverage", ratio: decimalString("2.85") },
          },
          account: { currency: "USD", stopOutLevel: decimalString("1") },
          slippagePips: decimalString("0.5"),
        },
      ),
    );
    // The round trip 0.030 JPY sizes 28,000 units, entry 150.020; at 2.85:1 the used margin is
    // 9,824.56 USD, out at 148.500 (equity 9,713.40) and not at the fill bar's low (9,997.20).
    // The fill is half of 2 pips (0.010) plus 0.5 pips (0.005) below the open.
    expect(result.operations).toMatchObject([
      { units: 28_000, closeReason: "stop_out", exitReference: "148.500", exit: "148.485" },
    ]);
  });

  it("mirrors it for a short: closes at the open plus half the spread and the slippage", () => {
    // Signalled at 149.995 (close below 150), filled at 149.995 - 0.010 - 0.005 = 149.980 with
    // the stop 1.005 above the open mid, 151.000. The round trip 0.030 JPY risks
    // 1.035 / 151.000 = 0.0068543 USD a unit: 200.00 USD sizes 29,000 units. At 2.95:1 the used
    // margin is 9,830.51 USD: not out at the fill bar's high, 150.000 (equity 9,996.13), out at
    // the 151.500 open: 10,000.00 - (151.500 - 149.980) x 29,000 / 151.500 = 9,709.04. The fill
    // buys half of 2 pips (0.010) plus 0.5 pips (0.005) above the open.
    const strategy = definition({
      short: { entry: closeBelow("150"), exit: [pipsStop("100.5")] },
    });
    const result = run(
      forexView({
        candles: [
          jpy("2024-07-01", "150.000 150.100 149.900 149.995"),
          jpy("2024-07-02", "149.995 150.000 149.900 149.950"),
          jpy("2024-07-03", "151.500 152.100 151.400 151.800"),
        ],
      }),
      config(
        strategy,
        { from: "2024-07-01", to: "2024-07-03" },
        {
          instrument: {
            pair: "USDJPY",
            spreadPips: decimalString("2"),
            margin: { kind: "leverage", ratio: decimalString("2.95") },
          },
          account: { currency: "USD", stopOutLevel: decimalString("1") },
          slippagePips: decimalString("0.5"),
        },
      ),
    );
    expect(result.operations).toMatchObject([
      {
        side: "sell",
        units: 29_000,
        limitedBy: "risk",
        entry: "149.980",
        stop: "151.000",
        closedAt: closeOf("2024-07-03"),
        closeReason: "stop_out",
        exitReference: "151.500",
        exit: "151.515",
      },
    ]);
  });
});
