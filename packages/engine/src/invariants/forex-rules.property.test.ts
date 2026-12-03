import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FOREX_PROVENANCE_BASE } from "../test/forex-support";
import type {
  DecimalString,
  ForexAccountCurrency,
  ForexSwapRates,
  ForexUnits,
  MinorUnits,
} from "@fetha/contracts";
import type {
  ForexOperation,
  ForexOperationPricing,
  MarkForexAccountInput,
  PriceForexOperationInput,
} from "../api";
import { conversionRatio, findConversionRoute } from "../internal/forex/conversion";
import { markForexAccount } from "../internal/forex/mark-forex-account";
import { marginRequired, notionalAmount, pipValueAmount } from "../internal/forex/position-math";
import { priceForexOperation } from "../internal/forex/price-forex-operation";

const AT = "2024-07-02T12:00:00.000Z";
const ratioOf = (numerator: Decimal) => ({ numerator, denominator: new Decimal(1) });
const decimal = (value: string): DecimalString => value as DecimalString;
const view = (quotes: { ticker: string; price: string }[] = []) => ({
  calendar: [],
  candles: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: quotes.map(({ ticker, price }) => ({
    ticker,
    asOf: "2024-07-02T10:00:00.000Z",
    bid: decimal(price),
    ask: decimal(price),
    last: null,
  })),
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
});

function priced(input: PriceForexOperationInput): ForexOperationPricing {
  const result = priceForexOperation(input, FOREX_PROVENANCE_BASE);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

// A five-decimal EUR/USD price, or a three-decimal USD/JPY one.
const eurusdArbitrary = fc.integer({ min: 50000, max: 200000 }).map((t) => (t / 1e5).toFixed(5));
const usdjpyArbitrary = fc.integer({ min: 80000, max: 200000 }).map((t) => (t / 1e3).toFixed(3));
const scenarioArbitrary = fc.oneof(
  eurusdArbitrary.map((entry) => ({ pair: "EURUSD", entry, quotes: [] })),
  usdjpyArbitrary.map((entry) => ({ pair: "USDJPY", entry, quotes: [] })),
  fc.tuple(usdjpyArbitrary, usdjpyArbitrary).map(([entry, usdjpy]) => ({
    pair: "EURJPY",
    entry,
    quotes: [{ ticker: "USDJPY", price: usdjpy }],
  })),
);
const unitsArbitrary = fc.integer({ min: 1, max: 1_000_000 });

describe("forex rules hold for every input (ADR-0088 section 6, #413 acceptance criteria)", () => {
  it("pip value is exactly linear in units at full precision", () => {
    fc.assert(
      fc.property(
        unitsArbitrary,
        fc.integer({ min: 2, max: 100 }),
        fc.constantFrom("0.0001", "0.01", "0.001"),
        fc.integer({ min: 1, max: 10_000_000 }).map((n) => new Decimal(n).div(1e6)),
        (units, k, pipSize, factor) => {
          const one = pipValueAmount(new Decimal(units), new Decimal(pipSize), ratioOf(factor));
          const many = pipValueAmount(
            new Decimal(units * k),
            new Decimal(pipSize),
            ratioOf(factor),
          );
          expect(many.equals(one.times(k))).toBe(true);
        },
      ),
    );
  });

  // Rounding once: |round(kx) - k round(x)| <= 1/2 + k/2 minor units.
  it("the public pip value is linear in units within the rounding of one figure", () => {
    fc.assert(
      fc.property(
        scenarioArbitrary,
        unitsArbitrary,
        fc.integer({ min: 2, max: 50 }),
        (s, units, k) => {
          const at = (u: number) =>
            priced({
              view: view(s.quotes),
              at: AT,
              account: { currency: "USD" },
              instrument: { pair: s.pair },
              side: "buy",
              size: { kind: "units", units: u as ForexUnits },
              entry: decimal(s.entry),
            }).pipValue.minorUnits;
          expect(Math.abs(at(units * k) - k * at(units))).toBeLessThanOrEqual((k + 1) / 2);
        },
      ),
    );
  });

  // ADR-0088 section 5: a conversion multiplies first and divides once, so a pair whose base is
  // the account currency is worth exactly its units, at any entry.
  it("the full-precision notional of a pair based on the account currency is exactly its units", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<[string, ForexAccountCurrency]>(
          ["USDJPY", "USD"],
          ["USDCAD", "USD"],
          ["USDCHF", "USD"],
          ["GBPUSD", "GBP"],
          ["EURUSD", "EUR"],
        ),
        fc.integer({ min: 1, max: 100_000_000 }),
        fc.integer({ min: 1, max: 99_999_999 }).map((ticks) => new Decimal(ticks).div(1e5)),
        ([pair, account], units, entry) => {
          const route = findConversionRoute(view(), pair, account, AT) ?? [];
          expect(route).toHaveLength(1);
          const notional = notionalAmount(new Decimal(units), entry, conversionRatio(route, entry));
          expect(notional.equals(units)).toBe(true);
        },
      ),
    );
  });

  // decimal.js rounds a quotient to 20 significant digits, so notional / L x L is notional to
  // that precision rather than to the last digit.
  it("margin x leverage = notional at full precision", () => {
    fc.assert(
      fc.property(
        unitsArbitrary,
        eurusdArbitrary,
        fc.integer({ min: 1, max: 500 }),
        (units, price, ratio) => {
          const notional = notionalAmount(
            new Decimal(units),
            new Decimal(price),
            ratioOf(new Decimal(1)),
          );
          const margin = marginRequired(notional, { kind: "leverage", ratio: new Decimal(ratio) });
          expect(margin.times(ratio).sub(notional).abs().lte(notional.times("1e-18"))).toBe(true);
        },
      ),
    );
  });

  // Rounding once: |round(N/L) L - round(N)| <= L/2 + 1/2 minor units.
  it("the public margin x leverage = notional within the rounding of each figure", () => {
    fc.assert(
      fc.property(
        scenarioArbitrary,
        unitsArbitrary,
        fc.integer({ min: 1, max: 500 }),
        (s, units, ratio) => {
          const pricing = priced({
            view: view(s.quotes),
            at: AT,
            account: { currency: "USD" },
            instrument: {
              pair: s.pair,
              margin: { kind: "leverage", ratio: decimal(String(ratio)) },
            },
            side: "buy",
            size: { kind: "units", units: units as ForexUnits },
            entry: decimal(s.entry),
          });
          expect(
            Math.abs(pricing.margin.required.minorUnits * ratio - pricing.notional.minorUnits),
          ).toBeLessThanOrEqual((ratio + 1) / 2);
        },
      ),
    );
  });

  it("a buy and a sell of the same size at the same prices have exactly opposite price P&L", () => {
    fc.assert(
      fc.property(
        scenarioArbitrary,
        usdjpyArbitrary,
        eurusdArbitrary,
        unitsArbitrary,
        (s, jpyMark, usdMark, units) => {
          const mark = s.pair === "EURUSD" ? usdMark : jpyMark;
          const input = (side: "buy" | "sell"): MarkForexAccountInput => ({
            view: view([...s.quotes, { ticker: s.pair, price: mark }]),
            at: AT,
            account: { currency: "USD" },
            cash: 0 as MinorUnits,
            operations: [
              {
                id: "x",
                instrument: { pair: s.pair },
                side,
                units: units as ForexUnits,
                entry: decimal(s.entry),
                openedAt: "2024-07-02T08:00:00.000Z",
              },
            ],
          });
          const buy = markForexAccount(input("buy"), FOREX_PROVENANCE_BASE);
          const sell = markForexAccount(input("sell"), FOREX_PROVENANCE_BASE);
          if (!buy.ok || !sell.ok) throw new Error("expected both marks to succeed");
          const buyPnl: number = buy.value.operations[0]?.pricePnl?.minorUnits ?? NaN;
          const sellPnl: number = sell.value.operations[0]?.pricePnl?.minorUnits ?? NaN;
          expect(Number.isSafeInteger(buyPnl)).toBe(true);
          expect(sellPnl).toBe(buyPnl === 0 ? 0 : -buyPnl);
        },
      ),
    );
  });

  it("a spread never turns a cost into a gain: its cost is never negative, risk never lower, reward never higher", () => {
    fc.assert(
      fc.property(
        scenarioArbitrary,
        unitsArbitrary,
        fc.integer({ min: 1, max: 300 }),
        fc.integer({ min: 1, max: 600 }),
        fc.integer({ min: 0, max: 100 }),
        fc.constantFrom("buy" as const, "sell" as const),
        (s, units, stopTicks, targetTicks, spreadTenths, side) => {
          const step = new Decimal(s.pair === "EURUSD" ? "0.00001" : "0.001");
          const sign = side === "buy" ? 1 : -1;
          const entry = new Decimal(s.entry);
          const input = (spreadPips?: string): PriceForexOperationInput => ({
            view: view(s.quotes),
            at: AT,
            account: { currency: "USD" },
            instrument: {
              pair: s.pair,
              ...(spreadPips ? { spreadPips: decimal(spreadPips) } : {}),
            },
            side,
            size: { kind: "units", units: units as ForexUnits },
            entry: decimal(s.entry),
            stop: decimal(entry.sub(step.times(sign * stopTicks)).toFixed()),
            target: decimal(entry.add(step.times(sign * targetTicks)).toFixed()),
          });
          const without = priced(input());
          const withSpread = priced(input((spreadTenths / 10).toFixed(1)));
          expect(withSpread.spread?.cost.minorUnits).toBeGreaterThanOrEqual(0);
          expect(withSpread.risk?.minorUnits).toBeGreaterThanOrEqual(
            without.risk?.minorUnits ?? NaN,
          );
          expect(withSpread.reward?.minorUnits).toBeLessThanOrEqual(
            without.reward?.minorUnits ?? NaN,
          );
        },
      ),
    );
  });

  it("a swap keeps its rate's sign and more nights never shrink it", () => {
    const nightsArbitrary = fc.tuple(
      ...Array.from({ length: 5 }, () => fc.integer({ min: 0, max: 6 })),
    );
    fc.assert(
      fc.property(
        fc.integer({ min: -500, max: 500 }),
        fc.constantFrom("annual_rate" as const, "pips_per_night" as const),
        fc.constantFrom("buy" as const, "sell" as const),
        unitsArbitrary,
        nightsArbitrary,
        fc.integer({ min: 0, max: 4 }),
        eurusdArbitrary,
        (rate, kind, side, units, nights, extraDay, price) => {
          const swap: ForexSwapRates = {
            kind,
            long: decimal((rate / 100).toFixed(2)),
            short: decimal((rate / 100).toFixed(2)),
          };
          const days = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;
          const schedule = (bump: number) =>
            Object.fromEntries(
              days.map((day, i) => [day, (nights[i] ?? 0) + (i === extraDay ? bump : 0)]),
            ) as Record<(typeof days)[number], number>;
          const amount = (bump: number) => {
            const operation: ForexOperation = {
              id: "x",
              instrument: { pair: "EURUSD", swap, rolloverNights: schedule(bump) },
              side,
              units: units as ForexUnits,
              entry: decimal(price),
              openedAt: "2024-07-01T00:00:00.000Z",
            };
            const result = markForexAccount(
              {
                view: {
                  ...view(),
                  quotes: [
                    {
                      ticker: "EURUSD",
                      asOf: "2024-06-28T10:00:00.000Z",
                      bid: decimal(price),
                      ask: decimal(price),
                      last: null,
                    },
                  ],
                },
                at: "2024-07-08T00:00:00.000Z",
                account: { currency: "USD" },
                cash: 0 as MinorUnits,
                operations: [operation],
              },
              FOREX_PROVENANCE_BASE,
            );
            if (!result.ok) throw new Error(JSON.stringify(result.error));
            return result.value.operations[0]?.swap?.amount?.minorUnits ?? NaN;
          };
          const fewer = amount(0);
          const more = amount(1);
          if (rate < 0) expect(fewer <= 0 && more <= 0).toBe(true);
          if (rate > 0) expect(fewer >= 0 && more >= 0).toBe(true);
          expect(Math.abs(more)).toBeGreaterThanOrEqual(Math.abs(fewer));
        },
      ),
    );
  });

  it("sizing never risks more than the stated fraction, in whole steps, and one more step would breach a bound", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("EURUSD", "USDJPY"),
        fc.integer({ min: 0, max: 1 }),
        fc.integer({ min: 1, max: 500 }),
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 1, max: 100 }).map((p) => (p / 1000).toFixed(3)),
        fc.integer({ min: 100_000, max: 1_000_000_000 }),
        fc.constantFrom(1, 100, 1000, 10000),
        fc.integer({ min: 1, max: 400 }),
        eurusdArbitrary,
        usdjpyArbitrary,
        (pair, sideIndex, stopTicks, spreadTenths, fraction, capital, step, leverage, eur, jpy) => {
          const side = sideIndex === 0 ? "buy" : "sell";
          const sign = side === "buy" ? 1 : -1;
          const entry = new Decimal(pair === "EURUSD" ? eur : jpy);
          const tick = new Decimal(pair === "EURUSD" ? "0.00001" : "0.001");
          const pip = new Decimal(pair === "EURUSD" ? "0.0001" : "0.01");
          const stop = entry.sub(tick.times(sign * stopTicks));
          const spread = new Decimal(spreadTenths).div(10).times(pip);
          const result = priceForexOperation(
            {
              view: view(),
              at: AT,
              account: { currency: "USD" },
              instrument: {
                pair,
                minimumTradeSize: step as ForexUnits,
                margin: { kind: "leverage", ratio: decimal(String(leverage)) },
                spreadPips: decimal((spreadTenths / 10).toFixed(1)),
              },
              side,
              size: {
                kind: "fixed_risk",
                fraction: decimal(fraction),
                capital: capital as MinorUnits,
              },
              entry: decimal(entry.toFixed()),
              stop: decimal(stop.toFixed()),
            },
            FOREX_PROVENANCE_BASE,
          );
          if (!result.ok) {
            expect([
              { code: "unsizeable", reason: "unaffordable_budget" },
              {
                code: "invalid_input",
                path: "size",
                message: "the sized operation exceeds 100,000,000 units",
              },
            ]).toContainEqual(result.error);
            return;
          }
          const pricing = result.value;
          const units = new Decimal(pricing.units);
          const budgetMinor = new Decimal(capital).times(fraction);
          expect(new Decimal(pricing.risk?.minorUnits ?? NaN).lte(budgetMinor.round())).toBe(true);
          expect(pricing.units % step).toBe(0);
          // USD/JPY in a USD account converts the risk at the stop and the margin at the entry.
          const riskFactor = pair === "EURUSD" ? new Decimal(1) : new Decimal(1).div(stop);
          const marginFactor = pair === "EURUSD" ? new Decimal(1) : new Decimal(1).div(entry);
          const lossPerUnit = entry.sub(stop).abs().add(spread).times(riskFactor).times(100);
          const marginPerUnit = entry.times(marginFactor).div(leverage).times(100);
          expect(lossPerUnit.times(units).lte(budgetMinor)).toBe(true);
          const next = units.add(step);
          expect(
            lossPerUnit.times(next).gt(budgetMinor) || marginPerUnit.times(next).gt(capital),
          ).toBe(true);
        },
      ),
    );
  });
});
