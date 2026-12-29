import { Decimal } from "decimal.js";
import { decimalStringSchema, type DecimalString } from "@fetha/contracts";

export type Moneyness = "in" | "at" | "out";

const AT_THE_MONEY_BAND = new Decimal("0.01");

// The nightly ingestion lag a close may trail the calendar by and still be compared to today's
// strikes.
const MAX_SPOT_LAG_SESSIONS = 1;

export function adjustedBetween(
  corporateActions: readonly { exDate: string; factor: string }[],
  after: string,
  through: string,
): boolean {
  return corporateActions.some(
    (action) =>
      action.exDate > after && action.exDate <= through && !new Decimal(action.factor).eq(1),
  );
}

// A close from before a corporate action is on the pre-event scale, so every distance to it would
// be off by the event's factor.
export function isSpotComparable({
  spotSession,
  through,
  sessionsSince,
  corporateActions,
}: {
  spotSession: string;
  through: string;
  // Sessions closed after `spotSession` by now.
  sessionsSince: number;
  corporateActions: readonly { exDate: string; factor: string }[];
}): boolean {
  return (
    sessionsSince <= MAX_SPOT_LAG_SESSIONS &&
    !adjustedBetween(corporateActions, spotSession, through)
  );
}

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
