import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import type { ForexDeskPair } from "../queries";
import { ForexPairList } from "./forex-pair-list";

const d = (value: string) => value as DecimalString;

const eurusd: ForexDeskPair = {
  pair: "EURUSD",
  pipSize: d("0.0001"),
  hasBars: true,
  history: { months: 10, complete: false },
  quote: {
    close: d("1.08512"),
    asOf: "2026-12-02T17:00:00.000Z",
    previousClose: d("1.08"),
    change: d("0.0047407407"),
  },
  reading: {
    session: "2026-12-01",
    close: d("1.08"),
    trend: { label: "up", smaShort: d("1.07"), smaLong: d("1.06") },
    momentum: { label: "neutral", rsi: d("55.25") },
    atr: d("0.00742"),
    atrPips: d("74.2"),
  },
  spreadHint: null,
};

function render(pairs: ForexDeskPair[]): string {
  return renderToStaticMarkup(createElement(ForexPairList, { pairs }));
}

describe("ForexPairList", () => {
  it("shows a pair's close, day change, reading, data age and history while short", () => {
    const html = render([eurusd]);
    expect(html).toContain("EUR/USD");
    expect(html).toContain("1,08512");
    expect(html).toContain("0,47%");
    expect(html).toContain("Alta");
    expect(html).toContain("55,3");
    expect(html).toContain("neutro");
    expect(html).toContain("74,2 pips");
    expect(html).toContain(">02/12/2026 14:00<");
    expect(html).not.toContain("dados de");
    expect(html).toContain("Histórico: 10 de 24 meses");
  });

  it("drops the history line once the pair's history is complete", () => {
    const html = render([{ ...eurusd, history: { months: 24, complete: true } }]);
    expect(html).not.toContain("Histórico:");
  });

  it("says a pair has no bar yet, and a short history gives no reading", () => {
    const html = render([
      { ...eurusd, pair: "USDJPY", hasBars: false, quote: null, reading: null },
      { ...eurusd, pair: "GBPUSD", reading: null },
    ]);
    expect(html).toContain("Nenhum candle deste par ainda.");
    expect(html).toContain("histórico curto");
  });
});
