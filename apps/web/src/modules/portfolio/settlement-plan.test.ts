import { describe, expect, it } from "vitest";
import type { DecimalString, SessionDate, Ticker } from "@fetha/contracts";
import type { CorporateActionFactor, Fill, LegSettlement, SettlementProposal } from "@fetha/engine";

import {
  acceptProposal,
  closingQuantities,
  planSettlement,
  type LegChoice,
} from "./settlement-plan";

const underlying = "PETR4" as Ticker;
const openedAt = "2026-09-01" as SessionDate;
const expiry = "2026-10-16" as SessionDate;
const noActions: CorporateActionFactor[] = [];

function split(exDate: string, factor: string): CorporateActionFactor {
  return {
    ticker: underlying,
    exDate: exDate,
    asOf: `${exDate}T13:00:00.000Z` as never,
    factor: factor as DecimalString,
  };
}

// A plan the events could not be applied to leaves its legs on the opening's basis.
const asRecorded = (factors: CorporateActionFactor[]) => ({ openedAt, expiry, factors });

function exerciseFill(overrides: Partial<Fill> = {}): Fill {
  return {
    ticker: underlying,
    side: "buy",
    quantity: 1 as never,
    price: "28.00" as DecimalString,
    session: expiry,
    at: `${expiry}T21:00:00.000Z` as never,
    costs: 0 as never,
    ...overrides,
  };
}

function exercisedLeg(overrides: Partial<LegSettlement> = {}): LegSettlement {
  return {
    leg: {
      role: "call",
      side: "buy",
      ticker: "PETR4C28",
      quantity: 1 as never,
      entryPrice: "2.50" as DecimalString,
    },
    outcome: "exercised",
    intrinsicValue: "2.00" as DecimalString,
    fills: [exerciseFill()],
    residualValue: 0 as never,
    cashSettlementValue: null,
    ...overrides,
  } as LegSettlement;
}

function choice(overrides: Partial<LegChoice> = {}): LegChoice {
  return {
    ticker: "PETR4C28",
    outcome: "exercised",
    price: "28.00" as DecimalString,
    costsCentavos: 0,
    ...overrides,
  };
}

function plan(
  proposal: LegSettlement[],
  choices: LegChoice[],
  actions: CorporateActionFactor[] = noActions,
) {
  const closing = closingQuantities(proposal, asRecorded(actions));
  if (!closing) throw new Error("expected closing quantities");
  return planSettlement(underlying, expiry, closing, proposal, choices);
}

describe("planSettlement (#271)", () => {
  it("sizes the stock fill at the engine's own rebased quantity, not the leg's nominal quantity", () => {
    const proposal = [
      exercisedLeg({
        leg: {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: 1 as never,
          entryPrice: "2.50" as DecimalString,
        },
        fills: [exerciseFill({ quantity: 2 as never })],
      }),
    ];
    const result = plan(proposal, [choice()]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const stockFill = result.fills.find((fill) => fill.assetClass === "stock");
    expect(stockFill?.quantity).toBe(2);
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    // #271 review round 1 item 6: the closing option fill is sized at the same rebased quantity,
    // not the leg's nominal 1 — every stored fill is read back on the "broker's own basis"
    // assumption (ADR-0021 item 1), so writing it at the nominal count would be inverse-rebased a
    // second time the next time normalization reads it.
    expect(optionFill?.quantity).toBe(2);
  });

  it("closes an expired-worthless or fully-dissolved leg at its nominal quantity (no broker-basis count to use)", () => {
    const proposal = [exercisedLeg({ fills: [], residualValue: -560 as never })];
    const result = plan(proposal, [choice()]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    expect(optionFill?.quantity).toBe(1);
  });

  it("drops the stock fill when a factor dissolved the leg below one effective unit", () => {
    const proposal = [exercisedLeg({ fills: [], residualValue: -560 as never })];
    const result = plan(proposal, [choice()]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fills.filter((fill) => fill.assetClass === "stock")).toEqual([]);
    expect(result.fills).toHaveLength(1);
  });

  it("adds no stock fill for an expired-worthless leg", () => {
    const proposal = [
      exercisedLeg({
        outcome: "expired_worthless",
        intrinsicValue: "0.00" as DecimalString,
        fills: [],
      }),
    ];
    const result = plan(proposal, [
      choice({ outcome: "expired_worthless", price: "0" as DecimalString }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fills).toHaveLength(1);
    expect(result.fills[0]?.assetClass).toBe("option");
  });

  it("refuses a choice that does not name every option leg exactly once", () => {
    const proposal = [exercisedLeg()];
    const result = plan(proposal, []);
    expect(result).toEqual({ ok: false, reason: "invalid_choice" });
  });

  it("review round 2 item 3: sizes an expired-worthless leg's closing fill on the broker basis across a split", () => {
    const proposal = [
      exercisedLeg({
        outcome: "expired_worthless",
        intrinsicValue: "0.00" as DecimalString,
        leg: {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: 100 as never,
          entryPrice: "2.50" as DecimalString,
        },
        fills: [],
      }),
    ];
    const result = plan(
      proposal,
      [choice({ outcome: "expired_worthless", price: "0" as DecimalString })],
      [split("2026-09-15", "0.5")],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    expect(optionFill?.quantity).toBe(200);
  });

  it("review round 2 item 3: keeps the nominal quantity when the rebase dissolves the leg below one unit", () => {
    const proposal = [
      exercisedLeg({
        outcome: "expired_worthless",
        intrinsicValue: "0.00" as DecimalString,
        leg: {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: 1 as never,
          entryPrice: "2.50" as DecimalString,
        },
        fills: [],
      }),
    ];
    const result = plan(
      proposal,
      [choice({ outcome: "expired_worthless", price: "0" as DecimalString })],
      [split("2026-09-15", "10")],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    expect(optionFill?.quantity).toBe(1);
  });

  it("ADR-0063: books an ITM cash-settled leg's close as R$ 20,00 per contract (close 185000, strike 183000), not a stock fill", () => {
    const proposal = [
      exercisedLeg({
        leg: {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: 1 as never,
          entryPrice: "193.05" as DecimalString,
        },
        intrinsicValue: "20.00" as DecimalString,
        fills: [],
        cashSettlementValue: 2000 as never,
      }),
    ];
    const result = plan(proposal, [
      choice({ ticker: "IBOVA183", outcome: "exercised", price: "0" as DecimalString }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fills.filter((fill) => fill.assetClass === "stock")).toEqual([]);
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    expect(optionFill?.price).toBe("20.000000");
    expect(optionFill?.side).toBe("sell");
    expect(optionFill?.quantity).toBe(1);
  });

  it("ADR-0062: puts the user's own costs on the closing fill of a cash-settled leg, which produces no stock fill to carry them", () => {
    const proposal = [
      exercisedLeg({
        leg: {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: 1 as never,
          entryPrice: "193.05" as DecimalString,
        },
        intrinsicValue: "20.00" as DecimalString,
        fills: [],
        cashSettlementValue: 2000 as never,
      }),
    ];
    const result = plan(proposal, [
      choice({
        ticker: "IBOVA183",
        outcome: "exercised",
        price: "0" as DecimalString,
        costsCentavos: 350,
      }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    expect(optionFill?.costsCentavos).toBe(350);
    expect(result.fills.filter((fill) => fill.assetClass === "stock")).toEqual([]);
  });

  it("ADR-0063: a short cash-settled leg's close pays, not receives", () => {
    const proposal = [
      exercisedLeg({
        leg: {
          role: "call",
          side: "sell",
          ticker: "IBOVA183",
          quantity: 1 as never,
          entryPrice: "193.05" as DecimalString,
        },
        outcome: "assigned",
        intrinsicValue: "20.00" as DecimalString,
        fills: [],
        cashSettlementValue: -2000 as never,
      }),
    ];
    const result = plan(proposal, [
      choice({ ticker: "IBOVA183", outcome: "assigned", price: "0" as DecimalString }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    expect(optionFill?.price).toBe("20.000000");
    expect(optionFill?.side).toBe("buy");
  });

  it("ADR-0063: an out-of-the-money cash-settled leg closes at zero, like a worthless physical one", () => {
    const proposal = [
      exercisedLeg({
        leg: {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: 1 as never,
          entryPrice: "193.05" as DecimalString,
        },
        outcome: "expired_worthless",
        intrinsicValue: "0.00" as DecimalString,
        fills: [],
        cashSettlementValue: 0 as never,
      }),
    ];
    const result = plan(proposal, [
      choice({ ticker: "IBOVA183", outcome: "expired_worthless", price: "0" as DecimalString }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    expect(optionFill?.price).toBe("0");
  });

  it("ADR-0062: refuses expired_worthless for an ITM cash-settled leg (non-zero cashSettlementValue)", () => {
    const proposal = [
      exercisedLeg({
        leg: {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: 1 as never,
          entryPrice: "193.05" as DecimalString,
        },
        intrinsicValue: "20.00" as DecimalString,
        fills: [],
        cashSettlementValue: 2000 as never,
      }),
    ];
    const result = plan(proposal, [
      choice({
        ticker: "IBOVA183",
        outcome: "expired_worthless",
        price: "0" as DecimalString,
      }),
    ]);
    expect(result).toEqual({ ok: false, reason: "invalid_choice" });
  });

  it("ADR-0062: books a cash-settled leg's close at the Decimal default (round-half-up) rounding of cash / 100 / quantity (1 centavo over 32 contracts, an exact tie at the 7th decimal)", () => {
    const proposal = [
      exercisedLeg({
        leg: {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: 32 as never,
          entryPrice: "193.05" as DecimalString,
        },
        intrinsicValue: "20.00" as DecimalString,
        fills: [],
        cashSettlementValue: 1 as never,
      }),
    ];
    const result = plan(proposal, [
      choice({ ticker: "IBOVA183", outcome: "exercised", price: "0" as DecimalString }),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionFill = result.fills.find((fill) => fill.assetClass === "option");
    expect(optionFill?.quantity).toBe(32);
    // 1 / 100 / 32 = 0.0003125, an exact tie at the 7th decimal: round-half-up gives
    // 0.000313, truncation would give 0.000312.
    expect(optionFill?.price).toBe("0.000313");
  });

  it("ADR-0062: refuses a choice whose outcome disagrees with the engine's own cash-flow sign", () => {
    const proposal = [
      exercisedLeg({
        leg: {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: 1 as never,
          entryPrice: "193.05" as DecimalString,
        },
        intrinsicValue: "20.00" as DecimalString,
        fills: [],
        // A long leg's gain is always reported positive by the engine; a negative value here
        // would mean the engine priced this leg as a loss for its own long side, a contradiction
        // the plan must refuse rather than book backwards.
        cashSettlementValue: -2000 as never,
      }),
    ];
    const result = plan(proposal, [
      choice({ ticker: "IBOVA183", outcome: "exercised", price: "0" as DecimalString }),
    ]);
    expect(result).toEqual({ ok: false, reason: "invalid_choice" });
  });
});

describe("closingQuantities (#282)", () => {
  function worthless(quantity: number): LegSettlement {
    return exercisedLeg({
      outcome: "expired_worthless",
      intrinsicValue: "0.00" as DecimalString,
      leg: {
        role: "call",
        side: "buy",
        ticker: "PETR4C28",
        quantity: quantity as never,
        entryPrice: "2.50" as DecimalString,
      },
      fills: [],
    });
  }

  it("closes a leg already on today's basis at its own count", () => {
    expect(closingQuantities([worthless(100)])?.get("PETR4C28")).toBe(100);
  });

  it("uses the engine's own delivered quantity for an exercised leg", () => {
    const closing = closingQuantities([
      exercisedLeg({ fills: [exerciseFill({ quantity: 2 as never })] }),
    ]);
    expect(closing?.get("PETR4C28")).toBe(2);
  });

  it("rebases a leg left on the opening's basis, the count the dialog shows", () => {
    const closing = closingQuantities([worthless(100)], asRecorded([split("2026-09-15", "0.5")]));
    expect(closing?.get("PETR4C28")).toBe(200);
  });

  it("refuses a non-positive factor instead of treating it as a dissolved leg", () => {
    expect(closingQuantities([worthless(100)], asRecorded([split("2026-09-15", "0")]))).toBeNull();
  });

  it("refuses a factor that pushes the count past a safe integer instead of failing at the database", () => {
    expect(
      closingQuantities([worthless(100)], asRecorded([split("2026-09-15", "0.000000000000001")])),
    ).toBeNull();
  });

  it("ignores a factor ex-dated after expiry, like the engine's option window", () => {
    const closing = closingQuantities([worthless(100)], asRecorded([split("2026-10-20", "0.5")]));
    expect(closing?.get("PETR4C28")).toBe(100);
  });
});

describe("acceptProposal (docs/adr/0085 'Settlement')", () => {
  function proposalOf(legs: LegSettlement[]): SettlementProposal {
    return {
      operationId: "op",
      expiry,
      underlyingClose: "30.00" as DecimalString,
      legs,
      notes: [],
      provenance: { engineVersion: "test", inputs: [] },
    } as unknown as SettlementProposal;
  }

  it("takes each option leg's proposed outcome at the engine's delivery price, with no costs", () => {
    const exercised = exercisedLeg();
    const worthless = exercisedLeg({
      leg: {
        role: "put",
        side: "sell",
        ticker: "PETR4P24",
        quantity: 1 as never,
        entryPrice: "0.40" as DecimalString,
      },
      outcome: "expired_worthless",
      fills: [],
    });
    const stock = exercisedLeg({
      leg: { role: "stock", side: "buy", ticker: underlying, quantity: 100 as never },
      outcome: "kept",
      fills: [],
    } as unknown as Partial<LegSettlement>);
    const closing = new Map([
      ["PETR4C28", 100],
      ["PETR4P24", 100],
    ]);

    expect(
      acceptProposal(proposalOf([stock, exercised, worthless]), closing, { PETR4P24: "24.00" }),
    ).toEqual({
      choices: [
        { ticker: "PETR4C28", outcome: "exercised", price: "28.00", costsCentavos: 0 },
        { ticker: "PETR4P24", outcome: "expired_worthless", price: "24.00", costsCentavos: 0 },
      ],
      shown: [
        { ticker: "PETR4C28", quantity: 100, cashSettlementValue: null },
        { ticker: "PETR4P24", quantity: 100, cashSettlementValue: null },
      ],
    });
  });

  it("charges each choice what costsFor returns for its outcome, price and quantity", () => {
    const exercised = exercisedLeg();
    const closing = new Map([["PETR4C28", 100]]);
    const seen: unknown[] = [];
    const { choices } = acceptProposal(
      proposalOf([exercised]),
      closing,
      {},
      (outcome, price, quantity, cashSettled) => {
        seen.push([outcome, price, quantity, cashSettled]);
        return 84;
      },
    );
    expect(seen).toEqual([["exercised", "28.00", 100, false]]);
    expect(choices).toEqual([
      { ticker: "PETR4C28", outcome: "exercised", price: "28.00", costsCentavos: 84 },
    ]);
  });

  it("produces choices planSettlement accepts as they are", () => {
    const proposal = [exercisedLeg()];
    const closing = closingQuantities(proposal);
    if (!closing) throw new Error("expected closing quantities");
    const { choices } = acceptProposal(proposalOf(proposal), closing, {});
    expect(planSettlement(underlying, expiry, closing, proposal, choices).ok).toBe(true);
  });
});
