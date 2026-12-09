import type { StoredRebalanceProposal } from "@fetha/contracts";

type ProposedTrade = Pick<
  StoredRebalanceProposal["trades"][number],
  "ticker" | "side" | "quantity" | "value" | "costs"
>;

// docs/adr/0093 "Stale proposals": "Aplicar" re-reads the ledger and refuses trades it no longer
// covers, a sell beyond the free shares or buys beyond the cash (floored at zero, as the proposal
// read it) plus the sells' net proceeds. Cash is checked at the proposal's own values and costs,
// not at Aplicar's prices, so only a changed ledger fails it, never a moved price.
export function outrunsLedger(args: {
  trades: readonly ProposedTrade[];
  free: ReadonlyMap<string, number>;
  cash: number;
}): boolean {
  const sold = new Map<string, number>();
  let available = Math.max(0, args.cash);
  for (const trade of args.trades) {
    if (trade.side === "sell") {
      sold.set(trade.ticker, (sold.get(trade.ticker) ?? 0) + trade.quantity);
      available += trade.value - trade.costs;
    } else {
      available -= trade.value + trade.costs;
    }
  }
  if (available < 0) return true;
  return [...sold].some(([ticker, quantity]) => quantity > (args.free.get(ticker) ?? 0));
}
