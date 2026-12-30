import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { standaloneLink } from "@/components/text-link";

import { parseSnapshotRow } from "../ranking-view";
import { CompanyFundamentalsPanel } from "./company-fundamentals-panel";

const company = parseSnapshotRow({
  cnpj: "33000167000101",
  session: "2026-12-02",
  companyName: "Aaaa S.A.",
  tickers: ["AAAA3"],
  documentUrl: "https://example.test/document",
  reading: {
    company: "33000167000101",
    sector: "other",
    status: "computed",
    ticker: "AAAA3",
    statement: {
      form: "quarterly",
      periodEnd: "2026-09-30",
      version: 1,
      basis: "consolidated",
      asOf: "2026-11-13T03:00:00.000Z",
    },
    ebit: 100_000_00,
    marketCap: 900_000_00,
    enterpriseValue: 1_000_000_00,
    capitalEmployed: 500_000_00,
    earningsYield: "0.1",
    returnOnCapital: "0.2",
    evToEbit: "10",
    averageDailyTradedValue: 2_000_000_00,
    flags: [],
  },
});

describe("CompanyFundamentalsPanel", () => {
  if (!company) throw new Error("the reading fixture no longer parses");
  const html = renderToStaticMarkup(
    createElement(CompanyFundamentalsPanel, { fundamentals: company }),
  );

  it("gives the link to the filing a full touch target", () => {
    const link = /<a href="https:\/\/example\.test\/document"[^>]*>/.exec(html)?.[0];

    for (const name of standaloneLink.split(" ")) expect(link).toContain(name);
  });

  it("writes its ratios with two decimals", () => {
    expect(html).toContain("10,00%");
    expect(html).toContain("20,00%");
  });
});
