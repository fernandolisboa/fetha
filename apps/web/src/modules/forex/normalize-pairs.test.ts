import { describe, expect, it } from "vitest";

import { normalizePairs } from "./normalize-pairs";

describe("normalizePairs", () => {
  it("reads the usual spellings and drops repeats", () => {
    expect(normalizePairs(["EUR/USD", "eur usd", "gbp_usd", "USDJPY"])).toEqual([
      "EURUSD",
      "GBPUSD",
      "USDJPY",
    ]);
  });

  it("refuses the whole list when one entry is not a pair", () => {
    expect(normalizePairs(["EUR/USD", "PETR4"])).toBeNull();
    expect(normalizePairs(["EUR/EUR"])).toBeNull();
  });
});
