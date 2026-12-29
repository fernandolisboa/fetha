import { describe, expect, it } from "vitest";
import type { OperationValuation } from "@fetha/engine";

import { t } from "../strings";

import { operationNotes } from "./valuation-notes";

function valuation(...codes: string[]) {
  return { pricing: { notes: codes.map((code) => ({ code })) } } as unknown as OperationValuation;
}

describe("operationNotes", () => {
  it("names each reason once, in the builder's words", () => {
    expect(operationNotes(valuation("stale_price", "stale_price", "iv_not_converged"))).toEqual([
      t.builder.notes.iv_not_converged,
      t.builder.notes.stale_price,
    ]);
  });

  it("says nothing for the codes the builder hides", () => {
    expect(operationNotes(valuation("european_pricing", "no_risk_profile"))).toEqual([]);
  });
});
