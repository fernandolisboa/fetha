import {
  centavosSchema,
  type Centavos,
  type DecimalString,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";

import { fillAmountCentavos } from "../bookkeeping";

// The monthly exemption on gains from share sales in the spot market (Lei 11.033/2004, art. 3º,
// I): R$ 20.000,00 of sales per calendar month. ETFs, FIIs and BDRs are not covered.
export const MONTHLY_SHARE_SALES_EXEMPTION_CENTAVOS = 2_000_000;

interface SoldFill {
  ticker: Ticker;
  side: "buy" | "sell";
  session: SessionDate;
  quantity: number;
  price: DecimalString;
}

interface ProposedTrade {
  ticker: Ticker;
  side: "buy" | "sell";
  value: number;
}

export interface ShareSalesWarning {
  monthSales: Centavos;
  proposalSales: Centavos;
  total: Centavos;
  exceeds: boolean;
}

// docs/adr/0093 "Tax warning": a sum and a flag, never a tax figure.
export function shareSalesWarning(input: {
  month: string;
  fills: readonly SoldFill[];
  trades: readonly ProposedTrade[];
  isShare: (ticker: Ticker) => boolean;
}): ShareSalesWarning {
  const monthSales = input.fills
    .filter(
      (fill) =>
        fill.side === "sell" &&
        fill.session.startsWith(`${input.month}-`) &&
        input.isShare(fill.ticker),
    )
    .reduce((sum, fill) => sum + fillAmountCentavos(fill), 0);
  const proposalSales = input.trades
    .filter((trade) => trade.side === "sell" && input.isShare(trade.ticker))
    .reduce((sum, trade) => sum + trade.value, 0);
  const total = monthSales + proposalSales;
  return {
    monthSales: centavosSchema.parse(monthSales),
    proposalSales: centavosSchema.parse(proposalSales),
    total: centavosSchema.parse(total),
    exceeds: total > MONTHLY_SHARE_SALES_EXEMPTION_CENTAVOS,
  };
}
