import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";
import type { Candle, CorporateActionFactor, MacroPoint, MarketView } from "@fetha/engine";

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
    ...overrides,
  };
}

describe("buildEquityCurve (docs/adr/0091 'The equity curve')", () => {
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
    expect(result.curve.noProventos).toBe(true);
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

describe("no look-ahead (docs/adr/0091 'Point in time')", () => {
  const curveSessions = view([]).calendar.slice(1, 5);
  const marksWith = async (factors: CorporateActionFactor[]) => {
    const result = await buildEquityCurve(
      input({
        view: view(["30", "31", "15.5", "15.6", "15.7"], factors),
        sessions: curveSessions,
        corporateActions: new Map([[STOCK, factors]]),
        fills: [fill({})],
      }),
    );
    if (!result.ok) throw new Error("curve refused");
    return new Map(result.curve.points.map((point) => [point.session, point.equity]));
  };

  it("a factor visible only after s never changes the mark at s; one visible at or before s does", async () => {
    const baseline = await marksWith([]);
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 2, max: 4 }),
        fc.integer({ min: 0, max: 4 }),
        fc.constantFrom("0.5", "0.25", "2"),
        async (exIndex, asOfIndex, value) => {
          const exDate = SESSIONS[exIndex] ?? "";
          const asOfSession = SESSIONS[Math.max(exIndex, asOfIndex)] ?? "";
          const marks = await marksWith([factor(exDate, value, openOf(asOfSession))]);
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
