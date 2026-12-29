import type { Note, PortfolioValuation } from "@fetha/engine";

import { t } from "../strings";

const labels = t.dashboard.valuationNotes;
const tickerList = new Intl.ListFormat("pt-BR", { type: "conjunction" });

function unpricedTickers(valuation: PortfolioValuation): string[] {
  return [
    ...new Set([
      ...valuation.positions
        .filter((entry) => entry.price === null)
        .map((entry) => entry.position.ticker),
      ...valuation.operations
        .filter((entry) => entry.pricing.notes.some((note) => note.code === "no_market_price"))
        .map((entry) => entry.operation.underlying),
    ]),
  ];
}

function sentence(note: Note, valuation: PortfolioValuation): string {
  switch (note.code) {
    case "no_risk_profile":
      return labels.noRiskProfile;
    case "no_market_price": {
      const tickers = unpricedTickers(valuation);
      return tickers.length > 0
        ? labels.noMarketPriceFor(tickerList.format(tickers))
        : labels.noMarketPrice;
    }
    default:
      return labels.other;
  }
}

export function valuationNotes(valuation: PortfolioValuation): string[] {
  return [...new Set(valuation.notes.map((note) => sentence(note, valuation)))];
}
