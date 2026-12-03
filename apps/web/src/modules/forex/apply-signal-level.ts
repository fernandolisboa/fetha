import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";
import type { Side } from "@fetha/engine";

export type SignalLevelRole = "stop" | "target";

// `Decimal#decimalPlaces()` reports a value's normalized scale, which drops a trailing zero a
// canonical `DecimalString` still carries (e.g. "1.10000" has 1, not 5): the literal string is
// the source of truth for how many decimals the engine's own pipette scale holds.
function literalDecimalPlaces(value: DecimalString): number {
  const dot = value.indexOf(".");
  return dot === -1 ? 0 : value.length - dot - 1;
}

// docs/adr/0090 section 6: the engine's own fill rule (ADR-0089 section 5, step 6), applied to
// the estimated entry an idea is quoted at rather than to a fill price the market never produced.
// A long's stop sits below the entry and its target above; a short's the other way
// (`forex-bar-loop.ts`'s `levelPrice`: `below = (side === "buy") === (role === "stop")`).
export function applySignalLevel(
  entry: DecimalString,
  side: Side,
  role: SignalLevelRole,
  distance: DecimalString,
): DecimalString {
  const below = (side === "buy") === (role === "stop");
  const result = below ? new Decimal(entry).minus(distance) : new Decimal(entry).plus(distance);
  const decimals = Math.max(literalDecimalPlaces(entry), literalDecimalPlaces(distance));
  return result.toFixed(decimals) as DecimalString;
}
