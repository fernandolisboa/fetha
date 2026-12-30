import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { RollOrder } from "../roll-proposal";

vi.mock("../roll-actions", () => ({ buildRollProposalAction: vi.fn(), recordRollAction: vi.fn() }));

const { OrdersList } = await import("./roll-dialog");

const order = {
  action: "close",
  ticker: "PETRA30",
  side: "buy",
  quantity: 100,
  price: "1.50",
  stale: null,
} as unknown as RollOrder;

function render(costs: string, costsMissing: boolean): string {
  return renderToStaticMarkup(
    createElement(OrdersList, {
      title: "Ordens de encerramento",
      orders: [order],
      edits: { "close:PETRA30": { price: "1,50", costs } },
      costsMissing,
      onChange: () => undefined,
    }),
  );
}

describe("OrdersList", () => {
  it("labels both inputs visibly, keeping their accessible names, with no placeholder", () => {
    const html = render("", false);
    expect(html).toMatch(/<label[^>]*for="roll-close-PETRA30-price"[^>]*>Preço</);
    expect(html).toMatch(/<label[^>]*for="roll-close-PETRA30-costs"[^>]*>Custos \(R\$\)</);
    expect(html).toContain('aria-label="Custos (R$) PETRA30"');
    expect(html).not.toContain('placeholder="');
    expect(html).not.toContain('aria-invalid="');
  });

  it("marks a blank cost invalid once the roll was refused for it, until filled", () => {
    expect(render("", true)).toContain('aria-invalid="true"');
    expect(render("0,00", true)).not.toContain('aria-invalid="true"');
  });
});
