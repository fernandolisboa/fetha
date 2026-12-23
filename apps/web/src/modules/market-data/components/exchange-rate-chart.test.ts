import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ExchangeRateChart } from "./exchange-rate-chart";

const rateLine = vi.hoisted(() => vi.fn<(props: Record<string, unknown>) => null>(() => null));

vi.mock("./rate-line-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./rate-line-chart")>()),
  RateLineChart: rateLine,
}));

const point = {
  date: sessionDateSchema.parse("2026-12-22"),
  value: decimalStringSchema.parse("5.0000"),
};

const legend = (averages: number[], levels: number, ranged = false) =>
  renderToStaticMarkup(
    createElement(ExchangeRateChart, {
      points: [],
      averages: ([20, 50, 200] as const).map((length) => ({
        length,
        points: averages.includes(length) ? [point] : [],
      })),
      levels: Array.from({ length: levels }, () => ({
        role: "support" as const,
        rate: point.value,
      })),
      expected: ranged ? { lines: [], ahead: [] } : null,
    }),
  );

describe("the legend of the exchange-rate chart", () => {
  it("lists every line drawn, all on", () => {
    const html = legend([20, 50, 200], 1);
    for (const name of ["Média 20", "Média 50", "Média 200", "Suportes e resistências"]) {
      expect(html).toContain(name);
    }
    for (const token of ["--greek-gamma", "--greek-vega", "--greek-theta", "--muted"]) {
      expect(html).toContain(`var(${token})`);
    }
    expect(html.match(/aria-checked="true"/g)).toHaveLength(4);
  });

  it("hands the expected range's lines and future dates to the line chart", () => {
    const expected = { lines: [], ahead: [point.date] };
    renderToStaticMarkup(
      createElement(ExchangeRateChart, { points: [], averages: [], levels: [], expected }),
    );

    expect(rateLine.mock.lastCall?.[0]).toMatchObject({
      expectedLines: expected.lines,
      ahead: expected.ahead,
    });
  });

  it("adds the expected range when there is one to draw, on too", () => {
    const html = legend([], 0, true);

    expect(html).toContain("Faixa esperada");
    expect(html).toContain("var(--greek-delta)");
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(legend([], 0)).not.toContain("Faixa esperada");
  });

  it("leaves out an average with no value yet, and the levels when there are none", () => {
    const html = legend([20], 0);
    expect(html).toContain("Média 20");
    expect(html).not.toContain("Média 50");
    expect(html).not.toContain("Média 200");
    expect(html).not.toContain("Suportes e resistências");
  });
});
