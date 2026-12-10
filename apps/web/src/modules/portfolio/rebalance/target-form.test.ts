import { describe, expect, it } from "vitest";

import {
  formFromTarget,
  formWeightMillionths,
  percentToWeight,
  targetFromForm,
  type TargetForm,
} from "./target-form";

const form: TargetForm = {
  assets: [
    { ticker: "itub4", percent: "30" },
    { ticker: "PETR4", percent: "35" },
    { ticker: "WEGE3", percent: "30" },
  ],
  cashPercent: "5",
  calendar: "quarterly",
  bandPercent: "5",
  minimumTrade: "100,00",
  mode: "sell_and_buy",
  lots: "round_lot_and_fractional",
};

describe("percentToWeight", () => {
  it.each([
    ["30", "0.300000"],
    ["12,5", "0.125000"],
    ["0,0001", "0.000001"],
    ["100", "1.000000"],
    ["", "0.000000"],
  ])("reads %s%% as %s", (raw, weight) => {
    expect(percentToWeight(raw)).toBe(weight);
  });

  it.each(["100,0001", "0,00001", "-1", "abc", "1.5"])("refuses %s", (raw) => {
    expect(percentToWeight(raw)).toBeNull();
  });
});

describe("formWeightMillionths", () => {
  it("sums the rows and cash exactly", () => {
    expect(formWeightMillionths(form)).toBe(1_000_000);
    expect(formWeightMillionths({ ...form, cashPercent: "x" })).toBeNull();
  });
});

describe("targetFromForm", () => {
  it("builds the contract target from the typed fields", () => {
    expect(targetFromForm(form)).toEqual({
      assets: [
        { ticker: "ITUB4", weight: "0.300000" },
        { ticker: "PETR4", weight: "0.350000" },
        { ticker: "WEGE3", weight: "0.300000" },
      ],
      cashWeight: "0.050000",
      policy: {
        calendar: "quarterly",
        band: "0.050000",
        minimumTrade: 10_000,
        mode: "sell_and_buy",
        lots: "round_lot_and_fractional",
      },
    });
  });

  it("refuses weights that do not reach 100%, and a policy with neither calendar nor band", () => {
    expect(targetFromForm({ ...form, cashPercent: "4" })).toBeNull();
    expect(targetFromForm({ ...form, calendar: "none", bandPercent: "" })).toBeNull();
  });

  it("round-trips a stored target through the form", () => {
    const target = targetFromForm(form);
    expect(target).not.toBeNull();
    if (!target) return;
    expect(targetFromForm(formFromTarget(target))).toEqual(target);
  });
});
