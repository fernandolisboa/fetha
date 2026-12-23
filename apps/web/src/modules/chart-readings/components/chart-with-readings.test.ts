import { sessionDateSchema } from "@fetha/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { marketDataT } from "@/modules/market-data/client";

import { ChartWithReadings } from "./chart-with-readings";

const candleChart = vi.hoisted(() => vi.fn<(props: Record<string, unknown>) => null>(() => null));

vi.mock("@/modules/market-data/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/market-data/client")>()),
  CandleChart: candleChart,
}));

describe("ChartWithReadings", () => {
  it("hands the future sessions to the candle chart", () => {
    const ahead = [sessionDateSchema.parse("2026-12-23")];

    renderToStaticMarkup(
      createElement(ChartWithReadings, {
        candles: [],
        drawings: [],
        ahead,
        adjustedHref: null,
        priceControl: null,
      }),
    );

    expect(candleChart.mock.lastCall?.[0]).toMatchObject({ ahead });
  });

  it("opens with a named toolbar, candles selected and the price control beside it", () => {
    const html = renderToStaticMarkup(
      createElement(ChartWithReadings, {
        candles: [],
        drawings: [],
        adjustedHref: null,
        priceControl: createElement("span", { "data-price-control": true }),
      }),
    );

    expect(html).toContain(`aria-label="${marketDataT.instrument.chartModeLabel}"`);
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)<\/button>/g)];
    expect(tabs.map(([, label]) => label)).toEqual(
      Object.values(marketDataT.instrument.chartModes),
    );
    expect(tabs.filter(([tab]) => tab.includes('aria-selected="true"')).map(([, l]) => l)).toEqual([
      marketDataT.instrument.chartModes.candles,
    ]);
    expect(html).toContain("data-price-control");
  });
});
