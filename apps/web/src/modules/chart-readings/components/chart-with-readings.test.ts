import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { marketDataT } from "@/modules/market-data/client";

import { ChartWithReadings } from "./chart-with-readings";

describe("ChartWithReadings", () => {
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
