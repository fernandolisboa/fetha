import { describe, expect, it } from "vitest";
import { noteCodes, type PortfolioValuation } from "@fetha/engine";

import { valuationNotes } from "./valuation-notes";

const engineMessage = "ENGINE ENGLISH MESSAGE";

function valuation(overrides: Record<string, unknown>): PortfolioValuation {
  return {
    positions: [],
    operations: [],
    notes: [],
    ...overrides,
  } as unknown as PortfolioValuation;
}

describe("valuationNotes", () => {
  it.each(noteCodes)("words %s without the engine's message", (code) => {
    const [sentence, ...others] = valuationNotes(
      valuation({ notes: [{ code, message: engineMessage }] }),
    );
    expect(others).toEqual([]);
    expect(sentence).not.toContain(engineMessage);
    expect(sentence).not.toContain(code);
  });

  it("names the unpriced tickers once, from the valuation's own rows", () => {
    expect(
      valuationNotes(
        valuation({
          positions: [{ price: null, position: { ticker: "PETR4" } }],
          operations: [
            {
              operation: { underlying: "VALE3" },
              pricing: { notes: [{ code: "no_market_price", message: engineMessage }] },
            },
          ],
          notes: [
            { code: "no_market_price", message: "operation 1" },
            { code: "no_market_price", message: "position(s): PETR4" },
          ],
        }),
      ),
    ).toEqual(["Falta preço de mercado para PETR4 e VALE3; os valores podem estar incompletos."]);
  });
});
