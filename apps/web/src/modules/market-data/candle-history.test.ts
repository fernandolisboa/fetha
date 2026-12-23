import { describe, expect, it } from "vitest";

import { candleHistoryRequestSchema } from "./candle-history";

const schema = candleHistoryRequestSchema("2026-12-23");

describe("candleHistoryRequestSchema", () => {
  it("accepts a range that ends before today", () => {
    expect(schema.parse({ from: "2024-01-02", to: "2026-12-22", dryRun: "false" })).toEqual({
      from: "2024-01-02",
      to: "2026-12-22",
      dryRun: false,
    });
  });

  it.each([
    { from: "2024-01-03", to: "2024-01-02", dryRun: "true" },
    { from: "2024-01-02", to: "2026-12-23", dryRun: "true" },
    { from: "02/01/2024", to: "2024-01-03", dryRun: "true" },
    { from: "2024-01-02", to: "2024-01-03", dryRun: "" },
  ])("refuses $from to $to with dry_run '$dryRun'", (input) => {
    expect(schema.safeParse(input).success).toBe(false);
  });
});
