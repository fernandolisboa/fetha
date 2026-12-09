import { fillAmountCentavos } from "../bookkeeping";
import type { FillAmounts } from "../fill-validation";
import type { FillSide } from "../schema";

interface PricedFill extends FillAmounts {
  ticker: string;
  side: FillSide;
  quantity: number;
}

// docs/adr/0093 "Stale proposals": "Aplicar" re-reads the ledger and refuses fills it no longer
// covers, a sell beyond the free shares or buys beyond the cash (floored at zero, as the proposal
// read it) plus the sells' net proceeds.
export function outrunsLedger(args: {
  fills: readonly PricedFill[];
  free: ReadonlyMap<string, number>;
  cash: number;
}): boolean {
  const sold = new Map<string, number>();
  let available = Math.max(0, args.cash);
  for (const fill of args.fills) {
    const amount = fillAmountCentavos(fill);
    if (fill.side === "sell") {
      sold.set(fill.ticker, (sold.get(fill.ticker) ?? 0) + fill.quantity);
      available += amount - fill.costsCentavos;
    } else {
      available -= amount + fill.costsCentavos;
    }
  }
  if (available < 0) return true;
  return [...sold].some(([ticker, quantity]) => quantity > (args.free.get(ticker) ?? 0));
}
