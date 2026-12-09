import { describe, expect, it } from "vitest";
import { sessionDateSchema, type SessionDate } from "@fetha/contracts";

import { isFirstSessionOfPeriod, rebalanceCheck } from "./due";

const day = (value: string): SessionDate => sessionDateSchema.parse(value);

describe("isFirstSessionOfPeriod", () => {
  it("is due on the first session of a month, not on the second", () => {
    expect(isFirstSessionOfPeriod("monthly", day("2026-12-01"), day("2026-11-30"))).toBe(true);
    expect(isFirstSessionOfPeriod("monthly", day("2026-12-02"), day("2026-12-01"))).toBe(false);
  });

  it("finds the first session after a holiday-opened month", () => {
    expect(isFirstSessionOfPeriod("monthly", day("2027-01-04"), day("2026-12-30"))).toBe(true);
  });

  it.each([
    ["quarterly", "2026-04-01", "2026-03-31", true],
    ["quarterly", "2026-05-04", "2026-04-30", false],
    ["quarterly", "2026-10-01", "2026-09-30", true],
    ["semiannual", "2026-07-01", "2026-06-30", true],
    ["semiannual", "2026-04-01", "2026-03-31", false],
    ["annual", "2027-01-04", "2026-12-30", true],
    ["annual", "2026-07-01", "2026-06-30", false],
  ] as const)("%s on %s after %s is %s", (calendar, session, previous, due) => {
    expect(isFirstSessionOfPeriod(calendar, day(session), day(previous))).toBe(due);
  });

  it("is due when there is no earlier session at all", () => {
    expect(isFirstSessionOfPeriod("annual", day("2026-06-15"), null)).toBe(true);
  });
});

describe("rebalanceCheck", () => {
  const firstOfQuarter = { session: day("2026-10-01"), previous: day("2026-09-30") };
  const midQuarter = { session: day("2026-10-02"), previous: day("2026-10-01") };

  it("calls a calendar-only policy with band zero on its due session only", () => {
    const policy = { calendar: "quarterly", band: null } as const;
    expect(rebalanceCheck(policy, firstOfQuarter.session, firstOfQuarter.previous)).toEqual({
      trigger: "calendar",
      band: "0",
    });
    expect(rebalanceCheck(policy, midQuarter.session, midQuarter.previous)).toBeNull();
  });

  it("checks a band-only policy every night with its own band", () => {
    const policy = { calendar: null, band: "0.05" } as const;
    expect(rebalanceCheck(policy, midQuarter.session, midQuarter.previous)).toEqual({
      trigger: "band",
      band: "0.05",
    });
  });

  it("lets the calendar win on its own due session when both are set", () => {
    const policy = { calendar: "quarterly", band: "0.05" } as const;
    expect(rebalanceCheck(policy, firstOfQuarter.session, firstOfQuarter.previous)).toEqual({
      trigger: "calendar",
      band: "0",
    });
    expect(rebalanceCheck(policy, midQuarter.session, midQuarter.previous)).toEqual({
      trigger: "band",
      band: "0.05",
    });
  });
});
