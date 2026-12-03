import { describe, expect, it } from "vitest";
import { decimalStringSchema } from "@fetha/contracts";

import { paperSettlementCosts } from "./paper-costs";

const price = decimalStringSchema.parse("32.00");

describe("paperSettlementCosts (docs/adr/0085 'Settlement')", () => {
  it("charges a delivery as shares: R$ 3.200,00 at 0,0300% is R$ 0,96", () => {
    expect(paperSettlementCosts("exercised", price, 100, false)).toBe(96);
    expect(paperSettlementCosts("assigned", price, 100, false)).toBe(96);
  });

  it("charges nothing when the leg expires worthless, settles in cash or has no quantity", () => {
    expect(paperSettlementCosts("expired_worthless", price, 100, false)).toBe(0);
    expect(paperSettlementCosts("exercised", price, 100, true)).toBe(0);
    expect(paperSettlementCosts("exercised", price, 0, false)).toBe(0);
  });
});
