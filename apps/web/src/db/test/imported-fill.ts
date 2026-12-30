import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";

import type { NewFill } from "@/modules/portfolio/portfolio-repository";

export function importKey(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
}

// A fill as the B3 import writes it: no costs, keyed.
export function importedFill(trade: {
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  price: string;
  session: string;
  expiry?: string;
}): NewFill {
  return {
    ticker: tickerSchema.parse(trade.ticker),
    assetClass: trade.expiry ? "option" : "stock",
    side: trade.side,
    quantity: trade.quantity,
    price: decimalStringSchema.parse(trade.price),
    session: sessionDateSchema.parse(trade.session),
    costsCentavos: 0,
    expiry: trade.expiry ? sessionDateSchema.parse(trade.expiry) : null,
    source: "b3_import",
    importKey: importKey(),
  };
}
