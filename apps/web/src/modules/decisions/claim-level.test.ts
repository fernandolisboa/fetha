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

  it("keeps the decimals the level was stored with, from two up to four", () => {
    expect(formatClaimLevel("PETR4", "36.425" as DecimalString)).toBe("R$ 36,425");
    expect(formatClaimLevel("PETR4", "0.0045" as DecimalString)).toBe("R$ 0,0045");
    expect(formatClaimLevel("PETR4", "36.4" as DecimalString)).toBe("R$ 36,40");
    expect(formatClaimLevel("PETR4", "1234.5" as DecimalString)).toBe("R$ 1.234,50");
    expect(formatClaimLevel("IBOV11", "135000.125" as DecimalString)).toBe("135.000,125 pontos");
  });

  it("is index points for the Ibovespa", () => {
    expect(formatClaimLevel("IBOV11", "135000" as DecimalString)).toBe("135.000,00 pontos");
  });
});
