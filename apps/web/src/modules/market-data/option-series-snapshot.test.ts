import { describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import {
  decimalStringSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
  type DecimalString,
  type OptionRight,
} from "@fetha/contracts";
import { engine } from "@fetha/engine";

import {
  assembleOptionSeriesHistoryView,
  type OptionSeriesHistoryRows,
} from "./option-series-history";
import {
  computeOptionSeriesSnapshot,
  type OptionSeriesSnapshotInput,
  type ValuationGap,
} from "./option-series-snapshot";

const TICKER = tickerSchema.parse("PETRC400");
const UNDERLYING = tickerSchema.parse("PETR4");
const EXPIRY = sessionDateSchema.parse("2026-03-20");
const CALENDAR_DATES = [
  "2026-03-02",
  "2026-03-03",
  "2026-03-04",
  "2026-03-05",
  "2026-03-06",
  "2026-03-09",
  "2026-03-10",
  "2026-03-11",
  "2026-03-12",
  "2026-03-13",
  "2026-03-16",
  "2026-03-17",
  "2026-03-18",
  "2026-03-19",
  "2026-03-20",
];
const PREVIOUS = "2026-03-03";
const LAST = "2026-03-04";
const NOW = new Date("2026-03-04T22:00:00.000Z");
const SIGMA = "0.300000";
const SPOT = "41.000000";

const decimal = (value: string): DecimalString => decimalStringSchema.parse(value);
const closeOf = (session: string): Date => new Date(`${session}T20:00:00.000Z`);

interface Scenario {
  right?: OptionRight;
  strike?: string;
  spot?: string;
  close?: string;
  previousClose?: string;
}

function rows({
  right = "call",
  strike = "40.00000000",
  spot = SPOT,
  close = "2.000000",
  previousClose = "1.500000",
}: Scenario = {}): OptionSeriesHistoryRows {
  const price = (session: string, value: string) => ({
    ticker: TICKER,
    session,
    asOf: closeOf(session),
    right,
    strike,
    expiry: EXPIRY,
    average: value,
    close: value,
    factor: "1.000000",
    trades: 10,
    tradedQuantity: 1000,
  });
  return {
    epochs: [
      {
        ticker: TICKER,
        underlying: UNDERLYING,
        right,
        strike,
        expiry: EXPIRY,
        style: "european",
        asOf: closeOf("2026-02-27"),
        priceFactor: "1",
        settlementStyle: "physical",
      },
    ],
    prices: [price(LAST, close), price(PREVIOUS, previousClose)],
    candles: [PREVIOUS, LAST].map((session) => ({
      ticker: UNDERLYING,
      session: sessionDateSchema.parse(session),
      asOf: closeOf(session),
      open: decimal(spot),
      high: decimal(spot),
      low: decimal(spot),
      close: decimal(spot),
      tradedQuantity: 100000,
    })),
    calendar: CALENDAR_DATES.map((date) => ({
      date,
      open: new Date(`${date}T13:00:00.000Z`),
      close: closeOf(date),
    })),
    macro: [
      {
        series: "cdi",
        date: "2026-02-27",
        asOf: new Date("2026-03-02T13:00:00.000Z"),
        annualRate: "0.14150000",
      },
    ],
    corporateActions: [],
  };
}

// The engine's own fair value, the reference every figure below is checked against.
async function fairValue(
  scenario: Scenario,
  volatility = SIGMA,
  session = LAST,
): Promise<DecimalString> {
  const base = rows(scenario);
  const view = assembleOptionSeriesHistoryView(base);
  const at = view.calendar.find((day) => day.date === session)?.close;
  if (!at) throw new Error("session missing");
  const priced = await engine.priceOperation({
    view,
    at,
    legs: [
      {
        role: scenario.right ?? "call",
        side: "buy",
        ticker: TICKER,
        quantity: quantitySchema.parse(1),
        volatility: decimal(volatility),
      },
    ],
  });
  const value = priced.ok ? priced.value.legs[0]?.fairValue : null;
  if (!value) throw new Error("could not price");
  return value;
}

function input(
  historyRows: OptionSeriesHistoryRows,
  overrides: Partial<OptionSeriesSnapshotInput> & Scenario = {},
): OptionSeriesSnapshotInput {
  const { right = "call", strike = "40.00000000", spot = SPOT, ...rest } = overrides;
  return {
    target: {
      ticker: TICKER,
      underlying: UNDERLYING,
      right,
      expiry: EXPIRY,
      strike: decimal(strike),
    },
    rows: historyRows,
    underlying: { session: sessionDateSchema.parse(LAST), close: decimal(spot) },
    now: NOW,
    ...rest,
  };
}

async function solved(scenario: Scenario) {
  const close = await fairValue(scenario);
  const snapshot = await computeOptionSeriesSnapshot(input(rows({ ...scenario, close }), scenario));
  if (snapshot.valuation.kind !== "solved") {
    throw new Error(`unsolved: ${snapshot.valuation.reason}`);
  }
  return { snapshot, valuation: snapshot.valuation, close };
}

const minus = (a: string, b: string): number => new Decimal(a).minus(b).toNumber();

describe("computeOptionSeriesSnapshot", () => {
  it.each(["call", "put"] as const)(
    "solves a %s's volatility and greeks in the engine's own units",
    async (right) => {
      // Spot and strike a hundred times a share's, so fair values rounded to cents still
      // resolve the differences checked here.
      const scale = { right, strike: "4000.00000000", spot: "4100.000000" };
      const { valuation, close } = await solved(scale);

      expect(Number(valuation.impliedVolatility)).toBeCloseTo(0.3, 4);
      // Vega is per volatility point, not per 1.00 of volatility.
      expect(Number(valuation.vega)).toBeCloseTo(
        minus(await fairValue(scale, "0.310000"), close),
        1,
      );
      // Theta is per session: what one session less takes off, spot unchanged.
      const nextSession = minus(await fairValue(scale, SIGMA, "2026-03-05"), close);
      expect(Number(valuation.theta) / nextSession).toBeGreaterThan(0.9);
      expect(Number(valuation.theta) / nextSession).toBeLessThan(1.1);
      const up = await fairValue({ ...scale, spot: "4101.000000" });
      const down = await fairValue({ ...scale, spot: "4099.000000" });
      expect(Number(valuation.delta)).toBeCloseTo(minus(up, down) / 2, 2);
      expect(Math.sign(Number(valuation.delta))).toBe(right === "call" ? 1 : -1);
      expect(Number(valuation.gamma)).toBeGreaterThan(0);
    },
  );

  it("anchors the price and its change on the last two sessions with a close", async () => {
    const snapshot = await computeOptionSeriesSnapshot(input(rows()));

    expect(snapshot.price).toEqual({ session: LAST, close: "2.000000" });
    expect(snapshot.change).toEqual({
      amount: "0.500000",
      fraction: "0.333333",
      since: PREVIOUS,
    });
    expect(snapshot.sessionsToExpiry).toBe(12);
    expect(snapshot.expired).toBe(false);
    expect(snapshot.priceBehindUnderlying).toBe(false);
  });

  it("shows no change across a corporate action between the two closes", async () => {
    const snapshot = await computeOptionSeriesSnapshot(
      input({
        ...rows(),
        corporateActions: [
          {
            ticker: UNDERLYING,
            exDate: sessionDateSchema.parse(LAST),
            asOf: closeOf(PREVIOUS),
            factor: decimal("0.500000"),
            recordedAt: closeOf(PREVIOUS),
          },
        ],
      }),
    );

    expect(snapshot.change).toBeNull();
    expect(snapshot.price?.close).toBe("2.000000");
  });

  it.each([
    ["call", "38.00000000", "in"],
    ["call", "41.20000000", "at"],
    ["call", "44.00000000", "out"],
    ["put", "44.00000000", "in"],
    ["put", "41.20000000", "at"],
    ["put", "38.00000000", "out"],
  ] as const)("reads a %s with strike %s as %s the money", async (right, strike, status) => {
    const snapshot = await computeOptionSeriesSnapshot(
      input(rows({ right, strike }), { right, strike }),
    );

    expect(snapshot.moneyness?.status).toBe(status);
  });

  it("flags a price older than the underlying's newest close", async () => {
    const snapshot = await computeOptionSeriesSnapshot(
      input(rows(), {
        underlying: { session: sessionDateSchema.parse("2026-03-05"), close: decimal(SPOT) },
        now: new Date("2026-03-05T22:00:00.000Z"),
      }),
    );

    expect(snapshot.priceBehindUnderlying).toBe(true);
    expect(snapshot.sessionsToExpiry).toBe(11);
  });

  it("withholds the moneyness when the underlying's close trails the calendar", async () => {
    const snapshot = await computeOptionSeriesSnapshot(
      input(rows(), { now: new Date("2026-03-06T22:00:00.000Z") }),
    );

    expect(snapshot.moneyness).toBeNull();
  });

  it.each([
    ["after the close, before the night's ingestion", "2026-03-05T22:00:00.000Z", 11],
    ["on the eve of expiry after the close", "2026-03-19T22:00:00.000Z", 1],
    ["after a night the ingestion missed", "2026-03-09T12:00:00.000Z", 10],
  ])("counts the sessions still to close from now: %s", async (_, now, count) => {
    const snapshot = await computeOptionSeriesSnapshot(input(rows(), { now: new Date(now) }));

    expect(snapshot.sessionsToExpiry).toBe(count);
    expect(snapshot.expiresToday).toBe(false);
  });

  it("says a series expires today on the morning of its expiry", async () => {
    const snapshot = await computeOptionSeriesSnapshot(
      input(rows(), { now: new Date(`${EXPIRY}T12:00:00.000Z`) }),
    );

    expect(snapshot).toMatchObject({ expired: false, expiresToday: true, sessionsToExpiry: 1 });
  });

  it("ignores a factor-1 corporate action when comparing the close to the strike", async () => {
    const action = {
      ticker: UNDERLYING,
      exDate: sessionDateSchema.parse("2026-03-05"),
      asOf: closeOf(PREVIOUS),
      factor: decimal("1.000000"),
      recordedAt: closeOf(PREVIOUS),
    };
    const snapshot = await computeOptionSeriesSnapshot(
      input(
        { ...rows(), corporateActions: [action] },
        { now: new Date("2026-03-05T22:00:00.000Z") },
      ),
    );

    expect(snapshot.moneyness?.status).toBe("in");
  });

  it("withholds the moneyness when the strike is on another scale than the close", async () => {
    const snapshot = await computeOptionSeriesSnapshot(
      input({ ...rows(), epochs: rows().epochs.map((epoch) => ({ ...epoch, strike: "38" })) }),
    );

    expect(snapshot.valuation).toEqual({ kind: "unavailable", reason: "strike_unadjusted" });
    expect(snapshot.moneyness).toBeNull();
  });

  it("says an expired series expired, with no greeks, sessions or moneyness", async () => {
    const snapshot = await computeOptionSeriesSnapshot(input(rows(), { now: closeOf(EXPIRY) }));

    expect(snapshot).toMatchObject({
      expired: true,
      sessionsToExpiry: null,
      moneyness: null,
      valuation: { kind: "unavailable", reason: "expired" },
    });
    expect(snapshot.price?.close).toBe("2.000000");
  });

  const gaps: [ValuationGap, OptionSeriesHistoryRows][] = [
    ["no_trades", { ...rows(), prices: [] }],
    ["no_underlying_close", { ...rows(), candles: rows().candles.slice(0, 1) }],
    ["rate_defaulted", { ...rows(), macro: [] }],
    [
      "strike_unadjusted",
      { ...rows(), epochs: rows().epochs.map((epoch) => ({ ...epoch, strike: "38.00000000" })) },
    ],
    // A restated last row visible only after the session's close leaves the older trade.
    [
      "stale",
      {
        ...rows(),
        prices: rows().prices.map((price) =>
          price.session === LAST ? { ...price, asOf: closeOf("2026-03-05") } : price,
        ),
      },
    ],
    // A deep in-the-money call quoted under its own intrinsic value.
    ["not_converged", rows({ close: "0.010000", spot: "60.000000" })],
    ["unpriced", { ...rows(), epochs: [] }],
  ];

  it.each(gaps)("says %s rather than approximating", async (reason, historyRows) => {
    const snapshot = await computeOptionSeriesSnapshot(input(historyRows));

    expect(snapshot.valuation).toEqual({ kind: "unavailable", reason });
  });

  it("still shows price, moneyness and sessions when the greeks cannot be solved", async () => {
    const snapshot = await computeOptionSeriesSnapshot(input({ ...rows(), macro: [] }));

    expect(snapshot.price?.close).toBe("2.000000");
    expect(snapshot.moneyness?.status).toBe("in");
    expect(snapshot.sessionsToExpiry).toBe(12);
  });
});
