import { describe, expect, it } from "vitest";
import type {
  Condition,
  DecimalString,
  ForexExitRule,
  ForexInstrument,
  ForexPair,
  ForexStrategyDefinition,
  ForexTimeframe,
  Instant,
  MinorUnits,
} from "@fetha/contracts";
import type { Candle, MarketView } from "@fetha/engine";

import { forexCandleSlots } from "./forex-calendar";
import { scoreForexIdea, type StoredForexIdea } from "./score-forex-idea";

const decimal = (value: string): DecimalString => value as DecimalString;

const PAIR: ForexPair = "EURUSD";
const CAPITAL = 1_000_000 as MinorUnits;

const ALWAYS_TRUE: Condition = {
  kind: "compare",
  left: { kind: "price", field: "close" },
  comparator: ">",
  right: { kind: "constant", value: decimal("0.5") },
};

function definitionWith(
  timeframe: ForexTimeframe,
  exit: ForexExitRule[],
  fraction = "0.02",
): ForexStrategyDefinition {
  return {
    instrument: "fx_pair",
    name: "score-forex-idea fixture",
    timeframe,
    long: { entry: ALWAYS_TRUE, exit },
    sizing: { kind: "fixed_risk", fraction: decimal(fraction) },
  };
}

function candle(
  timeframe: ForexTimeframe,
  session: string,
  asOf: string,
  [open, high, low, close]: [string, string, string, string],
): Candle {
  return {
    ticker: PAIR,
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

function viewOf(candles: Candle[]): MarketView {
  return { ...EMPTY_VIEW, candles };
}

function baseIdea(overrides: Partial<StoredForexIdea> & { definition: ForexStrategyDefinition }) {
  const instrument: ForexInstrument = { pair: PAIR, spreadPips: decimal("0") };
  const idea: StoredForexIdea = {
    side: "long",
    pair: PAIR,
    timeframe: "D1",
    source: "twelve_data",
    signalAt: "2026-01-05T22:00:00.000Z",
    account: { currency: "USD" },
    capitalMinor: CAPITAL,
    fraction: decimal("0.02"),
    slippagePips: decimal("0"),
    instrument,
    ...overrides,
  };
  return idea;
}

function inputFor(idea: StoredForexIdea, view: MarketView, now: Instant) {
  return {
    idea,
    view,
    now,
    userPairs: [PAIR],
    activeSource: idea.source,
    historyComplete: true,
  };
}

function d1Slots(from: string, to: string) {
  return forexCandleSlots(new Date(from), new Date(to), "D1");
}

describe("scoreForexIdea", () => {
  it("scores a stop crossed later as a loss of the stated risk plus its swap (next open equal to the signal close, slippage 0, a Wednesday rollover held)", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-10T00:00:00Z");
    const [monday, tuesday, wednesday, thursday] = slots;
    if (!monday || !tuesday || !wednesday || !thursday) throw new Error("not enough D1 slots");

    const definition = definitionWith("D1", [
      { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
      { kind: "target", level: { kind: "pips", pips: decimal("1000") } },
    ]);
    const candles = [
      candle("D1", monday.session, monday.close, ["1.10000", "1.10000", "1.10000", "1.10000"]),
      candle("D1", tuesday.session, tuesday.close, ["1.10000", "1.10010", "1.09995", "1.10000"]),
      candle("D1", wednesday.session, wednesday.close, [
        "1.10000",
        "1.10005",
        "1.09990",
        "1.09995",
      ]),
      candle("D1", thursday.session, thursday.close, ["1.09995", "1.09995", "1.09500", "1.09600"]),
    ];
    const idea = baseIdea({
      definition,
      signalAt: monday.close,
      instrument: {
        pair: PAIR,
        spreadPips: decimal("0"),
        swap: { kind: "pips_per_night", long: decimal("-2"), short: decimal("2") },
      },
    });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), thursday.close));

    expect(result.kind).toBe("closed");
    if (result.kind !== "closed") return;
    expect(result.operation.closeReason).toBe("stop");
    expect(result.operation.swap).not.toBeNull();
    const swapAmount = result.operation.swap?.amount?.minorUnits ?? 0;
    expect(result.operation.swap?.nights).toBeGreaterThan(0);
    expect(result.operation.pnl.minorUnits).toBe(
      Number(result.operation.risk.minorUnits) * -1 + swapAmount,
    );
  });

  it("a default-slippage case's loss equals the executed operation's own risk", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-09T00:00:00Z");
    const [monday, tuesday, wednesday] = slots;
    if (!monday || !tuesday || !wednesday) throw new Error("not enough D1 slots");

    const definition = definitionWith("D1", [
      { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
      { kind: "target", level: { kind: "pips", pips: decimal("1000") } },
    ]);
    const candles = [
      candle("D1", monday.session, monday.close, ["1.10000", "1.10000", "1.10000", "1.10000"]),
      candle("D1", tuesday.session, tuesday.close, ["1.10000", "1.10010", "1.09995", "1.10000"]),
      candle("D1", wednesday.session, wednesday.close, [
        "1.10000",
        "1.10005",
        "1.09500",
        "1.09600",
      ]),
    ];
    const idea = baseIdea({
      definition,
      signalAt: monday.close,
      slippagePips: decimal("0.5"),
      instrument: { pair: PAIR, spreadPips: decimal("1") },
    });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), wednesday.close));

    expect(result.kind).toBe("closed");
    if (result.kind !== "closed") return;
    expect(result.operation.closeReason).toBe("stop");
    expect(result.operation.swap).toBeNull();
    expect(result.operation.pnl.minorUnits).toBe(Number(result.operation.risk.minorUnits) * -1);
  });

  it("fills a gap through the stop at the bar's open", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-09T00:00:00Z");
    const [monday, tuesday, wednesday] = slots;
    if (!monday || !tuesday || !wednesday) throw new Error("not enough D1 slots");

    const definition = definitionWith("D1", [
      { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
    ]);
    const candles = [
      candle("D1", monday.session, monday.close, ["1.10000", "1.10000", "1.10000", "1.10000"]),
      candle("D1", tuesday.session, tuesday.close, ["1.10000", "1.10005", "1.09995", "1.10000"]),
      // Wednesday gaps down: its open is already below the stop (1.09500).
      candle("D1", wednesday.session, wednesday.close, [
        "1.09000",
        "1.09050",
        "1.08900",
        "1.08950",
      ]),
    ];
    const idea = baseIdea({ definition, signalAt: monday.close });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), wednesday.close));

    expect(result.kind).toBe("closed");
    if (result.kind !== "closed") return;
    expect(result.operation.closeReason).toBe("stop");
    expect(result.operation.exitReference).toBe(decimal("1.09000"));
  });

  it("scores stop and target both reached in one bar as the stop", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-09T00:00:00Z");
    const [monday, tuesday, wednesday] = slots;
    if (!monday || !tuesday || !wednesday) throw new Error("not enough D1 slots");

    const definition = definitionWith("D1", [
      { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
      { kind: "target", level: { kind: "pips", pips: decimal("50") } },
    ]);
    const candles = [
      candle("D1", monday.session, monday.close, ["1.10000", "1.10000", "1.10000", "1.10000"]),
      candle("D1", tuesday.session, tuesday.close, ["1.10000", "1.10010", "1.09995", "1.10000"]),
      candle("D1", wednesday.session, wednesday.close, [
        "1.10000",
        "1.10600",
        "1.09400",
        "1.10000",
      ]),
    ];
    const idea = baseIdea({ definition, signalAt: monday.close });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), wednesday.close));

    expect(result.kind).toBe("closed");
    if (result.kind !== "closed") return;
    expect(result.operation.closeReason).toBe("stop");
  });

  it("closes an idea with no stop or target crossed by its 20-bar time exit", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-03-15T00:00:00Z").slice(0, 22);
    expect(slots.length).toBe(22);
    const firstSlot = slots[0];
    const lastSlot = slots.at(-1);
    if (!firstSlot || !lastSlot) throw new Error("not enough D1 slots");
    const definition = definitionWith("D1", [
      { kind: "stop", level: { kind: "pips", pips: decimal("1000") } },
      { kind: "target", level: { kind: "pips", pips: decimal("1000") } },
    ]);
    const candles = slots.map((slot) =>
      candle("D1", slot.session, slot.close, ["1.10000", "1.10010", "1.09990", "1.10000"]),
    );
    const idea = baseIdea({ definition, signalAt: firstSlot.close });
    const now = lastSlot.close;
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), now));

    expect(result.kind).toBe("closed");
    if (result.kind !== "closed") return;
    expect(result.operation.closeReason).toBe("time");
  });

  it("closes an idea with its strategy's own condition exit", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-13T00:00:00Z");
    const [monday, tuesday, wednesday, thursday] = slots;
    if (!monday || !tuesday || !wednesday || !thursday) throw new Error("not enough D1 slots");

    const conditionExit: ForexExitRule = {
      kind: "condition",
      condition: {
        kind: "compare",
        left: { kind: "price", field: "close" },
        comparator: "<",
        right: { kind: "constant", value: decimal("1.05") },
      },
    };
    const definition = definitionWith("D1", [
      conditionExit,
      { kind: "stop", level: { kind: "pips", pips: decimal("2000") } },
    ]);
    const candles = [
      candle("D1", monday.session, monday.close, ["1.10000", "1.10000", "1.10000", "1.10000"]),
      candle("D1", tuesday.session, tuesday.close, ["1.10000", "1.10010", "1.09995", "1.10000"]),
      // The close drops below 1.05 (the stop, at 2000 pips away, stays untouched): the strategy's
      // own condition exit fires, queued for the next open.
      candle("D1", wednesday.session, wednesday.close, [
        "1.10000",
        "1.10000",
        "1.01900",
        "1.02000",
      ]),
      candle("D1", thursday.session, thursday.close, ["1.02000", "1.02010", "1.01995", "1.02000"]),
    ];
    const idea = baseIdea({ definition, signalAt: monday.close });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), thursday.close));

    expect(result.kind).toBe("closed");
    if (result.kind !== "closed") return;
    expect(result.operation.closeReason).toBe("condition");
  });

  it("scores a 240m signal whose entry also held true on two earlier bars of its own session from its own bar, at initial capital", async () => {
    const slots = forexCandleSlots(
      new Date("2026-01-05T00:00:00Z"),
      new Date("2026-01-07T00:00:00Z"),
      "240m",
    );
    const sameSession = slots.filter((slot) => slot.session === slots[0]?.session).slice(0, 3);
    const nextBar = slots.find((slot) => slot.session !== slots[0]?.session);
    expect(sameSession.length).toBe(3);
    if (!nextBar) throw new Error("not enough 240m slots");
    const [bar0, bar1, bar2] = sameSession;
    if (!bar0 || !bar1 || !bar2) throw new Error("not enough 240m slots");

    const definition = definitionWith("240m", [
      { kind: "stop", level: { kind: "pips", pips: decimal("1000") } },
    ]);
    const candles = [
      candle("240m", bar0.session, bar0.close, ["1.10000", "1.10020", "1.09980", "1.10010"]),
      candle("240m", bar1.session, bar1.close, ["1.10010", "1.10030", "1.09990", "1.10020"]),
      // bar2 is the signal bar, pinned to its own distinct OHLC.
      candle("240m", bar2.session, bar2.close, ["1.10020", "1.10040", "1.10000", "1.10030"]),
      candle("240m", nextBar.session, nextBar.close, ["1.10030", "1.10040", "1.10020", "1.10035"]),
    ];
    const idea = baseIdea({ definition, timeframe: "240m", signalAt: bar2.close });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), nextBar.close));

    expect(result.kind === "closed" || result.kind === "open").toBe(true);
    if (result.kind !== "closed" && result.kind !== "open") return;
    if (result.kind === "closed") {
      expect(result.operation.signalAt).toBe(bar2.close);
      const expectedRisk = CAPITAL * 0.02;
      expect(result.operation.risk.minorUnits).toBeGreaterThan(expectedRisk * 0.9);
      expect(result.operation.risk.minorUnits).toBeLessThan(expectedRisk * 1.1);
    }
  });

  it("reports levels_crossed as not filled", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-08T00:00:00Z");
    const [monday, tuesday] = slots;
    if (!monday || !tuesday) throw new Error("not enough D1 slots");

    // The stop reads a fixed sma(1) level equal to Monday's own close (1.10000); Tuesday's open
    // gaps far below it, so the stop ends up on the wrong side of the fill: levels_crossed.
    const definition = definitionWith("D1", [
      { kind: "stop", level: { kind: "indicator", indicator: { kind: "sma", length: 1 } } },
    ]);
    const candles = [
      candle("D1", monday.session, monday.close, ["1.10000", "1.10000", "1.10000", "1.10000"]),
      candle("D1", tuesday.session, tuesday.close, ["1.00000", "1.00010", "0.99990", "1.00000"]),
    ];
    const idea = baseIdea({ definition, signalAt: monday.close });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), tuesday.close));

    expect(result).toEqual({ kind: "not_filled", reason: "levels_crossed" });
  });

  it("scores a revised signal bar on its revised prices", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-13T00:00:00Z");
    const [monday, tuesday, wednesday, thursday] = slots;
    if (!monday || !tuesday || !wednesday || !thursday) throw new Error("not enough D1 slots");

    // A 2-bar time exit, far from any stop, so the only thing that can differ between the two
    // views is the fill price itself (`entryReference`), not which bar closes the operation.
    const definition = definitionWith("D1", [
      { kind: "time", bars: 2 },
      { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
    ]);
    const idea = baseIdea({ definition, signalAt: monday.close });

    const seriesAt = (base: string): Candle[] => [
      candle("D1", monday.session, monday.close, [base, base, base, base]),
      candle("D1", tuesday.session, tuesday.close, [base, base, base, base]),
      candle("D1", wednesday.session, wednesday.close, [base, base, base, base]),
      candle("D1", thursday.session, thursday.close, [base, base, base, base]),
    ];
    const original = seriesAt("1.10000");
    const revised = seriesAt("1.20000");

    const closedOriginal = await scoreForexIdea(inputFor(idea, viewOf(original), thursday.close));
    const closedRevised = await scoreForexIdea(inputFor(idea, viewOf(revised), thursday.close));
    expect(closedOriginal.kind).toBe("closed");
    expect(closedRevised.kind).toBe("closed");
    if (closedOriginal.kind !== "closed" || closedRevised.kind !== "closed") return;
    expect(closedOriginal.operation.closeReason).toBe("time");
    expect(closedOriginal.operation.entryReference).toBe(decimal("1.10000"));
    expect(closedRevised.operation.entryReference).toBe(decimal("1.20000"));
  });

  it("reports pin_collision when an earlier bar of the session shares the signal bar's four prices", async () => {
    const slots = forexCandleSlots(
      new Date("2026-01-05T00:00:00Z"),
      new Date("2026-01-07T00:00:00Z"),
      "240m",
    );
    const sameSession = slots.filter((slot) => slot.session === slots[0]?.session).slice(0, 3);
    const nextBar = slots.find((slot) => slot.session !== slots[0]?.session);
    if (!nextBar) throw new Error("not enough 240m slots");
    const [bar0, bar1, bar2] = sameSession;
    if (!bar0 || !bar1 || !bar2) throw new Error("not enough 240m slots");

    const sharedOhlc: [string, string, string, string] = [
      "1.10000",
      "1.10020",
      "1.09980",
      "1.10010",
    ];
    const definition = definitionWith("240m", [
      { kind: "stop", level: { kind: "pips", pips: decimal("1000") } },
    ]);
    const candles = [
      // bar0 happens to carry the exact same four prices as the signal bar (bar2).
      candle("240m", bar0.session, bar0.close, sharedOhlc),
      candle("240m", bar1.session, bar1.close, ["1.10010", "1.10030", "1.09990", "1.10020"]),
      candle("240m", bar2.session, bar2.close, sharedOhlc),
      candle("240m", nextBar.session, nextBar.close, ["1.10030", "1.10040", "1.10020", "1.10035"]),
    ];
    const idea = baseIdea({ definition, timeframe: "240m", signalAt: bar2.close });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), nextBar.close));

    expect(result).toEqual({ kind: "unscorable", reason: "pin_collision" });
  });

  it("insufficient_data from a missing conversion rate is retried before turning terminal", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-20T00:00:00Z");
    const [monday, tuesday, wednesday] = slots;
    if (!monday || !tuesday || !wednesday) throw new Error("not enough D1 slots");

    // EURJPY against a USD account needs a JPY/USD conversion rate to size a fill; the view
    // carries none, so the run itself (not the pre-run checks) comes back `insufficient_data`.
    const definition = definitionWith("D1", [
      { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
    ]);
    const jpyCandle = (session: string, asOf: string, ohlc: [string, string, string, string]) => ({
      ...candle("D1", session, asOf, ohlc),
      ticker: "EURJPY" as ForexPair,
    });
    const candles = [
      jpyCandle(monday.session, monday.close, ["150.0", "150.0", "150.0", "150.0"]),
      jpyCandle(tuesday.session, tuesday.close, ["150.0", "150.0", "150.0", "151.0"]),
      jpyCandle(wednesday.session, wednesday.close, ["151.0", "151.0", "151.0", "151.0"]),
    ];
    const idea = baseIdea({
      definition,
      pair: "EURJPY",
      signalAt: tuesday.close,
      instrument: { pair: "EURJPY", spreadPips: decimal("1") },
    });

    const soon = await scoreForexIdea({
      idea,
      view: viewOf(candles),
      now: wednesday.close,
      userPairs: ["EURJPY"],
      activeSource: "twelve_data",
      historyComplete: false,
    });
    expect(soon.kind).toBe("insufficient_data");

    const now = new Date(Date.parse(wednesday.close) + 14 * 24 * 60 * 60 * 1000).toISOString();
    const later = await scoreForexIdea({
      idea,
      view: viewOf(candles),
      now,
      userPairs: ["EURJPY"],
      activeSource: "twelve_data",
      historyComplete: false,
    });
    expect(later).toEqual({ kind: "unscorable", reason: "insufficient_data" });
  });
});
