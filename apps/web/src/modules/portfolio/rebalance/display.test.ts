import { describe, expect, it } from "vitest";
import { tickerSchema } from "@fetha/contracts";

import { tradeSummary, tradeTicker } from "./display";

describe("tradeTicker", () => {
  it("shows a fractional trade under its F ticker", () => {
    expect(tradeTicker({ ticker: tickerSchema.parse("PETR4"), market: "fractional" })).toBe(
      "PETR4F",
    );
    expect(tradeTicker({ ticker: tickerSchema.parse("TAEE11"), market: "fractional" })).toBe(
      "TAEE11F",
    );
  });

  it("keeps a round-lot trade's own ticker", () => {
    expect(tradeTicker({ ticker: tickerSchema.parse("ITUB4"), market: "round_lot" })).toBe("ITUB4");
  });
});

describe("tradeSummary", () => {
  it("reads like the /sinais line, sells first as the engine lists them", () => {
    expect(
      tradeSummary([
        { ticker: tickerSchema.parse("ITUB4"), side: "sell", market: "round_lot", quantity: 100 },
        { ticker: tickerSchema.parse("PETR4"), side: "sell", market: "fractional", quantity: 43 },
        { ticker: tickerSchema.parse("WEGE3"), side: "buy", market: "round_lot", quantity: 1200 },
      ]),
    ).toBe("vender 100 ITUB4, vender 43 PETR4F, comprar 1.200 WEGE3");
  });
});
