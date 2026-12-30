import { describe, expect, it } from "vitest";

import { t } from "../strings";

import { backdatedErrorText, priceSourceNote, typedBackdatedLegs } from "./backdated-simulation";

describe("backdatedErrorText", () => {
  it("explains each refusal of the entry and exit sessions in its own words", () => {
    expect(backdatedErrorText("before_history")).toBe(t.backdated.errors.before_history);
    expect(backdatedErrorText("not_a_session")).toBe(t.backdated.errors.not_a_session);
    expect(backdatedErrorText("not_in_past")).toBe(t.backdated.errors.not_in_past);
    expect(backdatedErrorText("exit_not_after_entry")).toBe(
      t.backdated.errors.exit_not_after_entry,
    );
    expect(backdatedErrorText("exit_after_expiry")).toBe(t.backdated.errors.exit_after_expiry);
    expect(backdatedErrorText("unpriced")).toBe(t.backdated.errors.unpriced);
    expect(backdatedErrorText("fractional_exit")).toBe(
      "Um evento societário entre a entrada e a saída deixaria uma das pernas com menos de uma unidade para vender; ajuste a quantidade.",
    );
    expect(backdatedErrorText("mixed_expiries")).toBe(
      "Todas as opções precisam ter o mesmo vencimento.",
    );
  });

  it("falls back to one generic sentence for refusals a backdated form cannot cause", () => {
    expect(backdatedErrorText("mixed_backdated")).toBe(t.backdated.errors.other);
    expect(backdatedErrorText("fills_unavailable")).toBe(t.backdated.errors.other);
  });
});

describe("priceSourceNote", () => {
  it("says when a leg was priced at fair value because it did not trade", () => {
    expect(priceSourceNote("close")).toBe("pelo fechamento");
    expect(priceSourceNote("fair_value")).toBe("sem negócio no dia; preço pelo valor justo");
  });
});

describe("typedBackdatedLegs", () => {
  it.each(["1.00", "1,5", "0", "", "10.00"])("refuses %j", (raw) => {
    expect(typedBackdatedLegs("PETR4", "buy", raw)).toBeNull();
  });

  it("reads a pt-BR thousands separator", () => {
    expect(typedBackdatedLegs("PETR4", "buy", "1.000")).toEqual([
      { ticker: "PETR4", side: "buy", quantity: 1000 },
    ]);
  });
});
