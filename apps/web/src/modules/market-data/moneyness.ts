import { Decimal } from "decimal.js";
import { decimalStringSchema, type DecimalString } from "@fetha/contracts";

export type Moneyness = "in" | "at" | "out";

const AT_THE_MONEY_BAND = new Decimal("0.01");

export function distanceToSpot(strike: string, spot: string): DecimalString | null {
  const spotValue = new Decimal(spot);
  if (spotValue.lte(0)) return null;
  return decimalStringSchema.parse(new Decimal(strike).div(spotValue).minus(1).toFixed(6));
}

export function moneyness(right: string, distance: string | null): Moneyness | null {
  if (distance === null) return null;
  // Decided on the distance as the column shows it (two decimals of a
  // percent), so two rows both reading "+1%" never get different labels.
  const value = new Decimal(distance).toDecimalPlaces(4);
  if (value.abs().lt(AT_THE_MONEY_BAND)) return "at";
  const strikeAboveSpot = value.isPositive();
  if (right === "call") return strikeAboveSpot ? "out" : "in";
  if (right === "put") return strikeAboveSpot ? "in" : "out";
  return null;
}
