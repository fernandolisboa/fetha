import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { ExecuteProposalDialog } from "../rebalance/components/execute-proposal-dialog";
import { RecordFillDialog } from "./record-fill-dialog";
import { SettlementLegs, type SettlementLegView } from "./settlement-dialog";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));
vi.mock("@/components/ui/dialog", () => {
  const Inline = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
  return {
    Dialog: Inline,
    DialogContent: Inline,
    DialogDescription: Inline,
    DialogFooter: Inline,
    DialogHeader: Inline,
    DialogTitle: Inline,
    DialogTrigger: () => null,
  };
});

function input(html: string, id: string): string {
  const tag = html.match(/<input[^>]*>/g)?.find((candidate) => candidate.includes(`id="${id}"`));
  if (!tag) throw new Error(`no input ${id}`);
  return tag;
}

const REQUIRED = /\srequired=""/;

describe("the cost of a settlement leg", () => {
  const leg: SettlementLegView = {
    ticker: "PETRA30",
    role: "call",
    side: "sell",
    quantity: 100,
    price: "30" as DecimalString,
    strike: "30" as DecimalString,
    intrinsicValue: "1" as DecimalString,
    proposed: "assigned",
    cashSettlementValue: null,
    defaultCostsCentavos: null,
  };
  const other: SettlementLegView = { ...leg, ticker: "PETRA32" };

  function render({
    costs = ["", "1,00"],
    outcome = "assigned",
    paper = false,
    costsMissing = false,
  }: {
    costs?: [string, string];
    outcome?: "assigned" | "expired_worthless";
    paper?: boolean;
    costsMissing?: boolean;
  }): string {
    return renderToStaticMarkup(
      createElement(SettlementLegs, {
        legs: [leg, other],
        choices: {
          PETRA30: { outcome, price: "30,00", costs: costs[0] },
          PETRA32: { outcome, price: "30,00", costs: costs[1] },
        },
        paper,
        costsMissing,
        onChange: () => undefined,
      }),
    );
  }

  it("has a visible label, no placeholder and a hint that says 0,00 means none", () => {
    const html = render({});
    expect(html).toMatch(/<label[^>]*for="settlement-PETRA30-costs"[^>]*>Custos/);
    expect(html).toContain("digite 0,00");
    const costs = input(html, "settlement-PETRA30-costs");
    expect(costs).not.toContain('placeholder="');
    expect(costs).not.toContain('aria-invalid="');
    expect(costs).toContain('aria-describedby="settlement-costs-hint"');
  });

  it("is marked only where it is blank once the settlement was refused for it", () => {
    const html = render({ costsMissing: true });
    expect(input(html, "settlement-PETRA30-costs")).toContain('aria-invalid="true"');
    expect(input(html, "settlement-PETRA32-costs")).not.toContain('aria-invalid="');
  });

  it("follows the default model on paper and is not asked for when every leg expires worthless", () => {
    expect(render({ paper: true })).toContain("modelo de custos padrão");
    expect(render({ paper: true })).not.toContain("digite 0,00");
    const worthless = render({ outcome: "expired_worthless", costsMissing: true });
    expect(worthless).not.toContain("settlement-costs-hint");
    expect(worthless).not.toContain('aria-invalid="true"');
  });
});

describe("the cost of a recorded fill", () => {
  function render(paper: boolean): string {
    return renderToStaticMarkup(
      createElement(RecordFillDialog, {
        today: "2026-12-30",
        portfolioId: "portfolio-1",
        paperSessions: paper ? { latestClosed: "2026-12-29", today: null } : null,
      }),
    );
  }

  it("is required on the real portfolio, with the hint and no placeholder", () => {
    const html = render(false);
    const costs = input(html, "fill-costs");
    expect(costs).toMatch(REQUIRED);
    expect(costs).not.toContain('placeholder="');
    expect(html).toContain("digite 0,00");
  });

  it("may stay blank on a paper portfolio, without looking like zero", () => {
    const html = render(true);
    const costs = input(html, "fill-costs");
    expect(costs).not.toMatch(REQUIRED);
    expect(costs).not.toContain('placeholder="');
    expect(html).not.toContain("digite 0,00");
  });
});

describe("the cost of an executed rebalance trade", () => {
  it("is required, except on a trade left out at quantity 0", () => {
    const trade = { label: "PETR4", ticker: "PETR4", side: "buy" as const, price: "30,00" };
    const html = renderToStaticMarkup(
      createElement(ExecuteProposalDialog, {
        proposalId: "proposal-1",
        today: "2026-12-30",
        trades: [
          { ...trade, key: "kept", quantity: 100 },
          { ...trade, key: "left-out", quantity: 0 },
        ],
      }),
    );
    expect(input(html, "rebalance-costs-kept")).toMatch(REQUIRED);
    expect(input(html, "rebalance-costs-kept")).not.toContain('placeholder="');
    expect(input(html, "rebalance-costs-left-out")).not.toMatch(REQUIRED);
    expect(html).toContain("digite 0,00");
  });
});
