import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { ExecuteProposalDialog } from "../rebalance/components/execute-proposal-dialog";
import { OrdersList } from "../roll/components/roll-dialog";
import { BackdatedSimulationDialog } from "./backdated-simulation-dialog";
import { deleteFillSummary } from "./fills-panel";
import { SettlementDialog } from "./settlement-dialog";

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

describe("order quantities", () => {
  it("are grouped in the settlement review", () => {
    const html = renderToStaticMarkup(
      createElement(SettlementDialog, {
        portfolioId: "portfolio-1",
        operationId: "operation-1",
        underlying: "PETR4",
        expiry: "16/10/2026",
        underlyingClose: "31.00" as DecimalString,
        basis: "x",
        paper: false,
        legs: [
          {
            ticker: "PETRJ300",
            role: "call",
            side: "buy",
            quantity: 1000,
            price: null,
            strike: null,
            intrinsicValue: null,
            proposed: "expired_worthless",
            cashSettlementValue: null,
            defaultCostsCentavos: null,
          },
        ],
      }),
    );
    expect(html).toContain(">1.000<");
  });

  it("are grouped in the backdated simulation's legs", () => {
    const html = renderToStaticMarkup(
      createElement(BackdatedSimulationDialog, {
        source: { kind: "legs", legs: [{ ticker: "PETR4", side: "buy", quantity: 1000 }] },
        paperPortfolios: [],
        bounds: { first: "2024-01-02", last: "2026-10-09" },
      }),
    );
    expect(html).toContain("+1.000 PETR4");
  });

  it("are grouped in the roll, with the stale price's session in Brazilian form", () => {
    const html = renderToStaticMarkup(
      createElement(OrdersList, {
        title: "Ordens",
        orders: [
          {
            action: "close",
            side: "sell",
            ticker: "PETRJ300",
            quantity: 1000,
            price: null,
            stale: { session: "2026-10-09" },
          } as never,
        ],
        edits: {},
        onChange: () => undefined,
      }),
    );
    expect(html).toContain(">1.000<");
    expect(html).toContain("09/10/2026");
    expect(html).not.toContain("2026-10-09");
  });

  it("are typed as text in the rebalance execution, so a dot is not read as a decimal", () => {
    const html = renderToStaticMarkup(
      createElement(ExecuteProposalDialog, {
        proposalId: "proposal-1",
        today: "2026-10-09",
        trades: [
          { key: "1", label: "PETR4", ticker: "PETR4", side: "buy", quantity: 1000, price: "1" },
        ],
      }),
    );
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('value="1.000"');
    expect(html).not.toContain('type="number"');
  });

  it("are named in the delete confirmation", () => {
    expect(
      deleteFillSummary({
        id: "fill-1",
        date: "15/09/2026",
        side: "buy",
        ticker: "PETR4",
        quantity: 1000,
        price: "30.00" as DecimalString,
        costsCentavos: 0,
        source: "manual",
        operationLabel: null,
      }),
    ).toBe("Compra de 1.000 PETR4 em 15/09/2026. Não dá para desfazer.");
  });
});
