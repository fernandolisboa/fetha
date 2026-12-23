import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import {
  decimalStringSchema,
  instantSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";
import { engine, type Leg, type MarketView, type Operation } from "@fetha/engine";

import { legInputs, overlayTypedPrices, sessionOf, type TypedPrice } from "./typed-prices";

const decimal = (value: string) => decimalStringSchema.parse(value);
const day = (value: string) => sessionDateSchema.parse(value);
const PETR4 = tickerSchema.parse("PETR4");
const CALL = tickerSchema.parse("PETRA40");
const PUT = tickerSchema.parse("PETRM36");
const EXPIRY = day("2026-01-16");
const at = instantSchema.parse("2026-01-06T15:00:00.000Z");
const atClose = (session: string) => instantSchema.parse(`${session}T21:00:00.000Z`);
const calendar = [
  "2026-01-02",
  "2026-01-05",
  "2026-01-06",
  "2026-01-07",
  "2026-01-08",
  "2026-01-09",
  "2026-01-12",
  "2026-01-13",
  "2026-01-14",
  "2026-01-15",
  "2026-01-16",
].map((date) => ({
  date: day(date),
  open: instantSchema.parse(`${date}T13:00:00.000Z`),
  close: atClose(date),
}));

function view(optionSessions: { call?: string; put?: string } = {}): MarketView {
  const series = (ticker: typeof CALL, right: "call" | "put", strike: string) => ({
    ticker,
    underlying: PETR4,
    right,
    strike: decimal(strike),
    expiry: EXPIRY,
    style: "european" as const,
    asOf: atClose("2026-01-02"),
  });
  const price = (ticker: typeof CALL, session: string, close: string) => ({
    ticker,
    session: day(session),
    asOf: atClose(session),
    average: decimal(close),
    close: decimal(close),
    trades: 5,
    tradedQuantity: 500,
  });
  return {
    calendar,
    candles: [
      {
        ticker: PETR4,
        timeframe: "D1",
        session: day("2026-01-05"),
        asOf: atClose("2026-01-05"),
        open: decimal("38"),
        high: decimal("38"),
        low: decimal("38"),
        close: decimal("38"),
        tradedQuantity: 1000,
      },
    ],
    corporateActions: [],
    optionSeries: [series(CALL, "call", "40"), series(PUT, "put", "36")],
    optionPrices: [
      price(CALL, optionSessions.call ?? "2026-01-05", "0.8"),
      price(PUT, optionSessions.put ?? "2026-01-05", "0.5"),
    ],
    quotes: [],
    macro: [
      {
        series: "cdi",
        date: day("2026-01-02"),
        asOf: atClose("2026-01-02"),
        annualRate: decimal("0.1"),
      },
    ],
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

const hundred = quantitySchema.parse(100);
const LEGS: [Leg, ...Leg[]] = [
  { role: "stock", side: "buy", ticker: PETR4, quantity: hundred },
  { role: "call", side: "sell", ticker: CALL, quantity: hundred },
  { role: "put", side: "buy", ticker: PUT, quantity: hundred },
];

function quoted(base: MarketView, prices: readonly TypedPrice[]): MarketView {
  return {
    ...base,
    quotes: prices.map(({ ticker, price }) => ({
      ticker,
      asOf: at,
      last: price,
      bid: null,
      ask: null,
    })),
  };
}

async function overlay(typed: TypedPrice[], base = view()) {
  const result = await overlayTypedPrices(base, at, PETR4, LEGS, typed);
  if (result.status !== "ok") throw new Error(result.status);
  return result;
}

async function priced(market: MarketView, volatilities = new Map<typeof CALL, never>()) {
  const result = await engine.priceOperation({
    view: market,
    at,
    legs: legInputs(LEGS, volatilities),
  });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const TYPED_ALL: TypedPrice[] = [
  { ticker: PETR4, price: decimal("39.2") },
  { ticker: CALL, price: decimal("1.15") },
  { ticker: PUT, price: decimal("0.3") },
];

const OPERATION: Operation = {
  id: "operation",
  underlying: PETR4,
  legs: LEGS.map((leg) => ({ ...leg, entryPrice: decimal("1") })),
  expiry: EXPIRY,
  openedAt: day("2026-01-02"),
  strategyVersionId: null,
  rolledFrom: null,
};

describe("overlayTypedPrices", () => {
  it("prices typed quotes exactly as the engine does, via priceOperation and markToMarket", async () => {
    const result = await overlay(TYPED_ALL);
    const direct = quoted(view(), TYPED_ALL);

    expect(await priced(result.view, result.volatilities as never)).toEqual(await priced(direct));
    const mark = (market: MarketView) =>
      engine.markToMarket({
        view: market,
        at,
        positions: [],
        operations: [OPERATION],
        cash: 0 as never,
      });
    expect(await mark(result.view)).toEqual(await mark(direct));
  });

  it("does not touch the view it was given", async () => {
    const base = view();
    const before = structuredClone(base);

    await overlay(TYPED_ALL, base);

    expect(base).toEqual(before);
  });

  it("lists the underlying first with the plain view's close and session behind each price", async () => {
    const result = await overlay(TYPED_ALL, view({ put: "2026-01-02" }));

    expect(result.prices).toEqual([
      {
        ticker: PETR4,
        price: "39.2",
        origin: "typed",
        close: { price: "38", session: "2026-01-05" },
      },
      {
        ticker: CALL,
        price: "1.15",
        origin: "typed",
        close: { price: "0.8", session: "2026-01-05" },
      },
      {
        ticker: PUT,
        price: "0.3",
        origin: "typed",
        close: { price: "0.5", session: "2026-01-02" },
      },
    ]);
    expect(result.comparable).toBe(true);
  });

  it("estimates each untyped option with the volatility its close implied at that close", async () => {
    const spot: TypedPrice[] = [{ ticker: PETR4, price: decimal("39.2") }];
    // Spot and options closed on 05/01; publication at that instant keeps every row visible.
    const atReference = await engine.priceOperation({
      view: view(),
      at: atClose("2026-01-05"),
      legs: legInputs(LEGS, new Map()),
    });
    if (!atReference.ok) throw new Error(atReference.error.code);
    const plain = atReference.value;
    const volatilities = new Map(
      plain.legs.flatMap((leg) =>
        leg.impliedVolatility ? [[leg.leg.ticker, leg.impliedVolatility] as const] : [],
      ),
    );
    const moved = await priced(quoted(view(), spot), volatilities as never);
    const fair = new Map(moved.legs.map((leg) => [leg.leg.ticker, leg.fairValue]));

    const result = await overlay(spot);

    expect(result.volatilities).toEqual(volatilities);
    expect(result.prices.slice(1)).toEqual([
      expect.objectContaining({ ticker: CALL, price: fair.get(CALL), origin: "estimated" }),
      expect.objectContaining({ ticker: PUT, price: fair.get(PUT), origin: "estimated" }),
    ]);
    const final = await priced(result.view, result.volatilities as never);
    expect(final.legs.map((leg) => leg.volatilitySource)).toEqual([null, "given", "given"]);
    expect(final.legs.map((leg) => [leg.price, leg.fairValue]).slice(1)).toEqual([
      [fair.get(CALL), fair.get(CALL)],
      [fair.get(PUT), fair.get(PUT)],
    ]);
  });

  it("estimates only the option left out", async () => {
    const result = await overlay([
      { ticker: PETR4, price: decimal("39.2") },
      { ticker: CALL, price: decimal("1.15") },
    ]);

    expect(result.prices.map((price) => price.origin)).toEqual(["typed", "typed", "estimated"]);
    expect([...result.volatilities.keys()]).toEqual([PUT]);
  });

  it.each([
    ["one option of an operation with shares", LEGS, [CALL]],
    ["every option of an operation with shares", LEGS, [CALL, PUT]],
    ["one option of a covered call", [LEGS[0], LEGS[1]], [CALL]],
    ["one option of a spread", [LEGS[1], LEGS[2]], [CALL]],
  ] as [string, [Leg, ...Leg[]], (typeof CALL)[]][])(
    "asks for the other prices when %s was typed without the underlying",
    async (_name, legs, tickers) => {
      const typed = tickers.map((ticker) => ({ ticker, price: decimal("1.15") }));

      expect(await overlayTypedPrices(view(), at, PETR4, legs, typed)).toEqual({
        status: "other_prices_needed",
      });
    },
  );

  it.each([
    ["a single option", [LEGS[1]], [CALL]],
    ["every leg of a spread", [LEGS[1], LEGS[2]], [CALL, PUT]],
  ] as [string, [Leg, ...Leg[]], (typeof CALL)[]][])(
    "keeps the spot's close and marks %s typed alone as not comparable",
    async (_name, legs, tickers) => {
      const typed = tickers.map((ticker) => ({ ticker, price: decimal("1.15") }));

      const result = await overlayTypedPrices(view(), at, PETR4, legs, typed);

      if (result.status !== "ok") throw new Error(result.status);
      expect(result.prices[0]).toMatchObject({ origin: "close", price: "38" });
      expect(result.prices.slice(1).map((price) => price.origin)).toEqual(
        tickers.map(() => "typed"),
      );
      expect(result.volatilities.size).toBe(0);
      expect(result.comparable).toBe(false);
    },
  );

  it("asks for the option's price when an untyped one has no volatility of the spot's session", async () => {
    const result = await overlayTypedPrices(view({ put: "2026-01-02" }), at, PETR4, LEGS, [
      { ticker: PETR4, price: decimal("39.2") },
    ]);

    expect(result).toEqual({ status: "option_price_needed" });
  });

  it("asks for the option's price when an untyped one never traded", async () => {
    const base = view();
    const result = await overlayTypedPrices(
      { ...base, optionPrices: base.optionPrices.filter((price) => price.ticker !== PUT) },
      at,
      PETR4,
      LEGS,
      [{ ticker: PETR4, price: decimal("39.2") }],
    );

    expect(result).toEqual({ status: "option_price_needed" });
  });

  // One call K40 that closed at 0,40 or 1,00 with the share at 40, no rates: the reference
  // figures are Black-Scholes by hand, ATM price = S (2 N(σ√T / 2) - 1), T in sessions / 252.
  function callView(session: string, close: string): MarketView {
    const base = view();
    const candle = base.candles[0];
    const option = base.optionPrices[0];
    if (!candle || !option) throw new Error("test setup");
    return {
      ...base,
      candles: [
        {
          ...candle,
          session: day(session),
          asOf: atClose(session),
          open: decimal("40"),
          high: decimal("40"),
          low: decimal("40"),
          close: decimal("40"),
        },
      ],
      optionPrices: [
        {
          ...option,
          session: day(session),
          asOf: atClose(session),
          average: decimal(close),
          close: decimal(close),
        },
      ],
      macro: [],
    };
  }

  async function estimateCall(market: MarketView, when: string) {
    const result = await overlayTypedPrices(
      market,
      instantSchema.parse(when),
      PETR4,
      [LEGS[1] ?? LEGS[0]],
      [{ ticker: PETR4, price: decimal("40") }],
    );
    if (result.status !== "ok") throw new Error(result.status);
    return {
      price: Number(result.prices[1]?.price),
      volatility: Number(result.volatilities.get(CALL)),
    };
  }

  it("decays the estimate on the expiry session", async () => {
    // Closed one session before expiry (T = 1/252); now three quarters into the last one.
    const estimate = await estimateCall(callView("2026-01-15", "0.4"), "2026-01-16T19:00:00.000Z");

    expect(estimate.volatility).toBeCloseTo(0.3979, 3);
    expect(estimate.price).toBe(0.2);
  });

  it("decays the estimate below the close with the spot unchanged, mid-life", async () => {
    // Nine sessions at the close (T = 9/252); half a session later, 8.5/252.
    const estimate = await estimateCall(callView("2026-01-05", "1"), "2026-01-06T17:00:00.000Z");

    expect(estimate.volatility).toBeCloseTo(0.3317, 3);
    expect(estimate.price).toBe(0.97);
    expect(estimate.price).toBeLessThan(1);
  });

  // With CDI at 15% a.a. (continuous r = ln 1,15), published at the open after its own session, as
  // Bacen's is. Each figure is Black-Scholes by hand: σ solved from the close, repriced later.
  function withCdi(session: string, close: string, publishedOn: string): MarketView {
    const put = tickerSchema.parse("PETRM40");
    const base = callView(session, close);
    const [option] = base.optionPrices;
    const [series] = base.optionSeries;
    if (!option || !series) throw new Error("test setup");
    return {
      ...base,
      optionSeries: [series, { ...series, ticker: put, right: "put" }],
      optionPrices: [option, { ...option, ticker: put }],
      macro: [
        {
          series: "cdi",
          date: day(session),
          asOf: instantSchema.parse(`${publishedOn}T13:00:00.000Z`),
          annualRate: decimal("0.15"),
        },
      ],
    };
  }

  it.each([
    ["call", "PETRA40", "1", "2026-01-05", "2026-01-06", "17:00", 0.2982, 0.97],
    ["put", "PETRM40", "0.8", "2026-01-05", "2026-01-06", "17:00", 0.2979, 0.78],
    [
      "call on the expiry session",
      "PETRA40",
      "0.4",
      "2026-01-15",
      "2026-01-16",
      "19:00",
      0.3869,
      0.2,
    ],
    [
      "put on the expiry session",
      "PETRM40",
      "0.4",
      "2026-01-15",
      "2026-01-16",
      "19:00",
      0.409,
      0.2,
    ],
  ])(
    "solves a %s's volatility at the close with the rate it is repriced at",
    async (_name, ticker, close, session, today, time, volatility, price) => {
      const option = tickerSchema.parse(ticker);
      const solving = vi.spyOn(engine, "priceOperation");

      const result = await overlayTypedPrices(
        withCdi(session, close, today),
        instantSchema.parse(`${today}T${time}:00.000Z`),
        PETR4,
        [
          {
            role: ticker === "PETRA40" ? "call" : "put",
            side: "buy",
            ticker: option,
            quantity: hundred,
          },
        ],
        [{ ticker: PETR4, price: decimal("40") }],
      );
      const solved = await Promise.all(
        solving.mock.calls.flatMap(([input], index) =>
          input.at === atClose(session) ? [solving.mock.results[index]?.value as unknown] : [],
        ),
      );
      solving.mockRestore();

      if (result.status !== "ok") throw new Error(result.status);
      expect(Number(result.volatilities.get(option))).toBeCloseTo(volatility, 3);
      expect(Number(result.prices[1]?.price)).toBe(price);
      expect(solved).toHaveLength(1);
      expect(JSON.stringify(solved)).not.toContain("risk_free_rate_defaulted");
    },
  );

  it("estimates a series whose listing record was published after the close", async () => {
    const market = callView("2026-01-05", "1");
    const late = market.optionSeries.map((series) => ({
      ...series,
      asOf: instantSchema.parse("2026-01-06T11:00:00.000Z"),
    }));

    const estimate = await estimateCall(
      { ...market, optionSeries: late },
      "2026-01-06T17:00:00.000Z",
    );

    expect(estimate.price).toBe(0.97);
  });

  it("asks for the option's price when an ex-date came after the reference close", async () => {
    const result = await overlayTypedPrices(
      {
        ...view(),
        corporateActions: [
          {
            ticker: PETR4,
            exDate: day("2026-01-06"),
            asOf: instantSchema.parse("2026-01-06T13:00:00.000Z"),
            factor: decimal("0.5"),
          },
        ],
      },
      at,
      PETR4,
      LEGS,
      [{ ticker: PETR4, price: decimal("19.6") }],
    );

    expect(result).toEqual({ status: "option_price_needed" });
  });

  it("asks for the option's price when the close's strike is not the one priced now", async () => {
    // Split 2:1 ex-dated on the reference session, the series still listed at 36.
    const base = view();
    const candle = base.candles[0];
    if (!candle) throw new Error("test setup");
    const half = decimal("19");

    const result = await overlayTypedPrices(
      {
        ...base,
        candles: [{ ...candle, open: half, high: half, low: half, close: half }],
        corporateActions: [
          {
            ticker: PETR4,
            exDate: day("2026-01-05"),
            asOf: instantSchema.parse("2026-01-05T13:00:00.000Z"),
            factor: decimal("0.5"),
          },
        ],
      },
      at,
      PETR4,
      [LEGS[2] ?? LEGS[0]],
      [{ ticker: PETR4, price: half }],
    );

    expect(result).toEqual({ status: "option_price_needed" });
  });

  it("names the same session the engine calls fresh, on both sides of each open", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("2026-01-06", "2026-01-07", "2026-01-12"),
        fc.oneof(fc.constantFrom(-1, 0, 1), fc.integer({ min: -36_000_000, max: 36_000_000 })),
        async (date, offset) => {
          const when = instantSchema.parse(
            new Date(Date.parse(`${date}T13:00:00.000Z`) + offset).toISOString(),
          );
          const result = await engine.priceOperation({
            view: view(),
            at: when,
            legs: legInputs([LEGS[0]], new Map()),
          });
          if (!result.ok) throw new Error(result.error.code);

          expect(result.value.legs[0]?.stale === null).toBe(
            sessionOf(view(), when) === "2026-01-05",
          );
        },
      ),
    );
  });

  it("any typed spot moves the stock leg and the spot together", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 3000, max: 4600 }), async (cents) => {
        const price = decimal((cents / 100).toFixed(2));
        const result = await overlay([{ ticker: PETR4, price }]);
        const final = await priced(result.view, result.volatilities as never);

        expect(Number(final.spot)).toBe(cents / 100);
        expect(final.legs[0]?.price).toBe(price);
        expect(final.legs[0]?.stale).toBeNull();
      }),
      { numRuns: 20 },
    );
  });
});
