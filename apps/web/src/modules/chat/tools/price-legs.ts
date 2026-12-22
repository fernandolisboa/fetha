import type { ContemplatedLeg } from "@fetha/contracts";
import type { OperationPricing } from "@fetha/engine";

import { MarketViewTooLargeError, MarketViewUnavailableError } from "@/modules/market-data";
import { priceOperationNow } from "@/modules/portfolio";

// The builder's pricing, with the signed-in user's own risk limits read by the owning module.
export async function priceLegs(
  underlying: string,
  legs: ContemplatedLeg[],
): Promise<OperationPricing | null> {
  try {
    return await priceOperationNow(underlying, legs);
  } catch (error) {
    if (error instanceof MarketViewUnavailableError || error instanceof MarketViewTooLargeError) {
      return null;
    }
    throw error;
  }
}
