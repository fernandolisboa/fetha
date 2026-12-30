import { describe, expect, it } from "vitest";
import { sessionDateSchema, tickerSchema } from "@fetha/contracts";

import { holdingKey } from "./bookkeeping";
import { legSeriesOf, operationLegViews } from "./operation-legs";
import type { SeriesByHolding, SeriesFacts } from "./operation-plan";
import type { OperationRow } from "./portfolio-service";

const series = { PETRJ300: { right: "call", strike: "30.00", expiry: "2026-10-16" } };
const state = {
  legs: [{ role: "call", side: "buy", ticker: "PETRJ300", quantity: 100, entryPrice: "2.000000" }],
};

function row(overrides: Record<string, unknown>): OperationRow {
  const merged = { state, legSeries: series, valuation: null, ...overrides };
  return {
    currentLegs: (merged.state as { legs?: unknown[] } | null)?.legs ?? [],
    ...merged,
  } as unknown as OperationRow;
}

describe("operationLegViews", () => {
  it("has no legs for an operation that holds nothing", () => {
    expect(operationLegViews(row({ state: null }))).toEqual([]);
  });

  it("shows the recorded leg with no market figures when the operation is not priced", () => {
    expect(operationLegViews(row({}))).toEqual([
      {
        ticker: "PETRJ300",
        side: "buy",
        role: "call",
        quantity: 100,
        strike: "30.00",
        expiry: "2026-10-16",
        entryPrice: "2.000000",
        price: null,
        stale: null,
        fairValue: null,
        delta: null,
        impliedVolatility: null,
      },
    ]);
  });

  it("takes the quantity from today's legs and the market figures from the priced leg", () => {
    const valuation = {
      pricing: {
        legs: [
          {
            leg: { ticker: "PETRJ300", quantity: 200 },
            price: "3.10",
            stale: { session: "2026-09-30" },
            fairValue: "3.05",
            greeks: { delta: "0.6000" },
            impliedVolatility: "0.35",
            notes: [],
          },
        ],
      },
    };
    const currentLegs = [{ ...state.legs[0], quantity: 200, entryPrice: "1.000000" }];
    expect(operationLegViews(row({ valuation, currentLegs }))[0]).toMatchObject({
      quantity: 200,
      price: "3.10",
      stale: { session: "2026-09-30" },
      fairValue: "3.05",
      delta: "0.6000",
      impliedVolatility: "0.35",
      entryPrice: "1.000000",
    });
  });

  it("shows no strike when the engine derived one the series does not list yet", () => {
    const valuation = {
      pricing: {
        legs: [
          {
            leg: { ticker: "PETRJ300", quantity: 100 },
            notes: [{ code: "option_strike_derived_across_corporate_action" }],
          },
        ],
      },
    };
    expect(operationLegViews(row({ valuation }))[0]?.strike).toBeNull();
  });

  it("leaves strike and expiry blank for a stock leg", () => {
    const stock = {
      legs: [{ role: "stock", side: "sell", ticker: "PETR4", quantity: 100, entryPrice: "30" }],
    };
    expect(operationLegViews(row({ state: stock }))[0]).toMatchObject({
      strike: null,
      expiry: null,
    });
  });
});

describe("legSeriesOf", () => {
  const ticker = tickerSchema.parse("PETRJ300");
  const expiry = sessionDateSchema.parse("2026-10-16");
  const facts = (strike: string, on: string) =>
    ({ strike, expiry: sessionDateSchema.parse(on) }) as unknown as SeriesFacts;
  const own: SeriesByHolding = new Map([[holdingKey(ticker, expiry), facts("30.00", expiry)]]);

  it("takes the strike in force of the operation's own cycle", () => {
    const inForce = new Map<string, SeriesFacts>([[ticker, facts("28.50", expiry)]]);
    expect(legSeriesOf(ticker, expiry, inForce, own)?.strike).toBe("28.50");
  });

  it("keeps the operation's own series when the ticker was listed again for a later cycle", () => {
    const inForce = new Map<string, SeriesFacts>([[ticker, facts("41.00", "2027-10-15")]]);
    expect(legSeriesOf(ticker, expiry, inForce, own)?.strike).toBe("30.00");
  });
});
