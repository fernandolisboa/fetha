import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { OperationRecord } from "../portfolio-repository";
import type { OperationRow, PortfolioReadModel } from "../portfolio-service";
import { t } from "../strings";

vi.mock("../portfolio-actions", () => ({
  confirmAllSettlementsAction: vi.fn(),
  confirmSettlementAction: vi.fn(),
  deleteFillAction: vi.fn(),
  groupFillsAction: vi.fn(),
  ungroupOperationAction: vi.fn(),
  ungroupOperationAndLeaveAction: vi.fn(),
}));
vi.mock("../roll/roll-actions", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: vi.fn(),
}));

const { openOperationOptions, PortfolioDashboard } = await import("./portfolio-dashboard");

function row(
  id: string,
  status: OperationRecord["status"],
  pendingSettlement: boolean,
): OperationRow {
  return {
    operation: {
      id,
      underlying: `${id}4`,
      status,
      expiry: "2026-10-16",
      openedAt: "2026-09-01",
      closedAt: null,
      rolledFromOperationId: null,
    },
    state: null,
    heldExpiry: null,
    valuation: null,
    entryPayoff: { kind: "unpriced" },
    pendingSettlement,
    legSeries: {},
    currentLegs: [],
    realized: null,
    coveringShares: 0,
  };
}

function model(
  operations: OperationRow[],
  archivedAt: Date | null = null,
  pending = false,
): PortfolioReadModel {
  return {
    portfolio: { id: "p", kind: "real", name: "Real", archivedAt },
    positions: [],
    unknownSeries: [],
    expiredHoldings: [],
    operations,
    fills: [],
    distributions: [],
    pendingSettlements: pending
      ? [
          {
            operation: operations[0]?.operation,
            state: { expiry: "2026-10-16", legs: [] },
            basis: "x",
            proposal: null,
            closingQuantities: null,
          },
        ]
      : [],
  } as unknown as PortfolioReadModel;
}

function render(value: PortfolioReadModel): string {
  return renderToStaticMarkup(
    createElement(PortfolioDashboard, {
      model: value,
      today: "2026-10-20",
      rollSessionDefault: "2026-10-19",
      chatSlot: () => createElement("button", null, "chat-slot"),
    }),
  );
}

const ungroup = t.dashboard.operations.ungroup;

describe("openOperationOptions (#555)", () => {
  it("offers every open operation, naming the ones pending settlement", () => {
    const options = openOperationOptions(
      model([row("OPEN", "open", false), row("PEND", "open", true), row("DONE", "closed", false)]),
    );
    expect(options).toEqual([
      { id: "OPEN", label: "OPEN4 · 01/09/2026" },
      {
        id: "PEND",
        label: `PEND4 · 01/09/2026 · ${t.dashboard.operations.pendingSettlement}`,
      },
    ]);
  });
});

describe("the actions of a pending row (#555)", () => {
  it("offers only to ungroup", () => {
    const html = render(model([row("PEND", "open", true)]));
    expect(html).toContain(ungroup);
    expect(html).not.toContain("chat-slot");
  });

  it("offers nothing, and no empty row, in an archived portfolio", () => {
    const html = render(model([row("PEND", "open", true)], new Date()));
    expect(html).not.toContain(ungroup);
    expect(html).not.toContain("colSpan");
  });

  it("says where to add a missing fill before confirming, unless archived", () => {
    const operations = [row("PEND", "open", true)];
    const { before, link, after } = t.dashboard.settlements.missingFillHint;
    const hint = `${before}${link}${after}`;
    expect(render(model(operations, null, true))).toContain(hint);
    expect(render(model(operations, new Date(), true))).not.toContain(hint);
  });
});

describe("an expired holding outside any operation (#555)", () => {
  const holding = {
    ticker: "PETRJ300",
    expiry: "2026-10-16",
    position: { quantity: -100 },
  };
  const loose = (archivedAt: Date | null, operationTicker: string) =>
    ({
      ...model([row("PETR", "open", true)], archivedAt),
      expiredHoldings: [{ holding, fillIds: ["f"] }],
      fills: [
        {
          id: "g",
          operationId: "PETR",
          ticker: operationTicker,
          expiry: "2026-10-16",
          side: "buy",
          quantity: 100,
          price: "1.000000",
          session: "2026-09-01",
          costsCentavos: 0,
          source: "manual",
        },
      ],
    }) as unknown as PortfolioReadModel;
  const mayBelong = t.dashboard.settlements.ungroupedMayBelong("PETR4");

  it("says it may be the fill missing from the operation that holds the same series", () => {
    const html = render(loose(null, "PETRJ300"));
    expect(html).toContain(mayBelong);
    expect(html).toContain(t.dashboard.settlements.group);
  });

  it("keeps the plain hint for another series or an archived portfolio", () => {
    expect(render(loose(null, "PETRJ320"))).toContain(t.dashboard.settlements.ungroupedHint);
    expect(render(loose(new Date(), "PETRJ300"))).not.toContain(mayBelong);
  });
});

describe("PortfolioDashboard legs on today's basis (#505)", () => {
  it("lists the quantity of today, not the one recorded", () => {
    const leg = { role: "stock", side: "buy", ticker: "PETR4", quantity: 100, entryPrice: "30" };
    const value = {
      ...row("DIRR", "open", false),
      state: { legs: [leg], expiry: null },
      currentLegs: [{ ...leg, quantity: 300, entryPrice: "10" }],
    } as unknown as OperationRow;
    const html = render(model([value]));
    expect(html).toContain("+300 PETR4");
    expect(html).not.toContain("+100 PETR4");
  });
});
