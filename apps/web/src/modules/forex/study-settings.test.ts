import { describe, expect, it } from "vitest";

import {
  applyStudySettingsPatch,
  DEFAULT_STUDY_SETTINGS,
  forexStudySettingsPatchSchema,
  forexStudySettingsSchema,
  readStudySettings,
  type ForexStudySettings,
} from "./study-settings";

const configured: ForexStudySettings = forexStudySettingsSchema.parse({
  accountCurrency: "USD",
  capitalMinor: 1_000_000,
  riskFraction: "0.01",
  leverage: "30",
  slippagePips: "0.5",
  spreadPips: "1.2",
  pairOverrides: { EURUSD: { spreadPips: "0.8" } },
  enabledStrategies: ["fx-trend-sma-50-200"],
});

function patch(value: unknown) {
  return forexStudySettingsPatchSchema.parse(value);
}

function accepts(patch: unknown): boolean {
  return forexStudySettingsPatchSchema.safeParse(patch).success;
}

describe("forexStudySettingsPatchSchema", () => {
  it("accepts the bounds of every numeric setting and refuses just past them", () => {
    expect(accepts({ riskFraction: "0.001" })).toBe(true);
    expect(accepts({ riskFraction: "0.05" })).toBe(true);
    expect(accepts({ riskFraction: "0.0009" })).toBe(false);
    expect(accepts({ riskFraction: "0.0501" })).toBe(false);
    expect(accepts({ leverage: "1" })).toBe(true);
    expect(accepts({ leverage: "50" })).toBe(true);
    expect(accepts({ leverage: "0.99" })).toBe(false);
    expect(accepts({ leverage: "50.01" })).toBe(false);
    expect(accepts({ slippagePips: "0" })).toBe(true);
    expect(accepts({ slippagePips: "10" })).toBe(true);
    expect(accepts({ slippagePips: "10.1" })).toBe(false);
    expect(accepts({ slippagePips: "-0.1" })).toBe(false);
    expect(accepts({ spreadPips: "100" })).toBe(true);
    expect(accepts({ spreadPips: "100.1" })).toBe(false);
  });

  it("refuses a zero spread, for every pair and for one pair", () => {
    expect(accepts({ spreadPips: "0" })).toBe(false);
    expect(accepts({ spreadPips: "0.0" })).toBe(false);
    expect(accepts({ spreadPips: "0.1" })).toBe(true);
    expect(accepts({ pairOverrides: { EURUSD: { spreadPips: "0" } } })).toBe(false);
    expect(accepts({ pairOverrides: { EURUSD: { spreadPips: "0.3" } } })).toBe(true);
  });

  it("takes the capital as a positive safe integer of minor units, or null", () => {
    expect(accepts({ capitalMinor: 1 })).toBe(true);
    expect(accepts({ capitalMinor: null })).toBe(true);
    expect(accepts({ capitalMinor: 0 })).toBe(false);
    expect(accepts({ capitalMinor: -100 })).toBe(false);
    expect(accepts({ capitalMinor: 10.5 })).toBe(false);
    expect(accepts({ capitalMinor: Number.MAX_SAFE_INTEGER })).toBe(true);
    expect(accepts({ capitalMinor: Number.MAX_SAFE_INTEGER + 1 })).toBe(false);
    expect(accepts({ capitalMinor: "1000" })).toBe(false);
  });

  it("takes catalog ids only, without repeats, and known currencies only", () => {
    expect(accepts({ enabledStrategies: ["fx-donchian-20-10"] })).toBe(true);
    expect(accepts({ enabledStrategies: [] })).toBe(true);
    expect(accepts({ enabledStrategies: ["fx-donchian-20-10", "fx-donchian-20-10"] })).toBe(false);
    expect(accepts({ enabledStrategies: ["my-own"] })).toBe(false);
    expect(accepts({ accountCurrency: "JPY" })).toBe(true);
    expect(accepts({ accountCurrency: "XAU" })).toBe(false);
  });

  it("takes swap overrides as signed pips per night and refuses unknown fields", () => {
    expect(
      accepts({ pairOverrides: { USDJPY: { swapPipsPerNight: { long: "0.4", short: "-1.1" } } } }),
    ).toBe(true);
    expect(accepts({ pairOverrides: { USDJPY: { swapPipsPerNight: { long: "0.4" } } } })).toBe(
      false,
    );
    expect(accepts({ pairOverrides: { EUR: { spreadPips: "1" } } })).toBe(false);
    expect(accepts({ pairOverrides: { EURUSD: { spread: "1" } } })).toBe(false);
    expect(accepts({ capital: 10 })).toBe(false);
  });
});

describe("applyStudySettingsPatch", () => {
  it("merges overrides per pair: an entry replaces, null clears, the others stay", () => {
    const current = forexStudySettingsSchema.parse({
      ...configured,
      pairOverrides: {
        EURUSD: { spreadPips: "0.8" },
        GBPUSD: { spreadPips: "1.4" },
        USDJPY: { spreadPips: "1.1" },
      },
    });
    expect(
      applyStudySettingsPatch(
        current,
        patch({ pairOverrides: { EURUSD: { spreadPips: "0.9" }, GBPUSD: null } }),
      ).pairOverrides,
    ).toEqual({ EURUSD: { spreadPips: "0.9" }, USDJPY: { spreadPips: "1.1" } });
  });

  it("changing the currency clears the capital", () => {
    expect(applyStudySettingsPatch(configured, patch({ accountCurrency: "EUR" }))).toEqual({
      ...configured,
      accountCurrency: "EUR",
      capitalMinor: null,
    });
  });

  it("keeps a capital given in the same write as the new currency", () => {
    expect(
      applyStudySettingsPatch(configured, patch({ accountCurrency: "EUR", capitalMinor: 500_000 })),
    ).toMatchObject({ accountCurrency: "EUR", capitalMinor: 500_000 });
  });

  it("keeps the capital when the currency is restated unchanged", () => {
    expect(applyStudySettingsPatch(configured, patch({ accountCurrency: "USD" }))).toEqual(
      configured,
    );
  });

  it("changes only the fields the patch names, and null clears one", () => {
    expect(
      applyStudySettingsPatch(configured, patch({ leverage: null, slippagePips: "0" })),
    ).toEqual({
      ...configured,
      leverage: null,
      slippagePips: "0",
    });
  });
});

describe("readStudySettings", () => {
  it("reads a user with no row as the defaults", () => {
    expect(readStudySettings(undefined)).toEqual(DEFAULT_STUDY_SETTINGS);
    expect(DEFAULT_STUDY_SETTINGS).toEqual({
      accountCurrency: "USD",
      capitalMinor: null,
      riskFraction: null,
      leverage: null,
      slippagePips: null,
      spreadPips: null,
      pairOverrides: {},
      enabledStrategies: null,
    });
  });

  it("reads a stored row field by field, a field that no longer parses as its default", () => {
    expect(
      readStudySettings({
        accountCurrency: "GBP",
        capitalMinor: 250_000,
        riskFraction: "0.02",
        leverage: "99",
        slippagePips: null,
        spreadPips: "1",
        pairOverrides: { EURUSD: { spreadPips: "0.7" } },
        enabledStrategies: ["fx-retired"],
      }),
    ).toEqual({
      accountCurrency: "GBP",
      capitalMinor: 250_000,
      riskFraction: "0.02",
      leverage: null,
      slippagePips: null,
      spreadPips: "1",
      pairOverrides: { EURUSD: { spreadPips: "0.7" } },
      enabledStrategies: null,
    });
  });

  it("every value it returns passes the schema", () => {
    expect(forexStudySettingsSchema.safeParse(readStudySettings(undefined)).success).toBe(true);
    expect(forexStudySettingsSchema.safeParse(configured).success).toBe(true);
  });
});

describe("forexStudySettingsPatchSchema on malformed decimals", () => {
  const malformed = ["x", ""];
  const fields = ["riskFraction", "leverage", "slippagePips", "spreadPips"] as const;

  it("refuses a malformed decimal in every bounded field without throwing", () => {
    for (const value of malformed) {
      for (const field of fields) {
        expect(() => forexStudySettingsPatchSchema.safeParse({ [field]: value })).not.toThrow();
        expect(forexStudySettingsPatchSchema.safeParse({ [field]: value }).success).toBe(false);
      }
      const override = { pairOverrides: { EURUSD: { spreadPips: value } } };
      expect(() => forexStudySettingsPatchSchema.safeParse(override)).not.toThrow();
      expect(forexStudySettingsPatchSchema.safeParse(override).success).toBe(false);
    }
  });
});
