import { describe, expect, it } from "vitest";

import { paperFillDefaultsAction, recordFillAction } from "./portfolio-actions";
import { executeRebalanceProposalAction } from "./rebalance/actions";

const refused = { status: "error", error: "invalid_quantity" };

describe.each(["1,5", "1.00", "", "0.100"])("a quantity typed as %j", (quantity) => {
  it("is refused by the fill the user records", async () => {
    expect(
      await recordFillAction({
        portfolioId: "portfolio-1",
        ticker: "PETR4",
        side: "buy",
        quantity,
        price: "38,42",
        session: "2026-10-09",
        costs: "",
      }),
    ).toEqual(refused);
  });

  it("is refused by the paper fill defaults", async () => {
    expect(
      await paperFillDefaultsAction({
        portfolioId: "portfolio-1",
        ticker: "PETR4",
        side: "buy",
        quantity,
      }),
    ).toEqual(refused);
  });

  it("is refused by the executed rebalance", async () => {
    expect(
      await executeRebalanceProposalAction({
        proposalId: "proposal-1",
        session: "2026-10-09",
        fills: [{ ticker: "PETR4", side: "buy", quantity, price: "38,42", costs: "" }],
      }),
    ).toEqual(refused);
  });
});
