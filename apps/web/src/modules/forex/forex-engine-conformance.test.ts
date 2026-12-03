import { describe, expect, it } from "vitest";
import { forexUnitsSchema, type ForexAccountCurrency, type Instant } from "@fetha/contracts";
import { engine, type MarketView } from "@fetha/engine";

import { buildForexView, conversionCandidates } from "./forex-view";
import type { ForexPair } from "./forex-types";
import { defaultPipSize } from "./pair-reading";

// `conversionCandidates` and `defaultPipSize` copy engine rules (ADR-0088 sections 3 and 5) the
// engine does not export; these keep the copies in step with the engine's own behaviour.

const AT = "2026-12-02T14:00:00.000Z" as Instant;

function viewWithOnly(pair: ForexPair, accountCurrency: ForexAccountCurrency): MarketView {
  const view = buildForexView({
    pair,
    timeframe: "60m",
    until: new Date(AT),
    source: "twelve_data",
    accountCurrency,
    hourly: new Map(),
  });
  const price = pair.slice(3) === "JPY" ? "150.123" : "1.08512";
  return {
    ...view,
    candles: [
      {
        ticker: pair,
        timeframe: "60m",
        session: "2026-12-02",
        asOf: AT,
        open: price,
        high: price,
        low: price,
        close: price,
        tradedQuantity: 0,
      } as MarketView["candles"][number],
    ],
  };
}

function price(pair: ForexPair, accountCurrency: ForexAccountCurrency) {
  return engine.priceForexOperation({
    view: viewWithOnly(pair, accountCurrency),
    at: AT,
    account: { currency: accountCurrency },
    instrument: { pair },
    side: "buy",
    size: { kind: "units", units: forexUnitsSchema.parse(1000) },
  });
}

const routes: [ForexPair, ForexAccountCurrency][] = [
  ["EURJPY", "USD"],
  ["EURUSD", "BRL"],
  ["GBPCHF", "EUR"],
  ["AUDNZD", "CAD"],
  ["USDJPY", "GBP"],
  ["EURGBP", "JPY"],
];

describe("conversionCandidates against the engine", () => {
  it.each(routes)(
    "%s in a %s account: the engine asks for these candidates, in order, besides the pair",
    async (pair, currency) => {
      const priced = await price(pair, currency);
      expect(priced.ok).toBe(false);
      if (priced.ok) return;
      expect(priced.error.code).toBe("insufficient_data");
      if (priced.error.code !== "insufficient_data") return;
      // The view carries the pair itself at the strategy's timeframe (docs/adr/0090 section 11),
      // so the copy leaves it out of the hourly candidates the engine may also list it among.
      expect(priced.error.needed.instruments.filter((instrument) => instrument !== pair)).toEqual(
        conversionCandidates(pair, currency),
      );
    },
  );
});

describe("defaultPipSize against the engine", () => {
  it.each([
    ["EURUSD", "USD"],
    ["USDJPY", "JPY"],
  ] as [ForexPair, ForexAccountCurrency][])("%s", async (pair, currency) => {
    const priced = await price(pair, currency);
    expect(priced.ok).toBe(true);
    if (!priced.ok) return;
    expect(priced.value.pipSize).toBe(defaultPipSize(pair));
  });
});
