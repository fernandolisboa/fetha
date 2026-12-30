import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { t } from "../strings";

vi.mock("../portfolio-actions", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { FillsPanel } = await import("./fills-panel");

function costsCell(source: "manual" | "b3_import", costsCentavos: number): string {
  const html = renderToStaticMarkup(
    createElement(FillsPanel, {
      portfolioId: "p",
      openOperations: [],
      embedded: true,
      fills: [
        {
          id: "a",
          date: "03/03/2031",
          side: "buy",
          ticker: "PETR4",
          quantity: 100,
          price: "30.000000" as DecimalString,
          costsCentavos,
          source,
          operationLabel: null,
        },
      ],
    }),
  );
  const cell = new RegExp(`<td[^>]*data-label="${t.dashboard.fills.costs}"[^>]*>(.*?)</td>`);
  return cell.exec(html)?.[1] ?? "";
}

describe("the costs of a fill (#555)", () => {
  it("shows a dash named for a screen reader only when the import left them out", () => {
    const cell = costsCell("b3_import", 0);
    expect(cell).toContain(
      `<span aria-hidden="true" title="${t.dashboard.fills.costsUnknown}">—</span>`,
    );
    expect(cell).toContain(`<span class="sr-only">${t.dashboard.fills.costsUnknown}</span>`);
  });

  it("shows zero as money everywhere else", () => {
    expect(costsCell("manual", 0)).toMatch(/R\$\s0,00/);
    expect(costsCell("b3_import", 150)).toMatch(/R\$\s1,50/);
  });
});

describe("the selection count (#555)", () => {
  it("agrees in number", () => {
    expect(t.dashboard.fills.selected(1)).toBe("1 selecionada");
    expect(t.dashboard.fills.selected(2)).toBe("2 selecionadas");
  });
});
