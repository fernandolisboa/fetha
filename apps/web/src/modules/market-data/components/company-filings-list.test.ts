import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { CompanyFilingsView } from "../company-filing-queries";
import { CompanyFilingsList } from "./company-filings-list";

vi.mock("@/components/fold", () => ({
  Fold: ({ title }: { title: ReactNode }) => createElement("button", null, title),
}));

const view = (count: number) =>
  ({
    loaded: true,
    mapped: true,
    freshness: null,
    filings: Array.from({ length: count }, (_, index) => ({
      protocol: String(index),
      deliveredOn: "2026-12-23",
      category: "material_fact",
      kind: null,
      subject: `Assunto ${String(index)}`,
      documentUrl: "https://example.com/doc",
    })),
  }) as unknown as CompanyFilingsView;

const render = (count: number) =>
  renderToStaticMarkup(createElement(CompanyFilingsList, { view: view(count) }));

describe("CompanyFilingsList", () => {
  it("shows five events and folds the rest", () => {
    const html = render(8);

    expect(html).toContain("Assunto 4");
    expect(html).not.toContain("Assunto 5");
    expect(html).toContain("Ver mais 3");
  });

  it("offers no fold for five or fewer", () => {
    expect(render(5)).not.toContain("<button");
  });
});
