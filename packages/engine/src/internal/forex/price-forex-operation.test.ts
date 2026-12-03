import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import type { ForexSize } from "@fetha/contracts";
import type {
  EngineError,
  ForexOperationPricing,
  PriceForexOperationInput,
  Result,
} from "../../api";
import { decimalString } from "../../test/support";
import {
  forexCandle,
  forexQuote,
  forexView,
  instrument,
  minorUnits,
  units,
  FOREX_PROVENANCE_BASE,
} from "../../test/forex-support";
import { priceForexOperation } from "./price-forex-operation";

const AT = "2024-07-02T12:00:00.000Z";

type Overrides = {
  [K in keyof PriceForexOperationInput]?: PriceForexOperationInput[K] | undefined;
};

function input(overrides: Overrides = {}): PriceForexOperationInput {
  const merged = {
    view: forexView(),
    at: AT,
    account: { currency: "USD" },
    instrument: instrument("EURUSD"),
    side: "buy",
    size: { kind: "units", units: units(100000) },
    entry: decimalString("1.1000"),
    ...overrides,
  };
  return Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== undefined),
  ) as PriceForexOperationInput;
}

function priced(overrides: Overrides = {}): ForexOperationPricing {
  const result = priceForexOperation(input(overrides), FOREX_PROVENANCE_BASE);
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failure(overrides: Overrides): EngineError {
  const result: Result<ForexOperationPricing> = priceForexOperation(
    input(overrides),
    FOREX_PROVENANCE_BASE,
  );
  if (result.ok) throw new Error("expected an error");
  return result.error;
}

const usd = (value: number) => ({ currency: "USD", minorUnits: value });
const fixedRisk = (fraction: string, capital: number): ForexSize => ({
  kind: "fixed_risk",
  fraction: decimalString(fraction),
  capital: minorUnits(capital),
});

describe("priceForexOperation: pip value (OANDA, What is a pip)", () => {
  it("is USD 10.00 for 100,000 EUR/USD in a USD account", () => {
    const pricing = priced();
    expect(pricing.pipValue).toEqual(usd(1000));
    expect(pricing.pipSize).toBe("0.0001");
    expect(pricing.lots).toBe("1.00");
    expect(pricing.entry).toBe("1.10000");
    expect(pricing.entrySource).toBe("given");
    expect(pricing.notional).toEqual(usd(11000000));
    expect(pricing.conversion).toEqual([]);
  });

  it("is USD 6.49 for 100,000 USD/JPY entered at 154.01, converted through its own pair", () => {
    const pricing = priced({ instrument: instrument("USDJPY"), entry: decimalString("154.01") });
    expect(pricing.pipValue).toEqual(usd(649));
    expect(pricing.pipSize).toBe("0.01");
    expect(pricing.entry).toBe("154.010");
    expect(pricing.conversion).toEqual([
      { pair: "USDJPY", price: "154.010", inverted: true, stale: null },
    ]);
  });

  it("is USD 6.49 for 100,000 EUR/JPY with USD/JPY visible at 154.01", () => {
    const pricing = priced({
      view: forexView({
        quotes: [forexQuote("USDJPY", "2024-07-02T10:00:00.000Z", { last: "154.01" })],
      }),
      instrument: instrument("EURJPY"),
      entry: decimalString("165.00"),
    });
    expect(pricing.pipValue).toEqual(usd(649));
    expect(pricing.conversion).toEqual([
      { pair: "USDJPY", price: "154.010", inverted: true, stale: null },
    ]);
  });

  it("takes the instrument's own pip size and reports prices at its pipette", () => {
    const pricing = priced({
      instrument: instrument("EURUSD", { pipSize: decimalString("0.001") }),
      stop: decimalString("1.09"),
    });
    expect(pricing.pipSize).toBe("0.001");
    expect(pricing.entry).toBe("1.1000");
    expect(pricing.stopPips).toBe("10.0");
    expect(pricing.pipValue).toEqual(usd(10000));
  });

  // Review of #413: a JPYUSD row once replaced the scenario price in the own-pair step.
  it("converts USD/JPY at the scenario price whether or not its reciprocal is in the view", () => {
    const usdjpy = forexQuote("USDJPY", "2024-07-02T10:00:00.000Z", {
      bid: "154.995",
      ask: "155.005",
    });
    const jpyusd = forexQuote("JPYUSD", "2024-07-02T11:00:00.000Z", {
      bid: "0.0064",
      ask: "0.0064",
    });
    for (const quotes of [[usdjpy], [usdjpy, jpyusd]]) {
      const pricing = priced({
        view: forexView({ quotes }),
        instrument: instrument("USDJPY"),
        entry: decimalString("160.000"),
        stop: decimalString("158.000"),
      });
      expect([
        pricing.notional.minorUnits,
        pricing.margin.required.minorUnits,
        pricing.pipValue.minorUnits,
        pricing.risk?.minorUnits,
      ]).toEqual([10000000, 333333, 625, 127215]);
      expect(pricing.conversion).toEqual([
        { pair: "USDJPY", price: "160.000", inverted: true, stale: null },
      ]);
    }
  });

  it("counts a JPY account in whole yen", () => {
    const pricing = priced({
      account: { currency: "JPY" },
      instrument: instrument("EURJPY"),
      size: { kind: "units", units: units(10000) },
      entry: decimalString("165.123"),
    });
    expect(pricing.pipValue).toEqual({ currency: "JPY", minorUnits: 100 });
    expect(pricing.notional).toEqual({ currency: "JPY", minorUnits: 1651230 });
  });
});

describe("priceForexOperation: margin (ESMA71-98-128)", () => {
  it("defaults a major pair to 1:30: USD 3,666.67 on 100,000 EUR/USD at 1.1000", () => {
    expect(priced().margin).toEqual({
      required: usd(366667),
      leverage: "30.00",
      rate: "0.033333",
      source: "esma_default",
    });
  });

  it("defaults a non-major pair such as AUD/USD to 1:20", () => {
    expect(
      priced({ instrument: instrument("AUDUSD"), entry: decimalString("0.6600") }).margin,
    ).toEqual({
      required: usd(330000),
      leverage: "20.00",
      rate: "0.050000",
      source: "esma_default",
    });
  });

  it("applies the instrument's own leverage or rate, reporting both at their scales", () => {
    expect(
      priced({
        instrument: instrument("EURUSD", {
          margin: { kind: "leverage", ratio: decimalString("50") },
        }),
      }).margin,
    ).toEqual({ required: usd(220000), leverage: "50.00", rate: "0.020000", source: "leverage" });
    expect(
      priced({
        instrument: instrument("EURUSD", {
          margin: { kind: "rate", rate: decimalString("0.0333333") },
        }),
      }).margin,
    ).toEqual({ required: usd(366666), leverage: "30.00", rate: "0.033333", source: "rate" });
  });
});

describe("priceForexOperation: reading the entry and the spread (ADR-0088 sections 5 and 6)", () => {
  it("prices at the mid of a two-sided quote and takes its spread before the setting", () => {
    const pricing = priced({
      view: forexView({
        quotes: [
          forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { bid: "1.09995", ask: "1.10005" }),
        ],
      }),
      instrument: instrument("EURUSD", { spreadPips: decimalString("3") }),
      entry: undefined,
    });
    expect(pricing.entry).toBe("1.10000");
    expect(pricing.entrySource).toBe("mid");
    expect(pricing.stale).toBeNull();
    expect(pricing.spread).toEqual({ pips: "1.0", source: "quote", cost: usd(1000) });
    expect(pricing.notes.map((n) => n.code)).toEqual(["swap_not_modeled"]);
  });

  it("keeps the full precision of a mid finer than the pipette", () => {
    const pricing = priced({
      view: forexView({
        quotes: [
          forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { bid: "1.08501", ask: "1.08512" }),
        ],
      }),
      entry: undefined,
    });
    expect(pricing.entry).toBe("1.085065");
    expect(pricing.spread?.pips).toBe("1.1");
  });

  // Review of #413: a quote whose bid equals its ask is a mid written twice, not a zero spread.
  it("leaves a zero-width quote's spread to the setting", () => {
    const pricing = priced({
      view: forexView({
        quotes: [
          forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { bid: "1.1000", ask: "1.1000" }),
        ],
      }),
      instrument: instrument("EURUSD", { spreadPips: decimalString("1.5") }),
      entry: undefined,
      stop: decimalString("1.0970"),
    });
    expect(pricing.entrySource).toBe("mid");
    expect(pricing.spread).toEqual({ pips: "1.5", source: "settings", cost: usd(1500) });
    expect(pricing.risk).toEqual(usd(31500));
  });

  it("leaves the spread out of a zero-width quote with no setting, and says so", () => {
    const pricing = priced({
      view: forexView({
        quotes: [
          forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { bid: "1.1000", ask: "1.1000" }),
        ],
      }),
      entry: undefined,
      stop: decimalString("1.0970"),
    });
    expect(pricing.spread).toBeNull();
    expect(pricing.risk).toEqual(usd(30000));
    expect(pricing.notes.map((n) => n.code)).toContain("spread_not_modeled");
  });

  it("uses the setting when the quote has only a last price", () => {
    const pricing = priced({
      view: forexView({
        quotes: [forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { last: "1.1" })],
      }),
      instrument: instrument("EURUSD", { spreadPips: decimalString("1.5") }),
      entry: undefined,
    });
    expect(pricing.entrySource).toBe("last");
    expect(pricing.spread).toEqual({ pips: "1.5", source: "settings", cost: usd(1500) });
  });

  it("leaves the spread out with a note when neither the data nor the setting has one", () => {
    const pricing = priced();
    expect(pricing.spread).toBeNull();
    expect(pricing.notes.map((n) => n.code)).toContain("spread_not_modeled");
  });

  it("takes the spread from the pair's reading even when the entry is given, and describes that reading", () => {
    const pricing = priced({
      view: forexView({
        quotes: [
          forexQuote("EURUSD", "2024-06-28T10:00:00.000Z", { bid: "1.0999", ask: "1.1001" }),
        ],
      }),
      entry: decimalString("1.2"),
    });
    expect(pricing.entry).toBe("1.20000");
    expect(pricing.entrySource).toBe("given");
    expect(pricing.spread?.source).toBe("quote");
    expect(pricing.stale).toEqual({ session: "2024-06-28" });
  });

  it("does not describe a reading it did not use", () => {
    const pricing = priced({
      view: forexView({
        candles: [forexCandle("EURUSD", "2024-06-28", "2024-06-28T21:00:00.000Z", "1.07")],
      }),
    });
    expect(pricing.stale).toBeNull();
    expect(pricing.notes.map((n) => n.code)).not.toContain("stale_price");
  });

  it("flags a stale entry and names the pair", () => {
    const pricing = priced({
      view: forexView({
        candles: [forexCandle("EURUSD", "2024-06-28", "2024-06-28T21:00:00.000Z", "1.07")],
      }),
      entry: undefined,
    });
    expect(pricing.entrySource).toBe("close");
    expect(pricing.stale).toEqual({ session: "2024-06-28" });
    expect(pricing.notes).toContainEqual({
      code: "stale_price",
      message: "EURUSD: priced from session 2024-06-28, and a later forex session has closed since",
    });
  });

  it("keeps Friday's close fresh through the weekend", () => {
    const pricing = priced({
      at: "2024-07-07T22:00:00.000Z",
      view: forexView({
        candles: [forexCandle("EURUSD", "2024-07-05", "2024-07-05T21:00:00.000Z", "1.08")],
      }),
      entry: undefined,
    });
    expect(pricing.stale).toBeNull();
  });

  it("flags a stale conversion step and names its pair", () => {
    const pricing = priced({
      view: forexView({
        candles: [forexCandle("USDJPY", "2024-06-28", "2024-06-28T21:00:00.000Z", "161.00")],
      }),
      instrument: instrument("EURJPY"),
      entry: decimalString("173.00"),
    });
    expect(pricing.conversion).toEqual([
      { pair: "USDJPY", price: "161.000", inverted: true, stale: { session: "2024-06-28" } },
    ]);
    expect(pricing.notes).toContainEqual({
      code: "stale_price",
      message: "USDJPY: priced from session 2024-06-28, and a later forex session has closed since",
    });
  });

  it("reads the own pair's stale entry once, for the pair and its conversion step alike", () => {
    const pricing = priced({
      view: forexView({
        candles: [forexCandle("USDJPY", "2024-06-28", "2024-06-28T21:00:00.000Z", "161.00")],
      }),
      instrument: instrument("USDJPY"),
      entry: undefined,
    });
    expect(pricing.conversion[0]?.stale).toEqual({ session: "2024-06-28" });
    expect(pricing.notes.filter((n) => n.code === "stale_price")).toHaveLength(1);
  });

  it("asks for the pair when it has no price and no entry is given", () => {
    expect(failure({ entry: undefined })).toEqual({
      code: "insufficient_data",
      needed: {
        from: AT,
        to: AT,
        instruments: ["EURUSD"],
        timeframes: [],
        collections: ["candles", "quotes"],
      },
    });
  });

  it("asks for the conversion candidates in preference order when none has a price", () => {
    expect(
      failure({
        account: { currency: "CAD" },
        instrument: instrument("EURGBP"),
        entry: decimalString("0.85"),
      }),
    ).toEqual({
      code: "insufficient_data",
      needed: {
        from: AT,
        to: AT,
        instruments: ["GBPCAD", "CADGBP", "GBPUSD", "USDGBP", "USDCAD", "CADUSD"],
        timeframes: [],
        collections: ["candles", "quotes"],
      },
    });
  });
});

describe("priceForexOperation: risk, reward and swap (ADR-0088 section 6)", () => {
  it("charges the whole spread against both the risk and the reward", () => {
    const pricing = priced({
      instrument: instrument("EURUSD", { spreadPips: decimalString("1") }),
      stop: decimalString("1.0970"),
      target: decimalString("1.1060"),
    });
    expect(pricing.stop).toBe("1.09700");
    expect(pricing.target).toBe("1.10600");
    expect(pricing.stopPips).toBe("30.0");
    expect(pricing.targetPips).toBe("60.0");
    expect(pricing.risk).toEqual(usd(31000));
    expect(pricing.reward).toEqual(usd(59000));
    expect(pricing.rewardToRisk).toBe("1.903226");
  });

  it("reports the price distance alone when no spread is known", () => {
    const pricing = priced({ stop: decimalString("1.0970"), target: decimalString("1.1060") });
    expect(pricing.risk).toEqual(usd(30000));
    expect(pricing.reward).toEqual(usd(60000));
    expect(pricing.rewardToRisk).toBe("2.000000");
  });

  it("lets the spread eat a target closer than the spread", () => {
    const pricing = priced({
      instrument: instrument("EURUSD", { spreadPips: decimalString("2") }),
      target: decimalString("1.1001"),
    });
    expect(pricing.reward).toEqual(usd(-1000));
    expect(pricing.risk).toBeNull();
    expect(pricing.rewardToRisk).toBeNull();
  });

  it("has no ratio when the rounded risk is zero", () => {
    const pricing = priced({
      size: { kind: "units", units: units(1) },
      stop: decimalString("1.0999"),
      target: decimalString("1.2"),
    });
    expect(pricing.risk).toEqual(usd(0));
    expect(pricing.rewardToRisk).toBeNull();
  });

  it("converts the risk at the stop and the reward at the target when the own pair converts", () => {
    const pricing = priced({
      instrument: instrument("USDJPY"),
      entry: decimalString("154.01"),
      stop: decimalString("153.01"),
      target: decimalString("155.01"),
    });
    expect(pricing.risk).toEqual(usd(65355));
    expect(pricing.reward).toEqual(usd(64512));
  });

  it("prices a sell with its stop above and its target below the entry", () => {
    const pricing = priced({
      side: "sell",
      stop: decimalString("1.1030"),
      target: decimalString("1.0940"),
    });
    expect(pricing.risk).toEqual(usd(30000));
    expect(pricing.reward).toEqual(usd(60000));
  });

  // Dukascopy rollover example: a long charged 0.71 pips a night.
  it("prices one night of swap in pips at the entry", () => {
    const pricing = priced({
      instrument: instrument("EURUSD", {
        swap: {
          kind: "pips_per_night",
          long: decimalString("-0.71"),
          short: decimalString("0.63"),
        },
      }),
    });
    expect(pricing.swapPerNight).toEqual(usd(-710));
    expect(pricing.notes.map((n) => n.code)).not.toContain("swap_not_modeled");
  });

  // OANDA financing example: 200,000 units, -2.68% a year, rate to the account 1.5203.
  it("prices one night of an annual swap rate at the entry", () => {
    const pricing = priced({
      account: { currency: "CAD" },
      instrument: instrument("EURCAD", {
        swap: { kind: "annual_rate", long: decimalString("-0.0268"), short: decimalString("0.01") },
      }),
      size: { kind: "units", units: units(200000) },
      entry: decimalString("1.5203"),
    });
    expect(pricing.swapPerNight).toEqual({ currency: "CAD", minorUnits: -2233 });
  });

  it("leaves the swap out with a note when the instrument has no rates", () => {
    const pricing = priced();
    expect(pricing.swapPerNight).toBeNull();
    expect(pricing.notes.map((n) => n.code)).toEqual(["spread_not_modeled", "swap_not_modeled"]);
  });
});

describe("priceForexOperation: sizing by risk (hand-computed from ADR-0088 section 6)", () => {
  const sized = (overrides: Overrides = {}) =>
    priced({
      size: fixedRisk("0.01", 1000000),
      instrument: instrument("EURUSD", { minimumTradeSize: units(1000) }),
      stop: decimalString("1.0970"),
      ...overrides,
    });

  it("risks USD 99.00 with 33,000 units on USD 10,000.00 at 1% and a 30-pip stop", () => {
    const pricing = sized();
    expect(pricing.units).toBe(33000);
    expect(pricing.lots).toBe("0.33");
    expect(pricing.risk).toEqual(usd(9900));
    expect(pricing.sizing).toEqual({
      fraction: "0.010000",
      capital: usd(1000000),
      limitedBy: "risk",
    });
  });

  it("sizes smaller when the spread adds to the loss per unit", () => {
    const pricing = sized({
      instrument: instrument("EURUSD", {
        minimumTradeSize: units(1000),
        spreadPips: decimalString("1"),
      }),
    });
    expect(pricing.units).toBe(32000);
    expect(pricing.risk).toEqual(usd(9920));
  });

  // 72,000 x 0.50000 / 36 is exactly USD 1,000.00; a per-unit margin of 0.5 / 36 rounded to
  // decimal.js's 20 digits lands just above it and used to drop the last affordable unit.
  it("takes a margin bound that equals the capital exactly", () => {
    const pricing = sized({
      size: fixedRisk("0.001", 100000),
      instrument: instrument("EURUSD", {
        minimumTradeSize: units(1),
        margin: { kind: "leverage", ratio: decimalString("36") },
        spreadPips: decimalString("0"),
      }),
      entry: decimalString("0.50000"),
      stop: decimalString("0.49999"),
    });
    expect(pricing.units).toBe(72000);
    expect(pricing.margin.required).toEqual(usd(100000));
    expect(pricing.sizing?.limitedBy).toBe("margin");
  });

  // 75,000 USD/CHF in a USD account is USD 75,000.00 of notional at any entry, so the default
  // 1:30 margin is USD 2,500.00, exactly the capital; a rounded 1 / 0.85028 used to cost a step.
  it.each(["0.85028", "0.85029"])(
    "sizes 75,000 USD/CHF at %s, a margin bound the capital meets exactly",
    (entry) => {
      const pricing = priced({
        instrument: instrument("USDCHF"),
        size: fixedRisk("0.05", 250000),
        entry: decimalString(entry),
        stop: decimalString(new Decimal(entry).sub("0.0010").toFixed()),
      });
      expect(pricing.units).toBe(75000);
      expect(pricing.notional).toEqual(usd(7500000));
      expect(pricing.margin.required).toEqual(usd(250000));
      expect(pricing.sizing?.limitedBy).toBe("margin");
    },
  );

  it("is limited by margin when the margin bound is strictly smaller", () => {
    const pricing = sized({
      instrument: instrument("EURUSD", { margin: { kind: "leverage", ratio: decimalString("1") } }),
    });
    expect(pricing.units).toBe(9000);
    expect(pricing.sizing?.limitedBy).toBe("margin");
  });

  it("stays limited by risk on a tie", () => {
    const pricing = sized({
      instrument: instrument("EURUSD", { margin: { kind: "leverage", ratio: decimalString("1") } }),
      stop: decimalString("1.0895"),
    });
    expect(pricing.units).toBe(9000);
    expect(pricing.sizing?.limitedBy).toBe("risk");
  });

  it("is unsizeable when one minimum trade size is over the budget", () => {
    const result = priceForexOperation(
      input({ size: fixedRisk("0.0001", 1000000), stop: decimalString("1.0970") }),
      FOREX_PROVENANCE_BASE,
    );
    expect(result).toEqual({
      ok: false,
      error: { code: "unsizeable", reason: "unaffordable_budget" },
    });
  });
});

describe("priceForexOperation: whole-call errors", () => {
  it.each<[string, Overrides, string]>([
    ["an at before 1987", { at: "1986-12-31T12:00:00.000Z" }, "at"],
    ["an at after 2099", { at: "2100-01-01T00:00:00.000Z" }, "at"],
    ["a non-positive entry", { entry: decimalString("0") }, "entry"],
    ["a non-positive stop", { stop: decimalString("0") }, "stop"],
    ["a non-positive target", { target: decimalString("-1") }, "target"],
    [
      "a zero pip size",
      { instrument: instrument("EURUSD", { pipSize: decimalString("0") }) },
      "instrument.pipSize",
    ],
    [
      "a leverage below 1",
      {
        instrument: instrument("EURUSD", {
          margin: { kind: "leverage", ratio: decimalString("0.9") },
        }),
      },
      "instrument.margin.ratio",
    ],
    [
      "a margin rate outside (0, 1]",
      { instrument: instrument("EURUSD", { margin: { kind: "rate", rate: decimalString("0") } }) },
      "instrument.margin.rate",
    ],
    [
      "a stop-out level outside (0, 1]",
      { account: { currency: "USD", stopOutLevel: decimalString("1.2") } },
      "account.stopOutLevel",
    ],
    [
      "a negative spread",
      { instrument: instrument("EURUSD", { spreadPips: decimalString("-1") }) },
      "instrument.spreadPips",
    ],
    [
      "rollover nights outside 0..7",
      {
        instrument: instrument("EURUSD", {
          rolloverNights: { monday: 1, tuesday: 1, wednesday: 8, thursday: 1, friday: 1 },
        }),
      },
      "instrument.rolloverNights.wednesday",
    ],
    ["a buy stop above the entry", { stop: decimalString("1.2") }, "stop"],
    ["a stop equal to the entry", { stop: decimalString("1.1") }, "stop"],
    ["a sell stop below the entry", { side: "sell", stop: decimalString("1.0") }, "stop"],
    ["a buy target below the entry", { target: decimalString("1.0") }, "target"],
    ["a target equal to the entry", { target: decimalString("1.1") }, "target"],
    ["a sell target above the entry", { side: "sell", target: decimalString("1.2") }, "target"],
    ["fixed_risk without a stop", { size: fixedRisk("0.01", 1000000) }, "stop"],
    [
      "a fraction of zero",
      { size: fixedRisk("0", 1000000), stop: decimalString("1.09") },
      "size.fraction",
    ],
    [
      "a fraction above 1",
      { size: fixedRisk("1.5", 1000000), stop: decimalString("1.09") },
      "size.fraction",
    ],
    [
      "a capital of zero",
      { size: fixedRisk("0.01", 0), stop: decimalString("1.09") },
      "size.capital",
    ],
    ["a unit count of zero", { size: { kind: "units", units: units(0) } }, "size.units"],
    [
      "a sized result beyond 100,000,000 units",
      { size: fixedRisk("1", 900_000_000_000_000), stop: decimalString("1.0999") },
      "size",
    ],
    [
      "a duplicated candle",
      {
        view: forexView({
          candles: [
            forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.08"),
            forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.09"),
          ],
        }),
      },
      "view.candles",
    ],
    [
      "a duplicated quote",
      {
        view: forexView({
          quotes: [
            forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { last: "1.08" }),
            forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { last: "1.09" }),
          ],
        }),
      },
      "view.quotes",
    ],
    [
      "a visible non-positive price of a referenced pair",
      {
        view: forexView({
          quotes: [forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { last: "0" })],
        }),
      },
      "view.quotes[0].last",
    ],
  ])("returns invalid_input for %s", (_name, overrides, path) => {
    expect(failure(overrides)).toMatchObject({ code: "invalid_input", path });
  });

  it("names the money figure beyond a safe integer of minor units at the size path", () => {
    expect(
      failure({
        size: { kind: "units", units: units(100_000_000) },
        entry: decimalString("1000000000000"),
      }),
    ).toEqual({
      code: "invalid_input",
      path: "size",
      message: "notional exceeds a safe integer of minor units",
    });
  });
});

describe("priceForexOperation: date bounds", () => {
  it("accepts an at on 2099-12-31", () => {
    expect(priced({ at: "2099-12-31T23:59:59.999Z" }).at).toBe("2099-12-31T23:59:59.999Z");
  });
});

describe("priceForexOperation: provenance", () => {
  it("reports the referenced pairs' rows after `at` and the unreferenced ones", () => {
    const pricing = priced({
      instrument: instrument("EURJPY"),
      entry: decimalString("165"),
      view: forexView({
        quotes: [
          forexQuote("USDJPY", "2024-07-02T10:00:00.000Z", { last: "154.01" }),
          forexQuote("USDJPY", "2024-07-02T13:00:00.000Z", { last: "154.5" }),
        ],
        candles: [forexCandle("GBPUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.27")],
      }),
    });
    expect(pricing.provenance).toEqual({
      ...FOREX_PROVENANCE_BASE,
      truncated: [
        { collection: "candles", ticker: "GBPUSD", dropped: 1, reason: "unreferenced_instrument" },
        { collection: "quotes", ticker: "USDJPY", dropped: 1, reason: "after_at" },
      ],
    });
  });
});
