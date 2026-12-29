import { describe, expect, it } from "vitest";

import { isSpotComparable } from "./moneyness";

const spot = { spotSession: "2026-03-04", through: "2026-03-06", sessionsSince: 1 };

describe("isSpotComparable", () => {
  it("allows the nightly lag of one session and no more", () => {
    expect(isSpotComparable({ ...spot, corporateActions: [] })).toBe(true);
    expect(isSpotComparable({ ...spot, sessionsSince: 2, corporateActions: [] })).toBe(false);
  });

  it("refuses a close from before a corporate action, ignoring a factor of 1", () => {
    const on = (factor: string) => [{ exDate: "2026-03-05", factor }];

    expect(isSpotComparable({ ...spot, corporateActions: on("0.500000") })).toBe(false);
    expect(isSpotComparable({ ...spot, corporateActions: on("1.000000") })).toBe(true);
  });
});
