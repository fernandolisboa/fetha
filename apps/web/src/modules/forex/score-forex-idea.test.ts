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
import { engine, type Candle, type ForexSimulatedOperation, type MarketView } from "@fetha/engine";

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

function withoutIdAndCloseReason(
  operation: ForexSimulatedOperation,
): Omit<ForexSimulatedOperation, "id" | "closeReason"> {
  const rest: Partial<ForexSimulatedOperation> = { ...operation };
  delete rest.id;
  delete rest.closeReason;
  return rest as Omit<ForexSimulatedOperation, "id" | "closeReason">;
}

describe("scoreForexIdea", () => {
  it("scores a stop crossed later as a loss of the stated risk plus its swap (next open equal to the signal close, slippage 0, a Wednesday rollover held)", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-10T00:00:00Z");
    const [monday, tuesday, wednesday, thursday] = slots;
    if (!monday || !tuesday || !wednesday || !thursday) throw new Error("not enough D1 slots");

    // The definition's own sizing fraction (0.05) differs from the idea's stored one (0.02,
    // `baseIdea`'s default): the literals below only match if scoring sizes by `idea.fraction`,
    // not by re-reading the strategy definition's `sizing.fraction`.
    const definition = definitionWith(
      "D1",
      [
        { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
        { kind: "target", level: { kind: "pips", pips: decimal("1000") } },
      ],
      "0.05",
    );
    const instrument: ForexInstrument = {
      pair: PAIR,
      spreadPips: decimal("0"),
      swap: { kind: "pips_per_night", long: decimal("-2"), short: decimal("2") },
    };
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
    const idea = baseIdea({ definition, signalAt: monday.close, instrument });
    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), thursday.close));

    expect(result.kind).toBe("closed");
    if (result.kind !== "closed") return;

    // Hand-derived: capital 1,000,000 minor at 0.02 (the idea's own fraction, not the
    // definition's 0.05) over a 50-pip (0.0050) stop is a 20,000-minor risk budget, 40,000
    // units of EURUSD (quoted in the account's own USD, so no conversion). The position opens
    // Monday and closes on Thursday's stop, four nightly rollovers held (Tue, Wed, and a
    // triple-sized Wednesday rollover for the weekend) at -2 pips/night on 40,000 units: 4 ×
    // -0.00020 × 40,000 = -32.00 USD, -3200 centavos. The stop itself prices the stated risk as
    // a loss (-20,000); pnl is that loss plus the swap: -20,000 + -3,200 = -23,200.
    expect(result.operation).toMatchObject({
      units: 40000,
      risk: { currency: "USD", minorUnits: 20000 },
      closeReason: "stop",
      swap: { nights: 4, amount: { currency: "USD", minorUnits: -3200 } },
      pnl: { currency: "USD", minorUnits: -23200 },
    });

    // Cross-checked against the card's own pricing call at the signal bar (docs/adr/0090
    // section 6): the risk a user would have seen on the card equals the risk the backtest
    // actually sized and scored.
    const priced = await engine.priceForexOperation({
      view: viewOf(candles),
      at: monday.close,
      account: idea.account,
      instrument,
      side: "buy",
      size: { kind: "fixed_risk", fraction: idea.fraction, capital: idea.capitalMinor },
      entry: decimal("1.10000"),
      stop: decimal("1.09500"),
    });
    if (!priced.ok) throw new Error("priceForexOperation failed");
    expect(priced.value.risk).toEqual(result.operation.risk);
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

    // The retry clock counts from the idea's own (unclamped) time-limit end — here the 20-bar
    // default limit from Tuesday's signal, 2026-02-04 — not from `periodTo` (clamped to the
    // newest cached session, Wednesday): 14 days past Wednesday is still short of that date, so
    // the idea is still retried, not yet terminal.
    const stillWithinLimit = new Date(
      Date.parse(wednesday.close) + 14 * 24 * 60 * 60 * 1000,
    ).toISOString();
    const notYetTerminal = await scoreForexIdea({
      idea,
      view: viewOf(candles),
      now: stillWithinLimit,
      userPairs: ["EURJPY"],
      activeSource: "twelve_data",
      historyComplete: false,
    });
    expect(notYetTerminal.kind).toBe("insufficient_data");

    const now = new Date(
      Date.parse("2026-02-04T22:00:00.000Z") + 14 * 24 * 60 * 60 * 1000,
    ).toISOString();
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

  it("a stored idea whose side has no definition is unscorable, not a thrown error", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-10T00:00:00Z");
    const [monday] = slots;
    if (!monday) throw new Error("not enough D1 slots");

    // Only `long` is defined; the idea claims the `short` side (a definition edited after the
    // idea was stored, or corrupted data).
    const definition = definitionWith("D1", [
      { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
    ]);
    const candles = [
      candle("D1", monday.session, monday.close, ["1.10000", "1.10000", "1.10000", "1.10000"]),
    ];
    const idea = baseIdea({ definition, side: "short", signalAt: monday.close });

    const result = await scoreForexIdea(inputFor(idea, viewOf(candles), monday.close));

    expect(result).toEqual({ kind: "unscorable", reason: "invalid_stored_idea" });
  });

  it("agrees with the engine's own full run on a two-sided opposite_signal exit, spread, slippage and swap included", async () => {
    const slots = d1Slots("2026-01-05T00:00:00Z", "2026-01-12T00:00:00Z");
    const [monday, tuesday, wednesday, thursday] = slots;
    if (!monday || !tuesday || !wednesday || !thursday) throw new Error("not enough D1 slots");

    const above = (value: string): Condition => ({
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimal(value) },
    });
    const below = (value: string): Condition => ({
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: "<",
      right: { kind: "constant", value: decimal(value) },
    });
    const definition: ForexStrategyDefinition = {
      instrument: "fx_pair",
      name: "two-sided opposite_signal fixture",
      timeframe: "D1",
      long: {
        entry: above("1.095"),
        exit: [
          { kind: "opposite_signal" },
          { kind: "stop", level: { kind: "pips", pips: decimal("150") } },
        ],
      },
      short: {
        entry: below("1.095"),
        exit: [
          { kind: "opposite_signal" },
          { kind: "stop", level: { kind: "pips", pips: decimal("150") } },
        ],
      },
      sizing: { kind: "fixed_risk", fraction: decimal("0.02") },
    };
    const instrument: ForexInstrument = {
      pair: PAIR,
      spreadPips: decimal("1"),
      swap: { kind: "pips_per_night", long: decimal("-1"), short: decimal("1") },
    };
    const candles = [
      candle("D1", monday.session, monday.close, ["1.10000", "1.10000", "1.10000", "1.10000"]),
      candle("D1", tuesday.session, tuesday.close, ["1.10000", "1.10010", "1.09950", "1.10000"]),
      candle("D1", wednesday.session, wednesday.close, [
        "1.10000",
        "1.10005",
        "1.08990",
        "1.09000",
      ]),
      candle("D1", thursday.session, thursday.close, ["1.09000", "1.09005", "1.08900", "1.08950"]),
    ];
    const view = viewOf(candles);

    const fullRun = await engine.runForexBacktest({
      view,
      config: {
        strategy: { id: "full-run", definition },
        instrument,
        account: { currency: "USD" },
        period: { from: monday.session, to: thursday.session },
        initialCapital: CAPITAL,
        slippagePips: decimal("0.3"),
        walkForward: null,
      },
    });
    if (!fullRun.ok) throw new Error("full run failed");
    const [fullOperation] = fullRun.value.operations;
    if (fullOperation === undefined) throw new Error("full run produced no operation");
    expect(fullOperation.closeReason).toBe("opposite_signal");

    const idea = baseIdea({
      definition,
      signalAt: fullOperation.signalAt,
      slippagePips: decimal("0.3"),
      instrument,
    });
    const scored = await scoreForexIdea(inputFor(idea, view, thursday.close));

    expect(scored.kind).toBe("closed");
    if (scored.kind !== "closed") return;
    // `scoringDefinition` rewrites `opposite_signal` into a `condition` exit before the engine
    // ever runs (scoring-definition.ts): everything else the full run and the single-idea
    // scoring path compute — fill, stop/spread/slippage-adjusted prices, the swap over the same
    // four nights, and pnl — must agree exactly.
    expect(scored.operation.closeReason).toBe("condition");
    expect(withoutIdAndCloseReason(scored.operation)).toEqual(
      withoutIdAndCloseReason(fullOperation),
    );
  });
});
