import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PlanOrdersTable } from "./plan-orders-table";

type Props = Parameters<typeof PlanOrdersTable>[0];

const legs = [
  { leg: { role: "call", side: "buy", ticker: "PETRA350", quantity: 1100 }, limitPrice: "1.25" },
  { leg: { role: "call", side: "sell", ticker: "PETRA370", quantity: 1100 }, limitPrice: "0.45" },
] as unknown as Props["legs"];

const html = renderToStaticMarkup(
  createElement(PlanOrdersTable, { legs, seriesByTicker: {} as Props["seriesByTicker"] }),
);
const headers = [...html.matchAll(/<th\b[^>]*>(.*?)<\/th>/g)].map((match) => match[1]);
const rows = [...(html.split("<tbody")[1] ?? "").matchAll(/<tr\b[^>]*>(.*?)<\/tr>/g)].map((row) =>
  [...(row[1] ?? "").matchAll(/<td\b([^>]*)>/g)].map((cell) => cell[1] ?? ""),
);

describe("PlanOrdersTable", () => {
  it("has one header per cell in every row", () => {
    expect(headers).toHaveLength(5);
    expect(rows).toHaveLength(2);
    for (const cells of rows) expect(cells).toHaveLength(headers.length);
  });

  it("puts each cell under the header its own label names", () => {
    for (const cells of rows) {
      expect(cells[0]).toContain('data-stack="title"');
      cells.slice(1).forEach((attributes, index) => {
        expect(attributes).toContain(`data-label="${String(headers[index + 1])}"`);
      });
    }
  });
});
