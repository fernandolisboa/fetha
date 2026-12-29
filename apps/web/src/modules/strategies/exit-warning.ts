import { t } from "./strings";

// With no exit rule the engine closes an option operation only at its expiry,
// and a stock-only one only at the period's end, which counts for no hit rate.
export function missingExitWarning({
  exitRules,
  strikes,
  adjustments,
}: {
  exitRules: number;
  strikes: number;
  adjustments: number;
}): string | null {
  if (exitRules > 0) return null;
  const { missing } = t.editor.exit;
  if (strikes === 0) return missing.stock;
  return adjustments > 0 ? missing.rolled : missing.options;
}
