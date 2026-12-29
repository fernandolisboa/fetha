import type { NoteCode } from "@fetha/engine";

// The pricing notes the screens say in words; the builder hides the others on purpose.
export const DISPLAYED_NOTE_CODES = [
  "no_market_price",
  "risk_free_rate_defaulted",
  "iv_not_converged",
  "stale_price",
] as const satisfies readonly NoteCode[];
