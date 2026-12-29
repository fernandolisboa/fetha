import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { withCitedFacts } from "../cited-facts";
import { AnalysisPanel, type AnalysisPanelData } from "./analysis-panel";

describe("AnalysisPanel's cited data", () => {
  it("names each cited fact and words its coded value, never the path", () => {
    const analysis: Omit<AnalysisPanelData, "cited"> = {
      output: {
        thesis: "Tese",
        counterThesis: "Antítese",
        keyRisks: ["Risco"],
        maxLoss: "R$ 1,00",
        breakEvens: "R$ 1,00",
        invalidation: ["Nada"],
        confidence: { level: "low", justification: "Poucos dados" },
        inputsCited: ["pricing.legs.0.side", "pricing.limitBreaches.0"],
      },
      model: "claude-opus-5-5",
      promptVersion: "analysis@1",
      requestedAt: new Date("2026-10-09T18:00:00Z"),
      inputs: {
        subject: "contemplated_operation",
        facts: {
          pricing: { legs: [{ side: "buy" }], limitBreaches: ["maxPremiumBought"] },
        },
      },
    };
    const html = renderToStaticMarkup(
      createElement(AnalysisPanel, {
        analysis: withCitedFacts(analysis),
      }),
    );
    expect(html).toContain("Lote · Pernas · #1 · Lado");
    expect(html).toContain("Compra");
    expect(html).toContain("Prêmio máximo comprado em opções");
    expect(html).not.toContain("pricing.legs");
    expect(html).not.toContain("maxPremiumBought");
  });
});
