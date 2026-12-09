import { describe, expect, it } from "vitest";
import { tickerSchema } from "@fetha/contracts";

import { tradeTicker } from "./display";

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
