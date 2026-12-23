import { describe, expect, it } from "vitest";

import { parseAssumedPrices, parseStoredReads } from "./stored-read";

const old = {
  tool: "read_asset",
  ticker: "PETR4",
  sessions: [{ ticker: "PETR4", session: "2026-12-21" }],
  facts: { close: "R$ 1,00" },
};

const price = {
  ticker: "PETR4",
  price: "38.2",
  origin: "typed",
  close: { price: "37.5", session: "2026-12-21" },
};

describe("stored reads", () => {
  it("reads a row stored before assumed prices existed", () => {
    expect(parseStoredReads([old])).toEqual([{ ...old, assumedPrices: [] }]);
  });

  it("reads assumed prices, and none from what is not a list of them", () => {
    expect(parseAssumedPrices([price, { ...price, close: null }])).toEqual([
      price,
      { ...price, close: null },
    ]);
    expect(parseAssumedPrices([{ ...price, origin: "close" }])).toEqual([]);
    expect(parseAssumedPrices(null)).toEqual([]);
  });
});
