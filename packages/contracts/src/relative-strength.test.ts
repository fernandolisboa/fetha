import { describe, expect, it } from "vitest";

import { relativeStrengthReadingSchema } from "./relative-strength";

const reading = {
  session: "2026-12-22",
  from: "2025-12-01",
  to: "2026-11-23",
  ranked: [{ ticker: "PETR4", momentum: "0.342000", rank: 1, group: null }],
  excluded: [{ ticker: "VALE3", reason: "price_jump" }],
  median: "0.342000",
};

describe("relativeStrengthReadingSchema", () => {
  it("reads a stored reading, dropping what it does not know", () => {
    expect(relativeStrengthReadingSchema.parse({ ...reading, extra: 1 })).toEqual(reading);
  });

  it("refuses an unknown reason", () => {
    const bad = { ...reading, excluded: [{ ticker: "VALE3", reason: "other" }] };
    expect(relativeStrengthReadingSchema.safeParse(bad).success).toBe(false);
  });
});
