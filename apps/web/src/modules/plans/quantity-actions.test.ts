import { describe, expect, it } from "vitest";

import { executePlanAction } from "./execute-plan-action";

describe.each(["1,5", "1.00", "", "0.100"])("a quantity typed as %j", (quantity) => {
  it("is refused by the executed plan", async () => {
    expect(
      await executePlanAction({
        contemplatedOperationId: "operation-1",
        session: "2026-10-09",
        fills: [{ ticker: "PETR4", quantity, price: "38,42", costs: "" }],
      }),
    ).toEqual({ status: "error", error: "invalid_quantity" });
  });
});
