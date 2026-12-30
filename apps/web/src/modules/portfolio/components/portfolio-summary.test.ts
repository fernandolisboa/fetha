import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { PortfolioReadModel } from "../portfolio-service";
import { t } from "../strings";
import { PortfolioDashboard } from "./portfolio-dashboard";
import { PortfolioSummary } from "./portfolio-summary";

function model(overrides: Record<string, unknown> = {}): PortfolioReadModel {
  return {
    portfolio: { id: "portfolio-1", kind: "real", archivedAt: null },
    cash: 123_456,
    valuation: null,
    greeks: null,
    unknownSeries: [],
    expiredHoldings: [],
    pendingSettlements: [],
    operations: [],
    fills: [],
    positions: [],
    distributions: [],
    pendingFractions: [],
    ...overrides,
  } as unknown as PortfolioReadModel;
}

function markup(overrides: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(createElement(PortfolioSummary, { model: model(overrides) }));
}

function equityOf(html: string): string {
  const after = html.slice(html.indexOf(t.dashboard.stats.equity));
  return after.slice(0, after.indexOf(t.dashboard.stats.cash)).replace(/<[^>]*>/g, " ");
}

describe("PortfolioSummary equity", () => {
  it("is the cash when nothing is held", () => {
    const html = markup();
    expect(equityOf(html)).toContain("1.234,56");
    expect(html).not.toContain(t.dashboard.equityUnknown);
  });

  it.each([
    ["the valuation failed", { valuation: { ok: false, error: { code: "invalid_input" } } }],
    ["only an unknown series is held", { unknownSeries: [{ ticker: "PETRA1" }] }],
    ["only an expired holding is held", { expiredHoldings: [{}] }],
  ])("is not stated when %s", (_case, overrides) => {
    const html = markup(overrides);
    expect(equityOf(html)).toContain("—");
    expect(equityOf(html)).not.toContain("1.234,56");
    expect(html).toContain(t.dashboard.equityUnknown);
  });
});

describe("PortfolioSummary holdings left out of equity", () => {
  const valuation = {
    ok: true,
    value: {
      totals: { equity: 500_000, unrealizedPnl: 0 },
      limitBreaches: [],
      notes: [],
    },
  };

  it.each([
    ["an unknown series", { unknownSeries: [{ ticker: "PETRA1" }] }],
    ["an expired holding", { expiredHoldings: [{}] }],
    ["an operation awaiting settlement", { pendingSettlements: [{}] }],
  ])("says equity does not include %s", (_case, overrides) => {
    const html = markup({ valuation, ...overrides });
    expect(equityOf(html)).toContain("5.000,00");
    expect(html).toContain(t.dashboard.equityExcludes);
  });

  it("says nothing when everything held is in the total", () => {
    expect(markup({ valuation })).not.toContain(t.dashboard.equityExcludes);
  });
});

describe("PortfolioSummary holdings counted at the recorded quantity (#505)", () => {
  const valuation = {
    ok: true,
    value: { totals: { equity: 500_000, unrealizedPnl: 0 }, limitBreaches: [], notes: [] },
  };
  const position = (ticker: string, skipped: boolean) => ({
    holding: { ticker },
    corporateActionNormalizationSkipped: skipped,
  });

  it("names each ticker that could not be adjusted", () => {
    const html = markup({
      valuation,
      positions: [position("ITUB4", true), position("PETR4", false), position("DIRR3", true)],
    });
    expect(html).toContain(t.dashboard.equityNotAdjusted("ITUB4, DIRR3"));
  });

  it("says nothing when every holding is adjusted", () => {
    const html = markup({ valuation, positions: [position("PETR4", false)] });
    expect(html).not.toContain(t.dashboard.equityNotAdjusted("PETR4").slice(0, 12));
  });
});

describe("PortfolioSummary fractions awaiting auction (#564)", () => {
  const pendingFractions = [{ ticker: "ITUB4", exDate: "2025-12-26", fraction: "0.5" }];
  const list = "0,5 ITUB4 (26/12/2025)";

  it("names each fraction equity leaves out and how its cash comes in", () => {
    const html = markup({ pendingFractions });
    expect(html).toContain(t.dashboard.pendingFractions(list));
  });

  it("says a simulated portfolio never receives it", () => {
    const html = markup({
      pendingFractions,
      portfolio: { id: "portfolio-2", kind: "paper", archivedAt: null },
    });
    expect(html).toContain(t.dashboard.pendingFractionsPaper(list));
  });

  it("says nothing with no fraction pending", () => {
    expect(markup()).not.toContain("leilão");
  });
});

describe("PortfolioDashboard", () => {
  it("remounts its stateful panels when the portfolio changes", () => {
    const element = PortfolioDashboard({
      model: model(),
      today: "2026-10-09",
      rollSessionDefault: "2026-10-09",
    });
    expect(element.key).toBe("portfolio-1");
  });
});
