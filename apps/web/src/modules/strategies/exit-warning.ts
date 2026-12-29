import { t } from "./strings";

// With no exit rule the engine closes an option operation only at its expiry,
// and a stock-only one only at the period's end, which counts for no hit rate.
export function missingExitWarning({
  exitRules,
  strikes,
}: {
  exitRules: number;
  strikes: number;
}): string | null {
  if (exitRules > 0) return null;
  return strikes > 0 ? t.editor.exit.missing.options : t.editor.exit.missing.stock;
}
