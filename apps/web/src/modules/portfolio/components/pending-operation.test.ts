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
    const hint = t.dashboard.settlements.missingFillHint.replaceAll('"', "&quot;");
    expect(render(model(operations, null, true))).toContain(hint);
    expect(render(model(operations, new Date(), true))).not.toContain(hint);
  });
});
