import { describe, expect, it } from "vitest";
import { sessionDateSchema, type SessionDate } from "@fetha/contracts";

import { isCalendarDue, rebalanceCheck } from "./due";

const day = (value: string): SessionDate => sessionDateSchema.parse(value);

describe("isCalendarDue", () => {
  it("is due on the first evaluation of a new month, not on a second one in the same month", () => {
    expect(isCalendarDue("monthly", day("2026-12-01"), day("2026-11-30"))).toBe(true);
    expect(isCalendarDue("monthly", day("2026-12-02"), day("2026-12-01"))).toBe(false);
  });

  it("catches up on a later session when the period's first session was never checked", () => {
    expect(isCalendarDue("monthly", day("2026-12-02"), day("2026-11-27"))).toBe(true);
    expect(isCalendarDue("quarterly", day("2026-10-15"), day("2026-09-30"))).toBe(true);
  });

  it("is not due again for a session older than the last check", () => {
    expect(isCalendarDue("monthly", day("2026-11-30"), day("2026-12-01"))).toBe(false);
  });

  it.each([
    ["quarterly", "2026-04-01", "2026-03-31", true],
    ["quarterly", "2026-05-04", "2026-04-30", false],
    ["quarterly", "2026-10-01", "2026-09-30", true],
    ["semiannual", "2026-07-01", "2026-06-30", true],
    ["semiannual", "2026-04-01", "2026-03-31", false],
    ["annual", "2027-01-04", "2026-12-30", true],
    ["annual", "2026-07-01", "2026-06-30", false],
  ] as const)("%s on %s after a check on %s is %s", (calendar, session, lastChecked, due) => {
    expect(isCalendarDue(calendar, day(session), day(lastChecked))).toBe(due);
  });

  it("is due on the first evaluation of a target never checked", () => {
    expect(isCalendarDue("annual", day("2026-06-15"), null)).toBe(true);
  });
});

describe("rebalanceCheck", () => {
  const firstOfQuarter = { session: day("2026-10-01"), lastChecked: day("2026-09-30") };
  const midQuarter = { session: day("2026-10-02"), lastChecked: day("2026-10-01") };

  it("calls a calendar-only policy with band zero only while its period is unchecked", () => {
    const policy = { calendar: "quarterly", band: null } as const;
    expect(rebalanceCheck(policy, firstOfQuarter.session, firstOfQuarter.lastChecked)).toEqual({
      trigger: "calendar",
      band: "0",
    });
    expect(rebalanceCheck(policy, midQuarter.session, midQuarter.lastChecked)).toBeNull();
  });

  it("checks a band-only policy every night with its own band", () => {
    const policy = { calendar: null, band: "0.05" } as const;
    expect(rebalanceCheck(policy, midQuarter.session, null)).toEqual({
      trigger: "band",
      band: "0.05",
    });
  });

  it("lets the calendar win while its period is unchecked when both are set", () => {
    const policy = { calendar: "quarterly", band: "0.05" } as const;
    expect(rebalanceCheck(policy, firstOfQuarter.session, firstOfQuarter.lastChecked)).toEqual({
      trigger: "calendar",
      band: "0",
    });
    expect(rebalanceCheck(policy, midQuarter.session, midQuarter.lastChecked)).toEqual({
      trigger: "band",
      band: "0.05",
    });
  });
});
