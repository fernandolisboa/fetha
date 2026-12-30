import { Decimal } from "decimal.js";
import {
  B3_DEFAULT_COST_MODEL,
  centavosSchema,
  decimalStringSchema,
  quantitySchema,
  tickerSchema,
  type DecimalString,
  type RebalanceTarget,
} from "@fetha/contracts";
import type { ProposeRebalanceInput, RebalanceAsset } from "@fetha/engine";

import type { CoveringShares } from "../covering-shares";
import type { AssetClass } from "../schema";

// docs/adr/0093 "Engine inputs": B3 trades company shares and units in round lots of 100 with a
// fractional market below that; the registry carries no trading lot, so the share
// classification decides it.
const SHARE_ROUND_LOT = 100;
const OTHER_ROUND_LOT = 1;

export function roundLotOf(ticker: string, shareTickers: ReadonlySet<string>): number {
  return shareTickers.has(ticker) ? SHARE_ROUND_LOT : OTHER_ROUND_LOT;
}

interface HeldPosition {
  ticker: string;
  assetClass: AssetClass;
  quantity: number;
  corporateActionNormalizationSkipped: boolean;
}

interface OperationCover {
  underlying: string;
  coveringShares: CoveringShares;
}

// Shares a rebalance may trade: long stock positions, less the stock an operation's options hold
// (a covered call's shares). Options and those operations are the satellite. Cover that cannot be
// compared with the position locks the whole ticker.
export function freeShares(
  positions: readonly HeldPosition[],
  operations: readonly OperationCover[],
): Map<string, number> {
  const free = new Map<string, number>();
  for (const position of positions) {
    if (position.assetClass !== "stock") continue;
    let locked = 0;
    let unknown = false;
    for (const { underlying, coveringShares } of operations) {
      if (underlying !== position.ticker) continue;
      if (
        coveringShares === "unknown" ||
        (position.corporateActionNormalizationSkipped && coveringShares !== 0)
      ) {
        unknown = true;
      } else {
        locked += coveringShares;
      }
    }
    const quantity = position.quantity - Math.max(0, locked);
    if (!unknown && quantity > 0) free.set(position.ticker, quantity);
  }
  return free;
}

// The exchange quotes shares to the centavo; a close scaled by COTAHIST's quotation factor can
// carry more places, which the engine refuses.
export function centavoPrice(price: DecimalString): DecimalString {
  return decimalStringSchema.parse(
    new Decimal(price).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
  );
}

export function sleeveTickers(
  target: RebalanceTarget,
  held: ReadonlyMap<string, number>,
): string[] {
  return [...new Set([...target.assets.map((asset) => asset.ticker), ...held.keys()])].sort();
}

export type EngineInputResult =
  { ok: true; input: ProposeRebalanceInput } | { ok: false; reason: "unpriced"; ticker: string };

export function buildProposeRebalanceInput(args: {
  target: RebalanceTarget;
  held: ReadonlyMap<string, number>;
  prices: ReadonlyMap<string, DecimalString | null>;
  shareTickers: ReadonlySet<string>;
  cash: number;
  band: string;
}): EngineInputResult {
  const weightOf = new Map(args.target.assets.map((asset) => [asset.ticker, asset.weight]));
  const assets: RebalanceAsset[] = [];
  for (const ticker of sleeveTickers(args.target, args.held)) {
    const price = args.prices.get(ticker) ?? null;
    if (price === null || new Decimal(price).lte(0))
      return { ok: false, reason: "unpriced", ticker };
    assets.push({
      ticker: tickerSchema.parse(ticker),
      held: args.held.get(ticker) ?? 0,
      price: centavoPrice(price),
      roundLot: quantitySchema.parse(roundLotOf(ticker, args.shareTickers)),
      targetWeight: decimalStringSchema.parse(weightOf.get(ticker) ?? "0"),
    });
  }
  return {
    ok: true,
    input: {
      assets,
      cash: centavosSchema.parse(Math.max(0, args.cash)),
      cashWeight: decimalStringSchema.parse(args.target.cashWeight),
      policy: {
        band: decimalStringSchema.parse(args.band),
        minimumTrade: args.target.policy.minimumTrade,
        mode: args.target.policy.mode,
        lots: args.target.policy.lots,
      },
      costModel: B3_DEFAULT_COST_MODEL,
    },
  };
}
