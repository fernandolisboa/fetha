import {
  rebalanceTargetSchema,
  WEIGHT_SCALE,
  weightFromMillionths,
  type RebalanceTarget,
} from "@fetha/contracts";

const WEIGHT_UNIT = 10 ** WEIGHT_SCALE;

// docs/adr/0093 "Criar carteira-alvo": Greenblatt's yearly procedure, equal weights at six places
// with the remainder in cash so the target sums to exactly 1.
export function equalWeightTarget(tickers: readonly string[]): RebalanceTarget {
  const each = Math.floor(WEIGHT_UNIT / tickers.length);
  return rebalanceTargetSchema.parse({
    assets: tickers.map((ticker) => ({ ticker, weight: weightFromMillionths(each) })),
    cashWeight: weightFromMillionths(WEIGHT_UNIT - each * tickers.length),
    policy: {
      calendar: "annual",
      band: null,
      minimumTrade: 0,
      mode: "sell_and_buy",
      lots: "round_lot_and_fractional",
    },
  });
}
