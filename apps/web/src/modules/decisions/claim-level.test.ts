import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { JournalEntry } from "./components/journal-entry";
import { formatClaimLevel } from "./claim-level";
import type { DecisionListItem } from "./decisions-repository";

function entry(instrument: string, level: string): string {
  return renderToStaticMarkup(
    createElement(JournalEntry, {
      decision: {
        kind: "enter",
        decidedAt: new Date("2026-10-09T18:00:00Z"),
        rationale: "Porque sim",
        claim: { kind: "close_above", instrument, level },
        confidence: "0.6",
        horizon: "2026-11-20",
        inputs: { originKind: "held_operation", underlying: "PETR4" },
      } as unknown as DecisionListItem,
    }),
  );
}

describe("the journal's claim level", () => {
  it("is money in reais for a share", () => {
    expect(entry("PETR4", "36.42")).toContain("PETR4 fecha acima de R$ 36,42");
  });

  it("is index points for the Ibovespa", () => {
    expect(formatClaimLevel("IBOV11", "135000" as DecimalString)).toBe("135.000,00 pontos");
  });
});
