import type { DecimalString } from "@fetha/contracts";

import { paperSettlementCosts } from "../paper-costs";
import type { PortfolioReadModel } from "../portfolio-service";

import type { SettlementLegView } from "./settlement-dialog";

// #271: the dialog defaults its price from the engine's own rebased fill,
// not the leg's strike. #282: an option leg shows the count it closes at
// (`closingQuantities`), the same one the ledger stores and the confirm action checks; a kept
// stock leg shows the engine's fill or its nominal quantity.
export function settlementLegs(
  pending: PortfolioReadModel["pendingSettlements"][number],
  paper = false,
): SettlementLegView[] {
  const { proposal, closingQuantities } = pending;
  if (!proposal || !closingQuantities) return [];
  return proposal.legs.map((settlement) => {
    const fill = settlement.fills[0];
    const quantity =
      closingQuantities[settlement.leg.ticker] ?? fill?.quantity ?? settlement.leg.quantity;
    const strike = (pending.strikes[settlement.leg.ticker] as DecimalString | undefined) ?? null;
    const deliveryPrice = fill?.price ?? strike;
    return {
      ticker: settlement.leg.ticker,
      role: settlement.leg.role,
      side: settlement.leg.side,
      quantity,
      price: fill?.price ?? null,
      strike,
      intrinsicValue: settlement.intrinsicValue,
      proposed: settlement.outcome,
      cashSettlementValue: settlement.cashSettlementValue,
      defaultCostsCentavos:
        paper && settlement.outcome !== "kept" && deliveryPrice
          ? paperSettlementCosts(
              settlement.outcome,
              deliveryPrice,
              quantity,
              settlement.cashSettlementValue !== null,
            )
          : null,
    };
  });
}
