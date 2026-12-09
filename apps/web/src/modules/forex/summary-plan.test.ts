import { describe, expect, it } from "vitest";
import type { DecimalString, ForexStrategyDefinition, MinorUnits } from "@fetha/contracts";

import {
  computeForexSummaryDefinitionDigest,
  computeForexSummarySettingsDigest,
  isCurrentForexSummary,
  planForexSummary,
  planForexSummaryPeriod,
} from "./summary-plan";

const decimal = (value: string): DecimalString => value as DecimalString;

const DEFINITION: ForexStrategyDefinition = {
  instrument: "fx_pair",
  name: "summary-plan fixture",
  timeframe: "D1",
  long: {
    entry: {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimal("0.5") },
    },
    exit: [{ kind: "stop", level: { kind: "pips", pips: decimal("50") } }],
  },
  sizing: { kind: "fixed_risk", fraction: decimal("0.02") },
};

const SETTINGS = {
  source: "twelve_data" as const,
  account: { currency: "USD" as const },
  capitalMinor: 1_000_000 as MinorUnits,
  slippagePips: decimal("0.5"),
  instrument: { pair: "EURUSD" as const, spreadPips: decimal("1") },
};

describe("computeForexSummaryDefinitionDigest", () => {
  it("changes when the user's fraction changes", () => {
    const a = computeForexSummaryDefinitionDigest(DEFINITION, decimal("0.02"));
    const b = computeForexSummaryDefinitionDigest(DEFINITION, decimal("0.03"));
    expect(a).not.toBe(b);
  });

  it("is stable for the same definition and fraction", () => {
    const a = computeForexSummaryDefinitionDigest(DEFINITION, decimal("0.02"));
    const b = computeForexSummaryDefinitionDigest(DEFINITION, decimal("0.02"));
    expect(a).toBe(b);
  });

  it("does not depend on the definition's own stored fraction (the snapshot's own is replaced)", () => {
    const withOwnFraction: ForexStrategyDefinition = {
      ...DEFINITION,
      sizing: { kind: "fixed_risk", fraction: decimal("0.04") },
    };
    expect(computeForexSummaryDefinitionDigest(withOwnFraction, decimal("0.02"))).toBe(
      computeForexSummaryDefinitionDigest(DEFINITION, decimal("0.02")),
    );
  });
});

describe("computeForexSummarySettingsDigest", () => {
  it("changes when the capital changes", () => {
    const a = computeForexSummarySettingsDigest(SETTINGS);
    const b = computeForexSummarySettingsDigest({
      ...SETTINGS,
      capitalMinor: 2_000_000 as MinorUnits,
    });
    expect(a).not.toBe(b);
  });

  it("changes when the source changes", () => {
    const a = computeForexSummarySettingsDigest(SETTINGS);
    const b = computeForexSummarySettingsDigest({ ...SETTINGS, source: "oanda" });
    expect(a).not.toBe(b);
  });
});

describe("planForexSummaryPeriod", () => {
  it("clamps from the oldest cached session to the newest closed session of the strategy's timeframe", () => {
    const period = planForexSummaryPeriod({
      cachedFirst: new Date("2026-11-02T22:00:00Z"),
      cachedLast: new Date("2026-12-02T21:00:00Z"),
      timeframe: "D1",
      now: new Date("2026-12-02T22:47:00Z"),
    });
    expect(period).toEqual({ from: "2026-11-03", to: "2026-12-02" });
  });

  it("clamps to the cached data when it is older than the newest closed session", () => {
    const period = planForexSummaryPeriod({
      cachedFirst: new Date("2026-11-02T22:00:00Z"),
      cachedLast: new Date("2026-11-20T21:00:00Z"),
      timeframe: "D1",
      now: new Date("2026-12-02T22:47:00Z"),
    });
    expect(period?.to).toBe("2026-11-20");
  });

  it("is null with no cached bar", () => {
    expect(
      planForexSummaryPeriod({
        cachedFirst: null,
        cachedLast: null,
        timeframe: "D1",
        now: new Date(),
      }),
    ).toBeNull();
  });
});

describe("planForexSummary", () => {
  it("builds the plan from a definition, fraction and settings", () => {
    const plan = planForexSummary({
      cachedFirst: new Date("2026-11-02T22:00:00Z"),
      cachedLast: new Date("2026-12-02T21:00:00Z"),
      timeframe: "D1",
      now: new Date("2026-12-02T22:47:00Z"),
      definition: DEFINITION,
      fraction: decimal("0.02"),
      settings: SETTINGS,
    });
    expect(plan?.period).toEqual({ from: "2026-11-03", to: "2026-12-02" });
    expect(plan?.definitionDigest).toBe(
      computeForexSummaryDefinitionDigest(DEFINITION, decimal("0.02")),
    );
    expect(plan?.settingsDigest).toBe(computeForexSummarySettingsDigest(SETTINGS));
  });
});

describe("isCurrentForexSummary", () => {
  const base = {
    definitionDigest: "digest-a",
    settingsDigest: "settings-a",
    period: { from: "2026-11-03", to: "2026-12-02" },
  };

  it("is current when the digests match and the period ends are within 5 sessions", () => {
    const planned = { ...base, period: { from: "2026-11-03", to: sessionsAfter("2026-12-02", 5) } };
    expect(isCurrentForexSummary(base, planned)).toBe(true);
  });

  it("is stale once the period end is more than 5 sessions ahead", () => {
    const planned = { ...base, period: { from: "2026-11-03", to: sessionsAfter("2026-12-02", 6) } };
    expect(isCurrentForexSummary(base, planned)).toBe(false);
  });

  it("is stale when the definition digest changes", () => {
    const planned = { ...base, definitionDigest: "digest-b" };
    expect(isCurrentForexSummary(base, planned)).toBe(false);
  });

  it("is stale when the settings digest changes", () => {
    const planned = { ...base, settingsDigest: "settings-b" };
    expect(isCurrentForexSummary(base, planned)).toBe(false);
  });
});

// N forex sessions ahead of a session date: the next N trading days, skipping weekends.
function sessionsAfter(session: string, sessions: number): string {
  let date = new Date(`${session}T00:00:00Z`);
  let remaining = sessions;
  while (remaining > 0) {
    date = new Date(date.getTime() + 24 * 60 * 60 * 1000);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) remaining -= 1;
  }
  return date.toISOString().slice(0, 10);
}
