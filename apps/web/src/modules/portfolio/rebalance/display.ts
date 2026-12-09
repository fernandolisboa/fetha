import type { Ticker, TradeMarket } from "@fetha/contracts";

// B3 lists the fractional market of a share under its ticker plus "F" (ADR-0086 Consequences).
export function tradeTicker(trade: { ticker: Ticker; market: TradeMarket }): string {
  return trade.market === "fractional" ? `${trade.ticker}F` : trade.ticker;
}
