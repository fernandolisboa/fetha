import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  decimalStringSchema,
  instantSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";
import { engine, type Leg, type MarketView, type Operation } from "@fetha/engine";

import { legInputs, overlayTypedPrices, type TypedPrice } from "./typed-prices";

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

  it("estimates each untyped option at the new spot with its last close's volatility", async () => {
    const spot: TypedPrice[] = [{ ticker: PETR4, price: decimal("39.2") }];
    const plain = await priced(view());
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
