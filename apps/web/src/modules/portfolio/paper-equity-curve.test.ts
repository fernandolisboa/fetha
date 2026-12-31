import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { Decimal } from "decimal.js";
import type { DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";
import { decimalStringSchema } from "@fetha/contracts";
import {
  engine,
  type Candle,
  type CorporateActionFactor,
  type MacroPoint,
  type MarketView,
  type OptionDayPrice,
  type OptionSeries,
} from "@fetha/engine";

import type { CashDistributionRecord } from "@/modules/market-data";

import { holdingKey } from "./bookkeeping";
import { paperFillAt } from "./paper-costs";
import { buildEquityCurve, type EquityCurveInput } from "./paper-equity-curve";
import type { FillRecord, OperationRecord } from "./portfolio-repository";

const STOCK = "PETR4" as Ticker;
const IBOV = "IBOV11" as Ticker;

const SESSIONS = ["2025-03-10", "2025-03-11", "2025-03-12", "2025-03-13", "2025-03-14"].map(
  (date) => date,
);

const instant = (value: string) => value;
const decimal = (value: string) => value as DecimalString;
const openOf = (date: string) => instant(`${date}T13:00:00.000Z`);
const closeOf = (date: string) => instant(`${date}T20:00:00.000Z`);

function candle(ticker: Ticker, session: SessionDate, close: string): Candle {
  return {
    ticker,
    timeframe: "D1",
    session,
    asOf: closeOf(session),
    open: decimal(close),
    high: decimal(close),
    low: decimal(close),
    close: decimal(close),
    tradedQuantity: 1000,
  };
}

function cdi(session: SessionDate, annualRate: string): MacroPoint {
  return { series: "cdi", date: session, asOf: openOf(session), annualRate: decimal(annualRate) };
}

function view(closes: readonly string[], factors: CorporateActionFactor[] = []): MarketView {
  return {
    calendar: SESSIONS.map((date) => ({ date, open: openOf(date), close: closeOf(date) })),
    candles: [
      ...SESSIONS.map((session, index) => candle(STOCK, session, closes[index] ?? "0")),
      ...SESSIONS.map((session, index) => candle(IBOV, session, String(120000 + index * 1000))),
    ],
    corporateActions: factors,
    optionSeries: [],
    optionPrices: [],
    quotes: [],
    macro: SESSIONS.map((session) => cdi(session, "0.1065")),
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

let seq = 0;
function fill(overrides: Partial<FillRecord>): FillRecord {
  seq += 1;
  return {
    id: `fill-${String(seq)}`,
    seq,
    ticker: STOCK,
    assetClass: "stock",
    side: "buy",
    quantity: 100,
    price: decimal("31.000000"),
    session: SESSIONS[1] ?? "",
    costsCentavos: 93,
    expiry: null,
    source: "paper_backdated",
    operationId: "op-1",
    ...overrides,
  };
}

function operation(overrides: Partial<OperationRecord> = {}): OperationRecord {
  return {
    id: "op-1",
    underlying: STOCK,
    status: "closed",
    expiry: null,
    openedAt: SESSIONS[1] ?? "",
    closedAt: SESSIONS[3] ?? null,
    rolledFromOperationId: null,
    ...overrides,
  };
}

function input(overrides: Partial<EquityCurveInput>): EquityCurveInput {
  return {
    view: view(["30", "31", "29.5", "32", "33"]),
    sessions: view([]).calendar.slice(1, 4),
    fills: [],
    operations: [operation()],
    series: new Map(),
    corporateActions: new Map(),
    startingCashCentavos: 10_000_000,
    benchmark: IBOV,
    distributions: [],
    cdiPoints: view([]).macro,
    ...overrides,
  };
}

describe("buildEquityCurve (docs/adr/0092 'The equity curve')", () => {
  it("marks a bought-then-sold stock to the centavo on every session", async () => {
    const result = await buildEquityCurve(
      input({
        fills: [
          fill({}),
          fill({
            side: "sell",
            price: decimal("32.000000"),
            session: SESSIONS[3] ?? "",
            costsCentavos: 96,
          }),
        ],
      }),
    );
    if (!result.ok) throw new Error(`curve refused at ${result.session}`);
    // Starting cash R$ 100.000,00. 11/03: buy 100 at 31,00 + R$ 0,93 → cash 9.689.907, holding
    // 100 × 31,00 = 310.000. 12/03: 100 × 29,50 = 295.000. 13/03: sell 100 at 32,00 − R$ 0,96.
    expect(result.curve.points).toEqual([
      { session: "2025-03-11", equity: 9_999_907, cash: 9_689_907, pnl: -93, drawdown: "0.000000" },
      {
        session: "2025-03-12",
        equity: 9_984_907,
        cash: 9_689_907,
        pnl: -15_093,
        drawdown: "0.001500",
      },
      {
        session: "2025-03-13",
        equity: 10_009_811,
        cash: 10_009_811,
        pnl: 9_811,
        drawdown: "0.000000",
      },
    ]);
    expect(result.curve.splitWarnings).toEqual([]);
  });

  it("starts both benchmarks at the first session's equity", async () => {
    const result = await buildEquityCurve(input({ fills: [fill({})] }));
    if (!result.ok) throw new Error("curve refused");
    // IBOV11 closes 121.000, 122.000, 123.000 over these three sessions.
    expect(result.curve.benchmarks.ibov).toEqual([9_999_907, 10_082_551, 10_165_195]);
    expect(result.curve.benchmarks.cdi?.[0]).toBe(9_999_907);
    expect(result.curve.benchmarks.cdi).toHaveLength(3);
  });

  it("leaves CDI out when a session's previous-session rate is missing, never carrying a stale one", async () => {
    const gappy = view(["30", "31", "29.5", "32", "33"]);
    const result = await buildEquityCurve(
      input({
        cdiPoints: gappy.macro.filter((point) => point.date !== SESSIONS[2]),
        fills: [fill({})],
      }),
    );
    if (!result.ok) throw new Error("curve refused");
    expect(result.curve.benchmarks.cdi).toBeNull();
    expect(result.curve.benchmarks.ibov).not.toBeNull();
  });

  describe("over the year end, where CDI is paid on bank days B3 stays closed on", () => {
    const yearEnd = ["2026-12-23", "2026-12-28", "2026-12-29", "2026-12-30", "2027-01-04"];
    const bankDays = [
      "2026-12-23",
      "2026-12-24",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-04",
    ];
    // Each rate is visible from the open of the next session, as SGS points are stamped.
    const points = bankDays.map((date) => ({
      ...cdi(date, "0.1065"),
      asOf: openOf(yearEnd.find((session) => session > date) ?? "2027-01-05"),
    }));
    const curveWith = async (cdiPoints: MacroPoint[]) => {
      const calendar = yearEnd.map((date) => ({ date, open: openOf(date), close: closeOf(date) }));
      const result = await buildEquityCurve(
        input({
          view: { ...view([]), calendar, candles: [], macro: [] },
          sessions: calendar,
          startingCashCentavos: 100_000_000,
          cdiPoints,
        }),
      );
      if (!result.ok) throw new Error("curve refused");
      return result.curve.benchmarks.cdi;
    };

    it("accrues every bank day's rate, to the centavo", async () => {
      // 100 000 000 × 1.1065^(n/252) with n = 0, 2 (12-23 and 12-24), 3, 4, 6 (12-30 and 12-31).
      expect(await curveWith(points)).toEqual([
        100_000_000, 100_080_351, 100_120_551, 100_160_767, 100_241_247,
      ]);
    });

    it.each(["2026-12-24", "2026-12-31"])("leaves CDI out without the rate of %s", async (day) => {
      expect(await curveWith(points.filter((point) => point.date !== day))).toBeNull();
    });
  });

  it("warns of a close-to-close move beyond 25% on a held underlying with no factor that day", async () => {
    const result = await buildEquityCurve(
      input({ view: view(["30", "31", "15.5", "15.6", "15.7"]), fills: [fill({})] }),
    );
    if (!result.ok) throw new Error("curve refused");
    expect(result.curve.splitWarnings).toEqual([{ ticker: STOCK, session: "2025-03-12" }]);

    const split = factor("2025-03-12", "0.5", openOf("2025-03-12"));
    const withFactor = await buildEquityCurve(
      input({
        view: view(["30", "31", "15.5", "15.6", "15.7"], [split]),
        corporateActions: new Map([[STOCK, [split]]]),
        fills: [fill({})],
      }),
    );
    if (!withFactor.ok) throw new Error("curve refused");
    expect(withFactor.curve.splitWarnings).toEqual([]);
    // 2:1 from 12/03: the 100 shares bought on 11/03 are 200 from then on.
    expect(withFactor.curve.points.map((point) => point.equity)).toEqual([
      9_999_907, 9_999_907, 10_001_907,
    ]);
  });
});

function factor(exDate: string, value: string, asOf: Instant): CorporateActionFactor {
  return { ticker: STOCK, exDate: exDate, asOf, factor: decimal(value) };
}

function distribution(
  kind: CashDistributionRecord["kind"],
  amountPerShare: string,
  lastComSession: string,
  paymentDate: string,
): CashDistributionRecord {
  return { ticker: STOCK, kind, amountPerShare, lastComSession, paymentDate };
}

describe("proventos (docs/adr/0091 'Paper portfolios: derived, never stored')", () => {
  const curveSessions = view([]).calendar.slice(1, 5);

  it("steps cash and equity up by the exact credit on the payment session and not before, never for a fill after the com session", async () => {
    const result = await buildEquityCurve(
      input({
        sessions: curveSessions,
        operations: [operation({ status: "open", closedAt: null })],
        fills: [
          fill({}),
          fill({ price: decimal("32.000000"), session: SESSIONS[3] ?? "", costsCentavos: 96 }),
        ],
        distributions: [
          distribution("dividend", "0.50", "2025-03-11", "2025-03-13"),
          distribution("jcp", "0.30", "2025-03-12", "2025-03-14"),
        ],
      }),
    );
    if (!result.ok) throw new Error(`curve refused at ${result.session}`);
    // 11/03: buy 100 at 31,00 + R$ 0,93 → cash 9.689.907. 12/03: nothing paid yet.
    // 13/03: buy 100 more at 32,00 + R$ 0,96 → 9.369.811, plus the dividend on the 100 held at
    // the 11/03 "com" close, 100 × 0,50 = 5.000 → 9.374.811; equity + 200 × 32,00.
    // 14/03: JCP on the 100 held at the 12/03 "com" close (the 13/03 buy gets nothing),
    // 100 × 0,30 = 3.000 gross − 450 withheld (15%) = 2.550 → 9.377.361; equity + 200 × 33,00.
    expect(
      result.curve.points.map(({ session, cash, equity }) => ({ session, cash, equity })),
    ).toEqual([
      { session: "2025-03-11", cash: 9_689_907, equity: 9_999_907 },
      { session: "2025-03-12", cash: 9_689_907, equity: 9_984_907 },
      { session: "2025-03-13", cash: 9_374_811, equity: 10_014_811 },
      { session: "2025-03-14", cash: 9_377_361, equity: 10_037_361 },
    ]);
  });

  it("credits the com-session position on the split-adjusted basis only once the factor is visible at the session's close", async () => {
    const dividend = distribution("dividend", "0.50", "2025-03-12", "2025-03-14");
    const cashOnPayment = async (split: CorporateActionFactor) => {
      const result = await buildEquityCurve(
        input({
          view: view(["30", "31", "15.5", "15.6", "15.7"], [split]),
          sessions: curveSessions,
          corporateActions: new Map([[STOCK, [split]]]),
          operations: [operation({ status: "open", closedAt: null })],
          fills: [fill({})],
          distributions: [dividend],
        }),
      );
      if (!result.ok) throw new Error(`curve refused at ${result.session}`);
      return result.curve.points.at(-1)?.cash;
    };
    // 2:1 ex 12/03: 200 shares at the 12/03 "com" close → 200 × 0,50 = 10.000.
    expect(await cashOnPayment(factor("2025-03-12", "0.5", openOf("2025-03-12")))).toBe(
      9_689_907 + 10_000,
    );
    // The same factor, only known after the window: 100 shares as seen at 14/03 → 5.000.
    expect(await cashOnPayment(factor("2025-03-12", "0.5", openOf("2025-03-17")))).toBe(
      9_689_907 + 5_000,
    );
  });
});

describe("fraction credits (docs/adr/0091, #567)", () => {
  const curveSessions = view([]).calendar.slice(1, 5);
  // 50 shares across 0.97087379 are 51.5: 51 held and half a share sold.
  const bonus = factor("2025-03-12", "0.97087379", openOf("2025-03-12"));
  const bought = 9_689_907 + 50 * 3_100;

  async function cashBySession(marketView: MarketView) {
    const result = await buildEquityCurve(
      input({
        view: marketView,
        sessions: curveSessions,
        corporateActions: new Map([[STOCK, [bonus]]]),
        operations: [operation({ status: "open", closedAt: null })],
        fills: [fill({ quantity: 50 })],
      }),
    );
    if (!result.ok) throw new Error(`curve refused at ${result.session}`);
    return result.curve.points.map((point) => point.cash);
  }

  const bonusView = () => view(["30", "31", "29.5", "32", "33"], [bonus]);
  const exCandle = (candleRow: Candle) =>
    candleRow.ticker === STOCK && candleRow.session === "2025-03-12";

  it("adds the fraction times the ex-date's close from that session on", async () => {
    // 0.5 x 29,50 = 14,75.
    expect(await cashBySession(bonusView())).toEqual([
      bought,
      bought + 1_475,
      bought + 1_475,
      bought + 1_475,
    ]);
  });

  it("waits for the first session with trades when the ex-date has none", async () => {
    const marketView = bonusView();
    const gappy = { ...marketView, candles: marketView.candles.filter((row) => !exCandle(row)) };
    // 0.5 x 32,00 = 16,00.
    expect(await cashBySession(gappy)).toEqual([bought, bought, bought + 1_600, bought + 1_600]);
  });

  it("does not use a close before its asOf", async () => {
    const marketView = bonusView();
    const late = {
      ...marketView,
      candles: marketView.candles.map((row) =>
        exCandle(row) ? { ...row, asOf: openOf("2025-03-13") } : row,
      ),
    };
    expect(await cashBySession(late)).toEqual([bought, bought, bought + 1_475, bought + 1_475]);
  });
});

describe("no look-ahead (docs/adr/0092 'Point in time')", () => {
  const curveSessions = view([]).calendar.slice(1, 5);
  // With an option operation on the same underlying too: its leg is rebased by the same factors.
  const marksWith = async (factors: CorporateActionFactor[], withOption = false) => {
    const optionFill = fill({
      ticker: CALL,
      assetClass: "option",
      expiry: CALL_EXPIRY,
      price: decimal("3.000000"),
      costsCentavos: 50,
      operationId: "op-2",
    });
    const result = await buildEquityCurve(
      input({
        view: {
          ...view(["30", "31", "15.5", "15.6", "15.7"], factors),
          optionSeries: [callSeries],
          optionPrices: SESSIONS.map((session) => callPrice(session, "3.00")),
        },
        sessions: curveSessions,
        corporateActions: new Map([[STOCK, factors]]),
        series: callFacts,
        operations: withOption
          ? [
              operation(),
              operation({ id: "op-2", status: "open", closedAt: null, expiry: CALL_EXPIRY }),
            ]
          : [operation()],
        fills: withOption ? [fill({}), optionFill] : [fill({})],
      }),
    );
    if (!result.ok) throw new Error("curve refused");
    return new Map(result.curve.points.map((point) => [point.session, point.equity]));
  };

  it("a factor visible only after s never changes the mark at s; one visible at or before s does", async () => {
    const baselines = new Map([
      [false, await marksWith([])],
      [true, await marksWith([], true)],
    ]);
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 2, max: 4 }),
        fc.integer({ min: 0, max: 4 }),
        fc.constantFrom("0.5", "0.25", "2"),
        fc.boolean(),
        async (exIndex, asOfIndex, value, withOption) => {
          const exDate = SESSIONS[exIndex] ?? "";
          const asOfSession = SESSIONS[Math.max(exIndex, asOfIndex)] ?? "";
          const baseline = baselines.get(withOption) ?? new Map();
          const marks = await marksWith([factor(exDate, value, openOf(asOfSession))], withOption);
          for (const { date, close } of curveSessions) {
            const visible = new Date(openOf(asOfSession)) <= new Date(close);
            if (!visible) {
              expect(marks.get(date)).toBe(baseline.get(date));
            } else if (date >= exDate) {
              expect(marks.get(date)).not.toBe(baseline.get(date));
            }
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

const CALL = "PETRC350" as Ticker;
const CALL_EXPIRY = SESSIONS[4] ?? "";
const callSeries: OptionSeries = {
  ticker: CALL,
  underlying: STOCK,
  right: "call",
  strike: decimal("31.00"),
  expiry: CALL_EXPIRY,
  style: "european",
  asOf: openOf(SESSIONS[0] ?? ""),
};
const callFacts = new Map([
  [
    holdingKey(CALL, CALL_EXPIRY),
    {
      underlying: STOCK,
      right: "call" as const,
      strike: decimalStringSchema.parse("31.00"),
      expiry: CALL_EXPIRY,
    },
  ],
]);

function callPrice(session: SessionDate, close: string): OptionDayPrice {
  return {
    ticker: CALL,
    session,
    asOf: closeOf(session),
    average: decimal(close),
    close: decimal(close),
    trades: 10,
    tradedQuantity: 1000,
  };
}

function optionView(prices: OptionDayPrice[]): MarketView {
  return {
    ...view(["30", "33", "29.5", "32", "33"]),
    optionSeries: [callSeries],
    optionPrices: prices,
  };
}

async function fairValueAt(marketView: MarketView, session: SessionDate) {
  const priced = await engine.priceOperation({
    view: marketView,
    at: closeOf(session),
    legs: [{ role: "call", side: "buy", ticker: CALL, quantity: 100 as never }],
  });
  const fairValue = priced.ok ? priced.value.legs[0]?.fairValue : null;
  if (!fairValue) throw new Error("no reference fair value");
  return fairValue;
}

describe("an option position with no trade that session (docs/adr/0092 'The equity curve')", () => {
  const optionOperation = operation({ status: "open", closedAt: null, expiry: CALL_EXPIRY });

  it("marks it at its last trade, the price its fair value is solved from: the entry session shows only costs and slippage", async () => {
    // The call last traded on 10/03 at 3,00 and not on 11/03, when it was filled at fair value.
    const marketView = optionView([callPrice(SESSIONS[0] ?? "", "3.00")]);
    const fairValue = await fairValueAt(marketView, SESSIONS[1] ?? "");
    const filled = paperFillAt("option", "buy", fairValue, 100 as never, true);
    const result = await buildEquityCurve(
      input({
        view: marketView,
        operations: [optionOperation],
        series: callFacts,
        fills: [
          fill({
            ticker: CALL,
            assetClass: "option",
            expiry: CALL_EXPIRY,
            price: filled.price,
            costsCentavos: filled.costs,
          }),
        ],
      }),
    );
    if (!result.ok) throw new Error(`curve refused at ${result.session}`);
    const [first] = result.curve.points;
    const slippage = new Decimal(filled.price).sub(fairValue).mul(100).mul(100).abs();
    expect(Math.abs((first?.pnl ?? 0) + filled.costs)).toBeLessThanOrEqual(
      slippage.ceil().toNumber() + 1,
    );
  });

  it("flags every session from the expiry on while the expired leg awaits settlement", async () => {
    const result = await buildEquityCurve(
      input({
        view: optionView(SESSIONS.map((session) => callPrice(session, "3.00"))),
        sessions: view([]).calendar.slice(1, 5),
        operations: [optionOperation],
        series: callFacts,
        fills: [
          fill({
            ticker: CALL,
            assetClass: "option",
            expiry: CALL_EXPIRY,
            price: decimal("3.000000"),
            costsCentavos: 50,
          }),
        ],
      }),
    );
    if (!result.ok) throw new Error(`curve refused at ${result.session}`);
    expect(result.curve.pendingSettlement).toEqual([CALL_EXPIRY]);
    const stock = await buildEquityCurve(input({ fills: [fill({})] }));
    if (!stock.ok) throw new Error("curve refused");
    expect(stock.curve.pendingSettlement).toEqual([]);
  });

  it("refuses the sessions after a split ex-dated past its last trade, never marking the stale price at the doubled quantity", async () => {
    // A bare call bought 11/03 at its 11/03 close, a 2:1 split ex 12/03, no trade after 11/03.
    const split = factor("2025-03-12", "0.5", openOf("2025-03-12"));
    const curveOf = (factors: CorporateActionFactor[]) =>
      buildEquityCurve(
        input({
          view: {
            ...view(["30", "31", "15.5", "15.6", "15.7"], factors),
            optionSeries: [callSeries],
            optionPrices: [callPrice(SESSIONS[1] ?? "", "3.00")],
          },
          corporateActions: new Map([[STOCK, factors]]),
          operations: [],
          series: callFacts,
          fills: [
            fill({
              ticker: CALL,
              assetClass: "option",
              expiry: CALL_EXPIRY,
              price: decimal("3.000000"),
              costsCentavos: 50,
              operationId: null,
            }),
          ],
        }),
      );

    expect(await curveOf([split])).toEqual({
      ok: false,
      reason: "unpriced",
      session: SESSIONS[2],
    });
    const unsplit = await curveOf([]);
    if (!unsplit.ok) throw new Error(`curve refused at ${unsplit.session}`);
    expect(unsplit.curve.points.map((point) => point.pnl)).toEqual([-50, -50, -50]);
  });

  it("marks no operation whose options net to zero across a bonus it cannot apply (#529)", async () => {
    const bonus = factor("2025-03-12", "0.90909091", openOf("2025-03-12"));
    const leg = { ticker: CALL, assetClass: "option" as const, expiry: CALL_EXPIRY };
    const marked = vi.spyOn(engine, "markToMarket");
    const result = await buildEquityCurve(
      input({
        view: optionView(SESSIONS.map((session) => callPrice(session, "3.00"))),
        operations: [optionOperation],
        series: callFacts,
        corporateActions: new Map([[STOCK, [bonus]]]),
        fills: [fill(leg), fill({ ...leg, side: "sell", session: SESSIONS[2] ?? "" })],
      }),
    );
    expect(result).toMatchObject({ ok: true });
    const sent = marked.mock.calls.flatMap(([request]) => request.operations);
    expect(sent.filter((open) => open.legs.length === 0)).toEqual([]);
    marked.mockRestore();
  });

  it("refuses the session as unpriced when there is no fair value either", async () => {
    const result = await buildEquityCurve(
      input({
        view: optionView([]),
        operations: [optionOperation],
        series: callFacts,
        fills: [
          fill({
            ticker: CALL,
            assetClass: "option",
            expiry: CALL_EXPIRY,
            price: decimal("1.500000"),
            costsCentavos: 50,
          }),
        ],
      }),
    );
    expect(result).toEqual({ ok: false, reason: "unpriced", session: SESSIONS[1] });
  });
});
