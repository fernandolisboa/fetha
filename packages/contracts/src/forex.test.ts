import { describe, expect, expectTypeOf, it } from "vitest";
import {
  currencyCodeSchema,
  forexAccountCurrencies,
  forexAccountCurrencySchema,
  forexAccountSchema,
  forexInstrumentSchema,
  forexMarginRuleSchema,
  forexPairSchema,
  forexRolloverNightsSchema,
  forexSizeSchema,
  forexSwapRatesSchema,
  forexTimeframes,
  forexTimeframeSchema,
  forexUnitsSchema,
  minorUnitsSchema,
  type ForexAccountCurrency,
  type ForexPair,
  type ForexTimeframe,
  type ForexUnits,
  type MinorUnits,
} from "./forex";
import { tickerSchema } from "./scalars";

describe("currencyCodeSchema", () => {
  it.each(["USD", "BRL", "JPY"])("accepts %s", (value) => {
    expect(currencyCodeSchema.safeParse(value).success).toBe(true);
  });

  it.each(["usd", "US", "USDX", "123"])("rejects %s", (value) => {
    expect(currencyCodeSchema.safeParse(value).success).toBe(false);
  });
});

describe("forexPairSchema", () => {
  it.each(["EURUSD", "USDJPY", "GBPCHF"])("accepts %s", (value) => {
    expect(forexPairSchema.safeParse(value).success).toBe(true);
  });

  it.each(["eurusd", "EURUS", "EURUSDX", "USDUSD"])("rejects %s", (value) => {
    expect(forexPairSchema.safeParse(value).success).toBe(false);
  });

  it("stays a valid Ticker", () => {
    const pair = forexPairSchema.parse("EURUSD");
    expect(tickerSchema.safeParse(pair).success).toBe(true);
    expectTypeOf<ForexPair>().toExtend<string>();
  });
});

describe("forexAccountCurrencySchema", () => {
  it("has the nine currencies in the ADR's order", () => {
    expect(forexAccountCurrencies).toEqual([
      "USD",
      "EUR",
      "GBP",
      "CHF",
      "CAD",
      "AUD",
      "NZD",
      "JPY",
      "BRL",
    ]);
    expectTypeOf<(typeof forexAccountCurrencies)[number]>().toEqualTypeOf<ForexAccountCurrency>();
  });

  it.each(forexAccountCurrencies)("accepts %s", (value) => {
    expect(forexAccountCurrencySchema.safeParse(value).success).toBe(true);
  });

  it.each(["BTC", "usd", "XAU"])("rejects %s", (value) => {
    expect(forexAccountCurrencySchema.safeParse(value).success).toBe(false);
  });
});

describe("forexTimeframeSchema", () => {
  it("is 60m, 240m and D1 only", () => {
    expect(forexTimeframes).toEqual(["60m", "240m", "D1"]);
    expectTypeOf<(typeof forexTimeframes)[number]>().toEqualTypeOf<ForexTimeframe>();
  });

  it.each(forexTimeframes)("accepts %s", (value) => {
    expect(forexTimeframeSchema.safeParse(value).success).toBe(true);
  });

  it.each(["15m", "30m", "1d", "4h"])("rejects %s", (value) => {
    expect(forexTimeframeSchema.safeParse(value).success).toBe(false);
  });
});

describe("forexUnitsSchema", () => {
  it("accepts 1 up to 100,000,000", () => {
    expect(forexUnitsSchema.safeParse(1).success).toBe(true);
    expect(forexUnitsSchema.safeParse(100_000).success).toBe(true);
    expect(forexUnitsSchema.safeParse(100_000_000).success).toBe(true);
  });

  it("rejects 0, negatives, fractions and beyond the cap", () => {
    expect(forexUnitsSchema.safeParse(0).success).toBe(false);
    expect(forexUnitsSchema.safeParse(-1).success).toBe(false);
    expect(forexUnitsSchema.safeParse(1.5).success).toBe(false);
    expect(forexUnitsSchema.safeParse(100_000_001).success).toBe(false);
  });

  it("brands the parsed value", () => {
    expectTypeOf<number>().not.toExtend<ForexUnits>();
  });
});

describe("minorUnitsSchema", () => {
  it("accepts negative, zero and positive integers", () => {
    expect(minorUnitsSchema.safeParse(-500).success).toBe(true);
    expect(minorUnitsSchema.safeParse(0).success).toBe(true);
    expect(minorUnitsSchema.safeParse(500).success).toBe(true);
  });

  it("rejects fractions and unsafe integers", () => {
    expect(minorUnitsSchema.safeParse(1.5).success).toBe(false);
    expect(minorUnitsSchema.safeParse(2 ** 53 + 2).success).toBe(false);
  });

  it("brands the parsed value", () => {
    expectTypeOf<number>().not.toExtend<MinorUnits>();
  });
});

describe("forexMarginRuleSchema", () => {
  it("accepts a leverage ratio that is strictly positive", () => {
    expect(forexMarginRuleSchema.safeParse({ kind: "leverage", ratio: "30" }).success).toBe(true);
  });

  it("rejects a non-positive leverage ratio", () => {
    expect(forexMarginRuleSchema.safeParse({ kind: "leverage", ratio: "0" }).success).toBe(false);
    expect(forexMarginRuleSchema.safeParse({ kind: "leverage", ratio: "-1" }).success).toBe(false);
  });

  it("accepts a rate in (0, 1]", () => {
    expect(forexMarginRuleSchema.safeParse({ kind: "rate", rate: "0.03" }).success).toBe(true);
    expect(forexMarginRuleSchema.safeParse({ kind: "rate", rate: "1" }).success).toBe(true);
  });

  it("rejects a rate outside (0, 1]", () => {
    expect(forexMarginRuleSchema.safeParse({ kind: "rate", rate: "0" }).success).toBe(false);
    expect(forexMarginRuleSchema.safeParse({ kind: "rate", rate: "1.5" }).success).toBe(false);
  });

  it("rejects an unknown kind", () => {
    expect(forexMarginRuleSchema.safeParse({ kind: "fixed", ratio: "30" }).success).toBe(false);
  });
});

describe("forexSwapRatesSchema", () => {
  it("accepts signed decimal strings on either kind", () => {
    expect(
      forexSwapRatesSchema.safeParse({ kind: "annual_rate", long: "0.02", short: "-0.05" }).success,
    ).toBe(true);
    expect(
      forexSwapRatesSchema.safeParse({ kind: "pips_per_night", long: "-1.2", short: "0.8" })
        .success,
    ).toBe(true);
  });

  it("rejects a non-decimal rate", () => {
    expect(
      forexSwapRatesSchema.safeParse({ kind: "annual_rate", long: "abc", short: "0" }).success,
    ).toBe(false);
  });
});

describe("forexRolloverNightsSchema", () => {
  const full = { monday: 1, tuesday: 1, wednesday: 3, thursday: 1, friday: 1 };

  it("accepts integers in 0..7 for every weekday", () => {
    expect(forexRolloverNightsSchema.safeParse(full).success).toBe(true);
    expect(forexRolloverNightsSchema.safeParse({ ...full, wednesday: 0 }).success).toBe(true);
    expect(forexRolloverNightsSchema.safeParse({ ...full, wednesday: 7 }).success).toBe(true);
  });

  it("rejects a weekday outside 0..7", () => {
    expect(forexRolloverNightsSchema.safeParse({ ...full, wednesday: 8 }).success).toBe(false);
    expect(forexRolloverNightsSchema.safeParse({ ...full, monday: -1 }).success).toBe(false);
  });

  it("rejects a missing weekday", () => {
    const incomplete: Record<string, number> = { ...full };
    delete incomplete.friday;
    expect(forexRolloverNightsSchema.safeParse(incomplete).success).toBe(false);
  });
});

describe("forexInstrumentSchema", () => {
  it("accepts only the pair", () => {
    expect(forexInstrumentSchema.safeParse({ pair: "EURUSD" }).success).toBe(true);
  });

  it("accepts a fully specified instrument", () => {
    expect(
      forexInstrumentSchema.safeParse({
        pair: "USDJPY",
        pipSize: "0.01",
        minimumTradeSize: 1000,
        margin: { kind: "leverage", ratio: "30" },
        spreadPips: "0.8",
        swap: { kind: "pips_per_night", long: "-1.1", short: "0.4" },
        rolloverNights: { monday: 1, tuesday: 1, wednesday: 3, thursday: 1, friday: 1 },
      }).success,
    ).toBe(true);
  });

  it("rejects a non-positive pipSize", () => {
    expect(forexInstrumentSchema.safeParse({ pair: "EURUSD", pipSize: "0" }).success).toBe(false);
  });

  it("rejects a negative spreadPips but accepts zero", () => {
    expect(forexInstrumentSchema.safeParse({ pair: "EURUSD", spreadPips: "0" }).success).toBe(true);
    expect(forexInstrumentSchema.safeParse({ pair: "EURUSD", spreadPips: "-1" }).success).toBe(
      false,
    );
  });
});

describe("forexAccountSchema", () => {
  it("accepts a currency alone", () => {
    expect(forexAccountSchema.safeParse({ currency: "USD" }).success).toBe(true);
  });

  it("accepts a stopOutLevel in (0, 1]", () => {
    expect(forexAccountSchema.safeParse({ currency: "USD", stopOutLevel: "0.5" }).success).toBe(
      true,
    );
  });

  it("rejects a stopOutLevel of 0 or above 1", () => {
    expect(forexAccountSchema.safeParse({ currency: "USD", stopOutLevel: "0" }).success).toBe(
      false,
    );
    expect(forexAccountSchema.safeParse({ currency: "USD", stopOutLevel: "1.01" }).success).toBe(
      false,
    );
  });
});

describe("forexSizeSchema", () => {
  it("accepts units", () => {
    expect(forexSizeSchema.safeParse({ kind: "units", units: 10_000 }).success).toBe(true);
  });

  it("accepts fixed_risk with a fraction in (0, 1] and strictly positive capital", () => {
    expect(
      forexSizeSchema.safeParse({ kind: "fixed_risk", fraction: "0.01", capital: 100_000 }).success,
    ).toBe(true);
  });

  it("rejects fixed_risk with a non-positive capital", () => {
    expect(
      forexSizeSchema.safeParse({ kind: "fixed_risk", fraction: "0.01", capital: 0 }).success,
    ).toBe(false);
    expect(
      forexSizeSchema.safeParse({ kind: "fixed_risk", fraction: "0.01", capital: -10 }).success,
    ).toBe(false);
  });

  it("rejects fixed_risk with a fraction of 0 or above 1", () => {
    expect(
      forexSizeSchema.safeParse({ kind: "fixed_risk", fraction: "0", capital: 1000 }).success,
    ).toBe(false);
    expect(
      forexSizeSchema.safeParse({ kind: "fixed_risk", fraction: "1.5", capital: 1000 }).success,
    ).toBe(false);
  });
});
