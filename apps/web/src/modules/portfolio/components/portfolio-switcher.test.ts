import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../portfolios-actions", () => ({
  archivePaperPortfolioAction: vi.fn(),
  createPaperPortfolioAction: vi.fn(),
  renamePaperPortfolioAction: vi.fn(),
  restorePaperPortfolioAction: vi.fn(),
}));

import { MAX_STARTING_CASH_CENTAVOS } from "../portfolio-capital";
import { PortfolioSwitcher } from "./portfolio-switcher";

describe("PortfolioSwitcher (docs/adr/0085 'Starting cash')", () => {
  it("shows the largest starting cash a paper portfolio accepts, to the centavo", () => {
    const html = renderToStaticMarkup(
      createElement(PortfolioSwitcher, {
        portfolios: [
          { id: "real", kind: "real", name: "", startingCashCentavos: null, archived: false },
          {
            id: "paper",
            kind: "paper",
            name: "Bilionária",
            startingCashCentavos: MAX_STARTING_CASH_CENTAVOS,
            archived: false,
          },
        ],
        selectedId: "paper",
        deleteAction: vi.fn(),
      }),
    );
    expect(html).toContain("R$ 1.000.000.000,00");
  });
});
