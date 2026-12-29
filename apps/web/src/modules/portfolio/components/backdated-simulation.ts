import { quantityInputSchema } from "@/lib/format/parse-integer";

import type { FillSide } from "../schema";
import type { BackdatedPriceSource, SimulateBackdatedResult } from "../paper-backdated-actions";
import { t } from "../strings";

const labels = t.backdated;

export type BackdatedError = Extract<SimulateBackdatedResult, { status: "error" }>["error"];

export function backdatedErrorText(error: BackdatedError): string {
  switch (error) {
    case "invalid_input":
    case "not_found":
    case "cap_reached":
    case "rate_limited":
    case "no_session":
    case "before_history":
    case "not_a_session":
    case "not_in_past":
    case "exit_not_after_entry":
    case "exit_after_expiry":
    case "fractional_exit":
    case "unpriced":
    case "unknown_instrument":
    case "mixed_underlyings":
    case "mixed_expiries":
    case "index_stock_leg":
      return labels.errors[error];
    case "fills_unavailable":
    case "operation_unavailable":
    case "mixed_backdated":
    case "empty":
    case "unknown_series":
      return labels.errors.other;
  }
}

export function priceSourceNote(source: BackdatedPriceSource): string {
  switch (source) {
    case "close":
      return labels.atClose;
    case "fair_value":
      return labels.atFairValue;
  }
}

export function typedBackdatedLegs(ticker: string, side: FillSide, rawQuantity: string) {
  const quantity = quantityInputSchema.safeParse(rawQuantity);
  return quantity.success ? [{ ticker, side, quantity: quantity.data }] : null;
}
