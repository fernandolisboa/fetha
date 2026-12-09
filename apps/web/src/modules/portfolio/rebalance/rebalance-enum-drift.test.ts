import { describe, expect, it } from "vitest";
import { lotRuleSchema, rebalanceModeSchema, tradeMarketSchema } from "@fetha/contracts";
import { lotRules, rebalanceModes, tradeMarkets } from "@fetha/engine";

describe("the stored rebalance vocabularies mirror the engine's (ADR-0013 #91 addendum)", () => {
  it("rebalanceModeSchema matches engine.rebalanceModes", () => {
    expect([...rebalanceModeSchema.options].sort()).toEqual([...rebalanceModes].sort());
  });

  it("lotRuleSchema matches engine.lotRules", () => {
    expect([...lotRuleSchema.options].sort()).toEqual([...lotRules].sort());
  });

  it("tradeMarketSchema matches engine.tradeMarkets", () => {
    expect([...tradeMarketSchema.options].sort()).toEqual([...tradeMarkets].sort());
  });
});
