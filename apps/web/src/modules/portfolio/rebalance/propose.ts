import {
  centavosSchema,
  decimalStringSchema,
  signedQuantitySchema,
  tickerSchema,
  type DecimalString,
  type Instant,
  type RebalanceTarget,
} from "@fetha/contracts";
import { engine, type RebalanceProposal } from "@fetha/engine";

import type { Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import { buildPortfolioMarketView, listedShareTickersAmong } from "@/modules/market-data";

import { loadPortfolio } from "../portfolio-service";
import type { PortfolioRef } from "../portfolios-repository";
import { buildProposeRebalanceInput, freeShares, sleeveTickers } from "./engine-input";

export type ProposeForPortfolioResult =
  | { ok: true; proposal: RebalanceProposal; shareTickers: ReadonlySet<string> }
  | { ok: false; reason: "unpriced" | "unavailable" };

// One price per ticker, the one `markToMarket` marks a position with at `at` (stale prices and
// corporate actions included), so the proposal and the Carteira show the same number. The
// quantity is irrelevant to a per-unit price.
async function markPrices(
  db: Database,
  tickers: readonly string[],
  at: Instant,
): Promise<Map<string, DecimalString | null>> {
  const view = await buildPortfolioMarketView(db, [...tickers], at);
  const marked = await engine.markToMarket({
    view,
    at,
    positions: tickers.map((ticker) => ({
      ticker: tickerSchema.parse(ticker),
      quantity: signedQuantitySchema.parse(1),
      averageCost: decimalStringSchema.parse("0"),
    })),
    operations: [],
    cash: centavosSchema.parse(0),
  });
  const prices = new Map<string, DecimalString | null>();
  if (!marked.ok) return prices;
  for (const position of marked.value.positions) {
    prices.set(position.position.ticker, position.price);
  }
  return prices;
}

export interface LedgerBalances {
  free: Map<string, number>;
  cash: number;
}

// The shares a rebalance may trade and the ledger's derived cash, read at `at`.
export async function ledgerBalances(
  db: Database,
  user: ScopedUser,
  portfolio: PortfolioRef,
  at: Instant,
): Promise<LedgerBalances> {
  const model = await loadPortfolio(db, user, portfolio, at);
  const free = freeShares(
    model.positions.map(({ holding, corporateActionNormalizationSkipped }) => ({
      ticker: holding.ticker,
      assetClass: holding.assetClass,
      quantity: holding.position.quantity,
      corporateActionNormalizationSkipped,
    })),
    model.operations.map((row) => ({
      underlying: row.operation.underlying,
      coveringShares: row.coveringShares,
    })),
  );
  return { free, cash: model.cash };
}

// docs/adr/0093 "Engine inputs come from the ledger and the reference data only".
export async function proposeForPortfolio(
  db: Database,
  user: ScopedUser,
  portfolio: PortfolioRef,
  target: RebalanceTarget,
  options: { at: Instant; band: string; contribution?: number },
): Promise<ProposeForPortfolioResult> {
  const { free: held, cash } = await ledgerBalances(db, user, portfolio, options.at);
  const tickers = sleeveTickers(target, held);
  const [prices, shareTickers] = await Promise.all([
    markPrices(db, tickers, options.at),
    listedShareTickersAmong(db, tickers),
  ]);
  const built = buildProposeRebalanceInput({
    target,
    held,
    prices,
    shareTickers,
    cash: Math.max(0, cash) + (options.contribution ?? 0),
    band: options.band,
  });
  if (!built.ok) return { ok: false, reason: "unpriced" };
  const proposed = await engine.proposeRebalance(built.input);
  if (!proposed.ok) return { ok: false, reason: "unavailable" };
  return { ok: true, proposal: proposed.value, shareTickers };
}
