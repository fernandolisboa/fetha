import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { PortfolioDistribution } from "../portfolio-service";
import { t } from "../strings";
import { DistributionsPanel, type DistributionsPanelProps } from "./distributions-panel";

const row = (kind: PortfolioDistribution["kind"]): PortfolioDistribution => ({
  ticker: "ITUB4",
  kind,
  creditedOn: "2025-12-26",
  amountCentavos: 1500,
});

function markup(props: DistributionsPanelProps): string {
  return renderToStaticMarkup(createElement(DistributionsPanel, props));
}

const note = t.dashboard.distributions.paperFractionNote.slice(0, 20);

describe("DistributionsPanel fraction credits (#567)", () => {
  it("says how a simulated portfolio's fraction amount was priced", () => {
    const html = markup({ distributions: [row("fraction")], portfolioKind: "paper" });
    expect(html).toContain(note);
    expect(html).toContain("15,00");
  });

  it.each([
    ["a real portfolio's imported auction credit", "fraction", "real"],
    ["a simulated portfolio's dividend", "dividend", "paper"],
  ] as const)("says nothing for %s", (_case, kind, portfolioKind) => {
    expect(markup({ distributions: [row(kind)], portfolioKind })).not.toContain(note);
  });
});
