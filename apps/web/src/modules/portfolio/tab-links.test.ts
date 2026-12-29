import { describe, expect, it } from "vitest";

import { portfolioHref, portfolioTabOf, portfolioTabs, portfolioTargetHref } from "./tab-links";

const real = { id: "r1", kind: "real" } as const;
const paper = { id: "p1", kind: "paper" } as const;

describe("portfolio tab links", () => {
  it("keeps the main tab slugless", () => {
    expect(portfolioHref(real)).toBe("/carteira");
    expect(portfolioHref(paper)).toBe("/carteira?carteira=p1");
  });

  it("combines the target tab with the portfolio", () => {
    expect(portfolioHref(real, "target")).toBe("/carteira?aba=alvo");
    expect(portfolioHref(paper, "target")).toBe("/carteira?carteira=p1&aba=alvo");
    expect(portfolioTargetHref("p1")).toBe("/carteira?carteira=p1&aba=alvo");
  });

  it("reads back every slug it writes", () => {
    for (const tab of portfolioTabs) {
      const url = new URL(portfolioHref(paper, tab), "http://test");
      expect(portfolioTabOf(url.searchParams.get("aba") ?? undefined)).toBe(tab);
    }
  });

  it("falls back to the main tab for an unknown or repeated slug", () => {
    expect(portfolioTabOf("nada")).toBe("positions");
    expect(portfolioTabOf(["alvo", "alvo"])).toBe("positions");
  });
});
