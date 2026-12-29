import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AssetNextSteps } from "./asset-next-steps";

vi.mock("./add-to-watchlist-button", () => ({
  AddToWatchlistButton: () => createElement("button", null, "Adicionar à watchlist"),
}));

function render(props: Parameters<typeof AssetNextSteps>[0]): string {
  return renderToStaticMarkup(createElement(AssetNextSteps, props));
}

describe("AssetNextSteps", () => {
  it("says whether the asset is followed and what watches it, and nothing else", () => {
    const html = render({ ticker: "PETR4", onWatchlist: true, hasActiveStrategy: false });

    expect(html).toContain("Está na sua watchlist");
    expect(html).toContain("/estrategias");
    expect(html).not.toContain("/carteira/nova-operacao");
    expect(html).not.toContain("<button");
  });

  it("offers to follow an asset that is not on the watchlist", () => {
    const html = render({ ticker: "PETR4", onWatchlist: false, hasActiveStrategy: false });

    expect(html).toContain("Adicionar à watchlist");
  });

  it("ADR-0062: an index keeps a builder link and no strategy sentence", () => {
    const html = render({
      ticker: "IBOV11",
      onWatchlist: true,
      hasActiveStrategy: false,
      isIndex: true,
    });

    expect(html).toContain('href="/carteira/nova-operacao?ticker=IBOV11"');
    expect(html).not.toContain("/estrategias");
  });
});
