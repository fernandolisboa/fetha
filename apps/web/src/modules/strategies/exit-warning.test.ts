import { describe, expect, it } from "vitest";

import { missingExitWarning } from "./exit-warning";
import { t } from "./strings";

describe("missingExitWarning", () => {
  it("says nothing when there is an exit rule", () => {
    expect(missingExitWarning({ exitRules: 1, strikes: 1, adjustments: 0 })).toBeNull();
    expect(missingExitWarning({ exitRules: 2, strikes: 0, adjustments: 0 })).toBeNull();
  });

  it("says options run to expiry when the structure has strikes", () => {
    expect(missingExitWarning({ exitRules: 0, strikes: 2, adjustments: 0 })).toBe(
      t.editor.exit.missing.options,
    );
  });

  it("says a stock-only position stays open to the end of the backtest", () => {
    expect(missingExitWarning({ exitRules: 0, strikes: 0, adjustments: 0 })).toBe(
      t.editor.exit.missing.stock,
    );
  });

  it("says a rolled option operation also ends at a roll", () => {
    expect(missingExitWarning({ exitRules: 0, strikes: 1, adjustments: 1 })).toBe(
      t.editor.exit.missing.rolled,
    );
  });
});
