import { describe, expect, it } from "vitest";
import type { RiskProfile } from "@fetha/contracts";
import type { BacktestRun, EquityPoint, Note } from "@fetha/engine";

import {
  cdiReturn,
  declaredLimitValues,
  generalNotesFor,
  limitModeLabel,
  sessionReturns,
  surfacedNoteCodes,
} from "./report-panel";

function point(session: string, equity: number): EquityPoint {
  return { session, equity: equity as never, cash: 0 as never, drawdown: "0" as never };
}

describe("sessionReturns", () => {
  it("computes each session's return over the previous session's equity, not the starting capital", () => {
    const equityCurve = [point("2024-01-02", 100_000_00), point("2024-01-03", 101_000_00)];
    expect(sessionReturns(100_000_00 as never, equityCurve)).toEqual([0, 0.01]);
  });

  it("includes the first session's own return, from initialCapital into the first equity point", () => {
    const equityCurve = [point("2024-01-02", 110_000_00)];
    expect(sessionReturns(100_000_00 as never, equityCurve)).toEqual([0.1]);
  });

  it("skips a session whose predecessor's equity is zero rather than dividing by zero", () => {
    const equityCurve = [point("2024-01-02", 0), point("2024-01-03", 1_000_00)];
    expect(sessionReturns(0 as never, equityCurve)).toEqual([]);
  });

  it("skips every session whose predecessor's equity is negative rather than sign-flipping the return", () => {
    // A recovery from −R$10,00 to −R$5,00 is a 50% improvement, not the
    // 50% loss the unsigned ratio of two negatives (500 / −1000) would
    // otherwise report; both negative-base sessions are skipped, and only
    // the session with a genuinely positive predecessor contributes.
    const equityCurve = [
      point("2024-01-02", -1_000),
      point("2024-01-03", -500),
      point("2024-01-04", 500_00),
      point("2024-01-05", 550_00),
    ];
    expect(sessionReturns(-2_000 as never, equityCurve)).toEqual([0.1]);
  });
});

describe("declaredLimitValues", () => {
  it("formats every limit so an empty breaches table still shows what was checked", () => {
    const limits: RiskProfile["limits"] = {
      maxLossPerOperation: "0.02" as never,
      maxExposurePerOperation: "0.1" as never,
      maxOpenOperations: 5,
      maxPremiumBought: "0.05" as never,
    };
    expect(declaredLimitValues(limits)).toEqual({
      maxLossPerOperation: "2,00%",
      maxExposurePerOperation: "10,00%",
      maxOpenOperations: "5",
      maxPremiumBought: "5,00%",
    });
  });
});

describe("limitModeLabel", () => {
  it("labels enforce and warn distinctly", () => {
    expect(limitModeLabel("enforce")).not.toBe(limitModeLabel("warn"));
  });
});

function note(code: Note["code"]): Note {
  return { code, message: code };
}

function runWithNotes(notes: Note[]): BacktestRun {
  return { notes } as unknown as BacktestRun;
}

describe("generalNotesFor", () => {
  it("includes the unadjusted-strike-across-corporate-action note in the general notes panel: the engine now fires it run-wide, never per operation, so the operations table's own head is not a place it would ever be seen", () => {
    expect(surfacedNoteCodes).not.toContain("option_strike_unadjusted_across_corporate_action");
    const run = runWithNotes([note("option_strike_unadjusted_across_corporate_action")]);
    expect(generalNotesFor(run)).toEqual([
      note("option_strike_unadjusted_across_corporate_action"),
    ]);
  });

  it("includes the derived-strike-across-corporate-action note in the general notes panel: the engine fires it run-wide, never per operation, so the operations table's own head is not a place it would ever be seen", () => {
    expect(surfacedNoteCodes).not.toContain("option_strike_derived_across_corporate_action");
    const run = runWithNotes([note("option_strike_derived_across_corporate_action")]);
    expect(generalNotesFor(run)).toEqual([note("option_strike_derived_across_corporate_action")]);
  });

  it("never filters no_operation, less_than_one_effective_unit or no_risk_profile, which the run never emits", () => {
    expect(surfacedNoteCodes).not.toContain("no_operation");
    expect(surfacedNoteCodes).not.toContain("less_than_one_effective_unit");
    expect(surfacedNoteCodes).not.toContain("no_risk_profile");
  });

  it("excludes candle_less_sessions_excluded and warm_up_sessions_excluded, surfaced beside the Sessions stat instead (ADR-0041, #92)", () => {
    expect(surfacedNoteCodes).toContain("candle_less_sessions_excluded");
    expect(surfacedNoteCodes).toContain("warm_up_sessions_excluded");
    const run = runWithNotes([
      note("candle_less_sessions_excluded"),
      note("warm_up_sessions_excluded"),
    ]);
    expect(generalNotesFor(run)).toEqual([]);
  });

  it("keeps a note whose code no panel already surfaces", () => {
    const run = runWithNotes([note("stale_price")]);
    expect(generalNotesFor(run)).toEqual([note("stale_price")]);
  });

  it("includes roll_no_series_match in the general notes panel (#383)", () => {
    expect(surfacedNoteCodes).not.toContain("roll_no_series_match");
    const run = runWithNotes([note("roll_no_series_match")]);
    expect(generalNotesFor(run)).toEqual([note("roll_no_series_match")]);
  });

  it("includes adjustment_not_applied in the general notes panel (#377, retired by #383 but still parseable)", () => {
    expect(surfacedNoteCodes).not.toContain("adjustment_not_applied");
    const run = runWithNotes([note("adjustment_not_applied")]);
    expect(generalNotesFor(run)).toEqual([note("adjustment_not_applied")]);
  });
});

describe("cdiReturn", () => {
  it("is the CDI's gain over the initial capital at the last session", () => {
    expect(cdiReturn(1_000_000 as never, [1_000_000, 1_241_000] as never)).toBe("24,1%");
  });

  it("is absent without a CDI curve", () => {
    expect(cdiReturn(1_000_000 as never, null)).toBeNull();
    expect(cdiReturn(1_000_000 as never, [])).toBeNull();
  });
});
