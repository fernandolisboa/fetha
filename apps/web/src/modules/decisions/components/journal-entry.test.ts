import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Centavos, DecimalString, SessionDate } from "@fetha/contracts";

import type { DecisionScoreRow } from "../decision-scores-repository";
import type { DecisionListItem } from "../decisions-repository";

import { JournalEntry, unscorableReasonLabel } from "./journal-entry";

const decision = {
  id: "d",
  kind: "hold",
  inputs: { originKind: "held_operation", underlying: "PETR4" },
  claim: null,
  rationale: "Manter.",
  confidence: "0.6" as DecimalString,
  horizon: "2031-03-21" as SessionDate,
  decidedAt: new Date("2031-03-03T15:00:00.000Z"),
} as unknown as DecisionListItem;

const score = {
  unscorableReason: null,
  pnlCentavos: 12_345 as Centavos,
  normalizedPnl: null,
  claimHeld: null,
  brier: null,
  counterfactualPnlCentavos: null,
  outdated: false,
} as unknown as DecisionScoreRow;

const render = (row: DecisionScoreRow) =>
  renderToStaticMarkup(createElement(JournalEntry, { decision, score: row }));

describe("JournalEntry's score", () => {
  it("shows the figures of a current score", () => {
    expect(render(score)).toContain("123,45");
  });

  it("shows no figure of a score written before the fills were corrected", () => {
    const html = render({ ...score, outdated: true });
    expect(html).toContain("Execuções corrigidas depois da nota");
    expect(html).not.toContain("123,45");
    expect(html).not.toContain("<span>Sem tese");
  });
});

describe("unscorableReasonLabel", () => {
  it("translates a known reason code", () => {
    expect(unscorableReasonLabel("insufficient_data")).toBe("os dados de mercado nunca chegaram");
  });

  it("falls back to a generic pt-BR string for an unknown reason, never the raw code", () => {
    expect(unscorableReasonLabel("scoring_failed")).toBe("não foi possível pontuar");
    expect(unscorableReasonLabel("engine_error:some_future_code")).toBe("não foi possível pontuar");
  });
});
