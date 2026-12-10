import type { Ticker, TradeMarket } from "@fetha/contracts";

import { formatQuantity } from "@/lib/format/quantity";

import { t } from "./strings";

// B3 lists the fractional market of a share under its ticker plus "F" (ADR-0086 Consequences).
export function tradeTicker(trade: { ticker: Ticker; market: TradeMarket }): string {
  return trade.market === "fractional" ? `${trade.ticker}F` : trade.ticker;
}

interface SummarizedTrade {
  ticker: Ticker;
  side: "buy" | "sell";
  market: TradeMarket;
  quantity: number;
}

// "vender 100 ITUB4, comprar 37 WEGE3" (docs/adr/0093 "/sinais").
export function tradeSummary(trades: readonly SummarizedTrade[]): string {
  return trades
    .map((trade) => {
      const quantity = formatQuantity(trade.quantity);
      const ticker = tradeTicker(trade);
      return trade.side === "sell" ? t.inbox.sell(quantity, ticker) : t.inbox.buy(quantity, ticker);
    })
    .join(", ");
}
