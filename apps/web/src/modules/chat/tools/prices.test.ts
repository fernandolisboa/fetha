import { describe, expect, it, vi } from "vitest";

import type { OperationReading } from "@/modules/portfolio";

vi.mock("@/modules/decisions", () => vi.importActual("@/modules/decisions/analysis-facts"));
vi.mock("@/modules/market-data", () => vi.importActual("@/modules/market-data/market-index"));

const { operationPricingFacts } = await import("./prices");

const greeks = { delta: "1", gamma: "1", theta: "1", vega: "1", rho: "1" };

function reading(comparable: boolean): OperationReading {
  return {
    comparable,
    prices: [],
    pricing: {
      spot: "30",
      riskFreeRate: "0.1",
      dividendYield: "0",
      netPremium: -100,
      maxLoss: 100,
      maxGain: 100,
      breakEvens: ["31"],
      greeks,
      legs: [
        {
          leg: { role: "call", side: "buy", ticker: "PETRA30", quantity: 100 },
          price: "1",
          priceSource: "last",
          stale: null,
          fairValue: "1",
          impliedVolatility: "0.3",
          greeks,
          notes: [],
        },
      ],
      payoff: [{ underlying: "30", pnl: -100 }],
      limitBreaches: [],
      notes: [
        { code: "iv_not_converged" },
        { code: "below_intrinsic" },
        { code: "iv_from_average_price" },
        { code: "stale_price" },
      ],
    } as unknown as OperationReading["pricing"],
  };
}

describe("operationPricingFacts when the two prices are of different moments", () => {
  it("carries exactly the figures that do not depend on the spot", () => {
    expect(operationPricingFacts(reading(false))).toStrictEqual({
      spot: "R$ 30,00",
      riskFreeRate: "10% a.a.",
      dividendYield: "0% a.a.",
      netPremium: "-R$ 1,00".replace("-", "−"),
      maxLoss: "R$ 1,00",
      maxGain: "R$ 1,00",
      breakEvens: ["R$ 31,00"],
      greeks: null,
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETRA30",
          quantity: "100",
          price: "R$ 1,00",
          priceSource: "last",
          stale: null,
          fairValue: null,
          impliedVolatility: null,
          greeks: null,
        },
      ],
      payoff: [{ underlying: "R$ 30,00", pnl: "R$ 1,00".replace("R$", "−R$") }],
      limitBreaches: [],
      notes: ["stale_price", "underlying_price_missing"],
    });
  });
});
