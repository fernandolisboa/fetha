import { describe, expect, it } from "vitest";

import { subjectKey } from "./subject-key";

describe("subjectKey", () => {
  it("names a market subject and a draft by their ticker", () => {
    expect(subjectKey({ kind: "asset", ticker: "PETR4" })).toBe("asset:PETR4");
    expect(subjectKey({ kind: "option", ticker: "PETRI512" })).toBe("option:PETRI512");
    expect(subjectKey({ kind: "exchange_rate", ticker: "USDBRL" })).toBe("exchange_rate:USDBRL");
    expect(
      subjectKey({ kind: "draft_operation", ticker: "PETR4", draft: { legs: [], recipeId: null } }),
    ).toBe("draft_operation:PETR4");
  });

  it("names a stored subject by its id, so two on one underlying differ", () => {
    for (const kind of ["held_operation", "contemplated_operation", "suggestion"] as const) {
      expect(subjectKey({ kind, ticker: "PETR4", id: "a" })).toBe(`${kind}:a`);
      expect(subjectKey({ kind, ticker: "PETR4", id: "b" })).toBe(`${kind}:b`);
    }
  });
});
