import { describe, expect, it } from "vitest";

import { forexInstrumentFor } from "./forex-instrument";
import { forexInstrumentSpecSchema, type ForexInstrumentSpec } from "./forex-types";
import {
  DEFAULT_STUDY_SETTINGS,
  forexStudySettingsSchema,
  type ForexStudySettings,
} from "./study-settings";

function settings(fields: Partial<Record<keyof ForexStudySettings, unknown>> = {}) {
  return forexStudySettingsSchema.parse({
    ...DEFAULT_STUDY_SETTINGS,
    capitalMinor: 1_000_000,
    ...fields,
  });
}

const spec: ForexInstrumentSpec = forexInstrumentSpecSchema.parse({
  pair: "USDJPY",
  pipSize: "0.01",
  displayPrecision: 3,
  minimumTradeSize: "1",
  marginRate: "0.04",
  financing: {
    longRate: "0.0412",
    shortRate: "-0.0611",
    daysOfWeek: [
      { day: "MONDAY", daysCharged: 1 },
      { day: "TUESDAY", daysCharged: 1 },
      { day: "WEDNESDAY", daysCharged: 1 },
      { day: "THURSDAY", daysCharged: 3 },
      { day: "FRIDAY", daysCharged: 1 },
      { day: "SATURDAY", daysCharged: 0 },
      { day: "SUNDAY", daysCharged: 0 },
    ],
  },
});

describe("forexInstrumentFor", () => {
  it("leaves every rule to the engine's defaults with no spec and no setting", () => {
    expect(forexInstrumentFor("EURUSD", settings(), null)).toEqual({ pair: "EURUSD" });
  });

  it("takes pip, minimum size, margin rate, financing and days charged from OANDA's spec", () => {
    expect(forexInstrumentFor("USDJPY", settings(), spec)).toEqual({
      pair: "USDJPY",
      pipSize: "0.01",
      minimumTradeSize: 1,
      margin: { kind: "rate", rate: "0.04" },
      swap: { kind: "annual_rate", long: "0.0412", short: "-0.0611" },
      rolloverNights: { monday: 1, tuesday: 1, wednesday: 1, thursday: 3, friday: 1 },
    });
  });

  it("the user's leverage wins over OANDA's margin rate", () => {
    expect(forexInstrumentFor("USDJPY", settings({ leverage: "10" }), spec).margin).toEqual({
      kind: "leverage",
      ratio: "10",
    });
    expect(forexInstrumentFor("EURUSD", settings({ leverage: "10" }), null).margin).toEqual({
      kind: "leverage",
      ratio: "10",
    });
  });

  it("the pair's spread wins over the general spread, and none leaves it unset", () => {
    const both = settings({
      spreadPips: "1.5",
      pairOverrides: { USDJPY: { spreadPips: "0.9" } },
    });
    expect(forexInstrumentFor("USDJPY", both, spec).spreadPips).toBe("0.9");
    expect(forexInstrumentFor("EURUSD", both, null).spreadPips).toBe("1.5");
    expect(forexInstrumentFor("EURUSD", settings(), null).spreadPips).toBeUndefined();
  });

  it("the pair's swap in pips wins over OANDA's financing", () => {
    const own = settings({
      pairOverrides: { USDJPY: { swapPipsPerNight: { long: "0.4", short: "-1.1" } } },
    });
    expect(forexInstrumentFor("USDJPY", own, spec).swap).toEqual({
      kind: "pips_per_night",
      long: "0.4",
      short: "-1.1",
    });
    expect(forexInstrumentFor("EURUSD", own, null).swap).toBeUndefined();
  });

  it("ignores a spec of another pair", () => {
    expect(forexInstrumentFor("EURUSD", settings(), spec)).toEqual({ pair: "EURUSD" });
  });

  it("drops a provider figure outside the engine's bounds instead of throwing", () => {
    const wild = {
      ...spec,
      marginRate: "1.5",
      minimumTradeSize: "200000000",
    } as ForexInstrumentSpec;
    expect(() => forexInstrumentFor("USDJPY", settings(), wild)).not.toThrow();
    const instrument = forexInstrumentFor("USDJPY", settings(), wild);
    expect(instrument.margin).toBeUndefined();
    expect(instrument.minimumTradeSize).toBeUndefined();
    expect(instrument.pipSize).toBe("0.01");
  });

  it("drops OANDA's days charged when one is past a week", () => {
    const financing = spec.financing ?? { longRate: "0", shortRate: "0", daysOfWeek: [] };
    const wild = {
      ...spec,
      financing: {
        ...financing,
        daysOfWeek: financing.daysOfWeek.map((day) =>
          day.day === "WEDNESDAY" ? { ...day, daysCharged: 9 } : day,
        ),
      },
    };
    expect(() => forexInstrumentFor("USDJPY", settings(), wild)).not.toThrow();
    expect(forexInstrumentFor("USDJPY", settings(), wild).rolloverNights).toBeUndefined();
  });
});
