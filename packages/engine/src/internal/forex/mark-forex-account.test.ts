import { describe, expect, it } from "vitest";
import type { ForexInstrument } from "@fetha/contracts";
import type {
  EngineError,
  ForexAccountValuation,
  ForexOperation,
  ForexOperationValuation,
  MarkForexAccountInput,
} from "../../api";
import { assertDefined } from "../invariant";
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
import { markForexAccount } from "./mark-forex-account";

const AT = "2024-07-02T12:00:00.000Z";

function operation(overrides: Partial<ForexOperation> = {}): ForexOperation {
  return {
    id: "op-1",
    instrument: instrument("EURUSD"),
    side: "buy",
    units: units(100000),
    entry: decimalString("1.1000"),
    openedAt: "2024-07-02T08:00:00.000Z",
    ...overrides,
  };
}

function input(overrides: Partial<MarkForexAccountInput> = {}): MarkForexAccountInput {
  return {
    view: forexView(),
    at: AT,
    account: { currency: "USD" },
    cash: minorUnits(1000000),
    operations: [operation()],
    ...overrides,
  };
}

function marked(overrides: Partial<MarkForexAccountInput> = {}): ForexAccountValuation {
  const result = markForexAccount(input(overrides), FOREX_PROVENANCE_BASE);
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function only(valuation: ForexAccountValuation): ForexOperationValuation {
  return assertDefined(valuation.operations[0], "test: one operation");
}

function failure(overrides: Partial<MarkForexAccountInput>): EngineError {
  const result = markForexAccount(input(overrides), FOREX_PROVENANCE_BASE);
  if (result.ok) throw new Error("expected an error");
  return result.error;
}

const mid = (pair: string, price: string, asOf = "2024-07-02T10:00:00.000Z") =>
  forexQuote(pair, asOf, { bid: price, ask: price });
const gbp = (value: number) => ({ currency: "GBP", minorUnits: value });
const usd = (value: number) => ({ currency: "USD", minorUnits: value });

// OANDA, "Margin-related calculations" (help.oanda.com): GBP account, GBP 50,000 cash, long
// 1,000,000 EUR/GBP at 0.8568, margin rate 3.33333%.
describe("markForexAccount: the OANDA v20 EUR/GBP worked example", () => {
  const oanda = (price: string, overrides: Partial<MarkForexAccountInput> = {}) =>
    marked({
      view: forexView({ quotes: [mid("EURGBP", price)] }),
      account: { currency: "GBP" },
      cash: minorUnits(5000000),
      operations: [
        operation({
          instrument: instrument("EURGBP", {
            margin: { kind: "rate", rate: decimalString("0.0333333") },
          }),
          units: units(1000000),
          entry: decimalString("0.8568"),
        }),
      ],
      ...overrides,
    });

  it.each([
    ["0.8567", 2855664, -10000, 4990000, 2134336, "1.747404"],
    ["0.8537", 2845664, -310000, 4690000, 1844336, "1.648121"],
    ["0.82117", 2737231, -3563000, 1437000, -1300231, "0.524983"],
  ])("at mid %s", (price, used, pnl, equity, free, level) => {
    const valuation = oanda(price);
    expect(valuation.totals).toEqual({
      cash: gbp(5000000),
      unrealizedPnl: gbp(pnl),
      equity: gbp(equity),
      usedMargin: gbp(used),
      freeMargin: gbp(free),
      marginLevel: level,
    });
    expect(valuation.stopOut).toBe(false);
    expect(valuation.stopOutLevel).toBe("0.500000");
    expect(only(valuation).pricePnl).toEqual(gbp(pnl));
    expect(only(valuation).unrealizedPnl).toEqual(gbp(pnl));
    expect(only(valuation).margin).toEqual({
      required: gbp(used),
      leverage: "30.00",
      rate: "0.033333",
      source: "rate",
    });
  });

  it("stops out just below the default level", () => {
    const valuation = oanda("0.82047");
    expect(valuation.totals.marginLevel).toBe("0.499836");
    expect(valuation.stopOut).toBe(true);
  });

  it("stops out at the account's own level", () => {
    const valuation = oanda("0.82117", {
      account: { currency: "GBP", stopOutLevel: decimalString("0.6") },
    });
    expect(valuation.stopOutLevel).toBe("0.600000");
    expect(valuation.stopOut).toBe(true);
  });

  it("reads the pips and lots of the held operation", () => {
    const operationValuation = only(oanda("0.8567"));
    expect(operationValuation.pips).toBe("-1.0");
    expect(operationValuation.lots).toBe("10.00");
    expect(operationValuation.price).toBe("0.85670");
    expect(operationValuation.priceSource).toBe("mid");
    expect(operationValuation.pipValue).toEqual(gbp(10000));
    expect(operationValuation.notional).toEqual(gbp(85670000));
    expect(operationValuation.swap).toBeNull();
    expect(operationValuation.conversion).toEqual([]);
  });
});

describe("markForexAccount: stop-out exactly at the level", () => {
  it("is a stop-out when the margin level equals the stop-out level", () => {
    const valuation = marked({
      view: forexView({ quotes: [mid("EURGBP", "1")] }),
      account: { currency: "GBP" },
      cash: minorUnits(250000),
      operations: [
        operation({
          instrument: instrument("EURGBP", {
            margin: { kind: "rate", rate: decimalString("0.05") },
          }),
          entry: decimalString("1"),
        }),
      ],
    });
    expect(valuation.totals.usedMargin).toEqual(gbp(500000));
    expect(valuation.totals.equity).toEqual(gbp(250000));
    expect(valuation.totals.marginLevel).toBe("0.500000");
    expect(valuation.stopOut).toBe(true);
  });
});

// Same OANDA page: a GBP account long 1,000,000 EUR/USD at 1.0782, converted through GBP/USD.
describe("markForexAccount: the OANDA EUR/USD example in a GBP account", () => {
  it.each([
    ["1.0781", "1.2591", -7942],
    ["1.0721", "1.2471", -489135],
    ["1.03428", "1.2321", -3564646],
  ])("EUR/USD at %s and GBP/USD at %s", (eurusd, gbpusd, pnl) => {
    const valuation = marked({
      view: forexView({ quotes: [mid("EURUSD", eurusd), mid("GBPUSD", gbpusd)] }),
      account: { currency: "GBP" },
      operations: [operation({ units: units(1000000), entry: decimalString("1.0782") })],
    });
    expect(only(valuation).pricePnl).toEqual(gbp(pnl));
    expect(only(valuation).conversion).toEqual([
      { pair: "GBPUSD", price: expect.any(String) as string, inverted: true, stale: null },
    ]);
  });
});

describe("markForexAccount: swap bookings (ADR-0083 section 6)", () => {
  // OANDA financing example: 200,000 units at -2.68% a year, rate to the account 1.5203:
  // one night -22.33, three nights booked once -66.98.
  const eurcad: ForexInstrument = instrument("EURCAD", {
    swap: { kind: "annual_rate", long: decimalString("-0.0268"), short: decimalString("0.01") },
  });
  const heldAcross = (day: string, overrides: Partial<ForexOperation> = {}) =>
    marked({
      at: `2024-07-0${day}T22:00:00.000Z`,
      view: forexView({ quotes: [mid("EURCAD", "1.5203", `2024-07-0${day}T10:00:00.000Z`)] }),
      account: { currency: "CAD" },
      operations: [
        operation({
          instrument: eurcad,
          units: units(200000),
          entry: decimalString("1.5203"),
          openedAt: `2024-07-0${day}T12:00:00.000Z`,
          ...overrides,
        }),
      ],
    });

  it("charges a long CAD 22.33 across a Tuesday rollover", () => {
    const valuation = only(heldAcross("2"));
    expect(valuation.swap).toEqual({ nights: 1, amount: { currency: "CAD", minorUnits: -2233 } });
    expect(valuation.unrealizedPnl).toEqual({ currency: "CAD", minorUnits: -2233 });
  });

  it("charges a long CAD 66.98 across a Wednesday rollover, three nights booked once", () => {
    expect(only(heldAcross("3")).swap).toEqual({
      nights: 3,
      amount: { currency: "CAD", minorUnits: -6698 },
    });
  });

  it("books nothing when no rollover was crossed", () => {
    const valuation = marked({
      operations: [
        operation({
          instrument: eurcad,
          openedAt: "2024-07-02T09:00:00.000Z",
        }),
      ],
      view: forexView({ quotes: [mid("EURCAD", "1.5203"), mid("USDCAD", "1.37")] }),
    });
    expect(only(valuation).swap).toEqual({ nights: 0, amount: usd(0) });
  });

  // Dukascopy rollover example: a long charged 0.71 pips a night, a short credited 0.63.
  it.each([
    ["buy", "2", 1, -710],
    ["buy", "3", 3, -2130],
    ["sell", "2", 1, 630],
    ["sell", "3", 3, 1890],
  ] as const)("books a %s of 100,000 EUR/USD in pips on day %s", (side, day, nights, amount) => {
    const valuation = marked({
      at: `2024-07-0${day}T22:00:00.000Z`,
      view: forexView({ quotes: [mid("EURUSD", "1.1", `2024-07-0${day}T10:00:00.000Z`)] }),
      operations: [
        operation({
          side,
          instrument: instrument("EURUSD", {
            swap: {
              kind: "pips_per_night",
              long: decimalString("-0.71"),
              short: decimalString("0.63"),
            },
          }),
          openedAt: `2024-07-0${day}T12:00:00.000Z`,
        }),
      ],
    });
    expect(only(valuation).swap).toEqual({ nights, amount: usd(amount) });
  });

  it("reads each booking at its own rollover, never later rows", () => {
    const swap = {
      kind: "pips_per_night",
      long: decimalString("-1"),
      short: decimalString("0"),
    } as const;
    const valuation = marked({
      at: "2024-07-03T22:00:00.000Z",
      view: forexView({
        quotes: [
          mid("USDJPY", "150", "2024-07-02T10:00:00.000Z"),
          mid("USDJPY", "100", "2024-07-03T10:00:00.000Z"),
        ],
      }),
      operations: [
        operation({
          instrument: instrument("USDJPY", { swap }),
          entry: decimalString("100"),
          openedAt: "2024-07-02T12:00:00.000Z",
        }),
      ],
    });
    // Tuesday: 100,000 x 0.01 x -1 / 150 = -6.67; Wednesday: 3 x 100,000 x 0.01 x -1 / 100 = -30.
    expect(only(valuation).swap).toEqual({ nights: 4, amount: usd(-3667) });
  });

  it("follows the instrument's own rollover nights", () => {
    const valuation = marked({
      at: "2024-07-04T22:00:00.000Z",
      view: forexView({ quotes: [mid("EURUSD", "1.1", "2024-07-02T10:00:00.000Z")] }),
      operations: [
        operation({
          instrument: instrument("EURUSD", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
            rolloverNights: { monday: 1, tuesday: 1, wednesday: 1, thursday: 3, friday: 0 },
          }),
          openedAt: "2024-07-02T12:00:00.000Z",
        }),
      ],
    });
    expect(only(valuation).swap).toEqual({ nights: 5, amount: usd(-5000) });
  });

  it("counts a rollover with zero nights without reading a price for it", () => {
    const valuation = marked({
      at: "2024-07-05T22:00:00.000Z",
      view: forexView({ quotes: [mid("EURUSD", "1.1", "2024-07-05T10:00:00.000Z")] }),
      operations: [
        operation({
          instrument: instrument("EURUSD", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
            rolloverNights: { monday: 1, tuesday: 1, wednesday: 3, thursday: 1, friday: 0 },
          }),
          openedAt: "2024-07-04T22:00:00.000Z",
        }),
      ],
    });
    expect(only(valuation).swap).toEqual({ nights: 0, amount: usd(0) });
  });

  it("flags a booking whose conversion step is stale at its rollover", () => {
    const valuation = marked({
      at: "2024-07-02T22:00:00.000Z",
      view: forexView({
        quotes: [mid("EURJPY", "170", "2024-07-02T10:00:00.000Z")],
        candles: [forexCandle("USDJPY", "2024-06-27", "2024-06-27T21:00:00.000Z", "160")],
      }),
      operations: [
        operation({
          instrument: instrument("EURJPY", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
          }),
          entry: decimalString("170"),
          openedAt: "2024-07-02T12:00:00.000Z",
        }),
      ],
    });
    expect(only(valuation).swap).toEqual({ nights: 1, amount: usd(-625) });
    expect(only(valuation).notes.map((n) => n.message)).toContain(
      "USDJPY: at least one rollover booking read a price from a session that had already been followed by a closed one",
    );
  });

  it("books a rollover that falls on a holiday", () => {
    const valuation = marked({
      at: "2024-12-25T23:00:00.000Z",
      view: forexView({
        candles: [forexCandle("EURUSD", "2024-12-24", "2024-12-24T22:00:00.000Z", "1.04")],
      }),
      operations: [
        operation({
          instrument: instrument("EURUSD", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
          }),
          entry: decimalString("1.04"),
          openedAt: "2024-12-25T12:00:00.000Z",
        }),
      ],
    });
    expect(only(valuation).swap).toEqual({ nights: 3, amount: usd(-3000) });
    expect(only(valuation).stale).toBeNull();
  });

  it("uses and flags a booking whose reading is stale at its rollover", () => {
    const valuation = marked({
      at: "2024-07-01T22:00:00.000Z",
      view: forexView({
        candles: [forexCandle("EURUSD", "2024-06-27", "2024-06-27T21:00:00.000Z", "1.07")],
      }),
      operations: [
        operation({
          instrument: instrument("EURUSD", {
            swap: {
              kind: "annual_rate",
              long: decimalString("-0.0365"),
              short: decimalString("0"),
            },
          }),
          entry: decimalString("1.07"),
          openedAt: "2024-07-01T12:00:00.000Z",
        }),
      ],
    });
    // 100,000 x 1.07 x -3.65% / 365 = USD -10.70
    expect(only(valuation).swap).toEqual({ nights: 1, amount: usd(-1070) });
    expect(only(valuation).notes.filter((n) => n.code === "stale_price")).toHaveLength(2);
  });

  it("has an unknown swap, P&L and totals when an annual-rate booking has no price at its rollover", () => {
    const valuation = marked({
      at: "2024-07-02T22:00:00.000Z",
      view: forexView({ quotes: [mid("EURUSD", "1.1", "2024-07-02T10:00:00.000Z")] }),
      operations: [
        operation({
          instrument: instrument("EURUSD", {
            swap: {
              kind: "annual_rate",
              long: decimalString("-0.0365"),
              short: decimalString("0"),
            },
          }),
          openedAt: "2024-07-01T12:00:00.000Z",
        }),
      ],
    });
    const operationValuation = only(valuation);
    expect(operationValuation.swap).toEqual({ nights: 2, amount: null });
    expect(operationValuation.pricePnl).toEqual(usd(0));
    expect(operationValuation.unrealizedPnl).toBeNull();
    expect(operationValuation.notes.map((n) => n.code)).toContain("no_market_price");
    expect(valuation.totals.unrealizedPnl).toBeNull();
    expect(valuation.totals.equity).toBeNull();
    expect(valuation.totals.freeMargin).toBeNull();
    expect(valuation.totals.marginLevel).toBeNull();
    expect(valuation.totals.usedMargin).toEqual(usd(366667));
    expect(valuation.stopOut).toBeNull();
  });

  // Review of #413: a pips booking on a pair quoted in the account currency reads no price.
  it("books a pips swap on a pair quoted in the account currency with no reading at its rollovers", () => {
    const valuation = marked({
      at: "2026-06-11T10:00:00.000Z",
      view: forexView({
        candles: [forexCandle("EURUSD", "2026-06-10", "2026-06-10T21:00:00.000Z", "1.1")],
      }),
      operations: [
        operation({
          instrument: instrument("EURUSD", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
          }),
          openedAt: "2026-06-08T12:00:00.000Z",
        }),
      ],
    });
    expect(only(valuation).swap).toEqual({ nights: 5, amount: usd(-5000) });
    expect(only(valuation).unrealizedPnl).toEqual(usd(-5000));
    expect(valuation.totals.equity).toEqual(usd(995000));
    expect(valuation.stopOut).toBe(false);
  });

  it("books a pips swap with only the conversion reading at its rollover", () => {
    const valuation = marked({
      at: "2024-07-02T22:00:00.000Z",
      view: forexView({
        quotes: [
          mid("USDJPY", "160", "2024-07-01T10:00:00.000Z"),
          mid("EURJPY", "170", "2024-07-02T10:00:00.000Z"),
        ],
      }),
      operations: [
        operation({
          instrument: instrument("EURJPY", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
          }),
          entry: decimalString("170"),
          openedAt: "2024-07-01T12:00:00.000Z",
        }),
      ],
    });
    // Two nights of 100,000 x 0.01 x -1 / 160 = USD -6.25
    expect(only(valuation).swap).toEqual({ nights: 2, amount: usd(-1250) });
  });

  it("needs the own pair's price for a pips booking it converts through", () => {
    const valuation = marked({
      at: "2024-07-02T22:00:00.000Z",
      view: forexView({ quotes: [mid("USDJPY", "160", "2024-07-02T10:00:00.000Z")] }),
      operations: [
        operation({
          instrument: instrument("USDJPY", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
          }),
          entry: decimalString("160"),
          openedAt: "2024-07-01T12:00:00.000Z",
        }),
      ],
    });
    expect(only(valuation).swap).toEqual({ nights: 2, amount: null });
  });

  it("has an unknown booking when the conversion has no reading at its rollover", () => {
    const valuation = marked({
      at: "2024-07-02T22:00:00.000Z",
      view: forexView({
        quotes: [
          mid("EURJPY", "170", "2024-07-02T10:00:00.000Z"),
          mid("USDJPY", "160", "2024-07-02T21:30:00.000Z"),
        ],
      }),
      operations: [
        operation({
          instrument: instrument("EURJPY", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
          }),
          entry: decimalString("170"),
          openedAt: "2024-07-02T12:00:00.000Z",
        }),
      ],
    });
    expect(only(valuation).swap).toEqual({ nights: 1, amount: null });
    expect(only(valuation).pricePnl).toEqual(usd(0));
  });

  it("leaves the swap out with a note when the instrument has no rates", () => {
    const valuation = marked({ view: forexView({ quotes: [mid("EURUSD", "1.1010")] }) });
    expect(only(valuation).swap).toBeNull();
    expect(only(valuation).unrealizedPnl).toEqual(only(valuation).pricePnl);
    expect(only(valuation).pricePnl).toEqual(usd(10000));
    expect(only(valuation).notes.map((n) => n.code)).toEqual(["swap_not_modeled"]);
  });
});

describe("markForexAccount: missing data and stale readings", () => {
  it("nulls every derived figure of an operation whose pair has no price, and still succeeds", () => {
    const valuation = marked();
    const operationValuation = only(valuation);
    expect(operationValuation).toMatchObject({
      price: null,
      priceSource: null,
      stale: null,
      pips: null,
      pipValue: null,
      notional: null,
      margin: null,
      pricePnl: null,
      swap: null,
      unrealizedPnl: null,
      conversion: [],
      lots: "1.00",
      entry: "1.10000",
    });
    expect(operationValuation.notes.map((n) => n.code)).toEqual([
      "no_market_price",
      "swap_not_modeled",
    ]);
    expect(valuation.totals).toEqual({
      cash: usd(1000000),
      unrealizedPnl: null,
      equity: null,
      usedMargin: null,
      freeMargin: null,
      marginLevel: null,
    });
    expect(valuation.stopOut).toBeNull();
  });

  it("nulls the money of an operation whose quote currency cannot be converted", () => {
    const valuation = marked({
      view: forexView({ quotes: [mid("EURJPY", "170")] }),
      operations: [operation({ instrument: instrument("EURJPY"), entry: decimalString("169") })],
    });
    expect(only(valuation)).toMatchObject({
      price: "170.000",
      priceSource: "mid",
      pips: null,
      pricePnl: null,
      margin: null,
      unrealizedPnl: null,
    });
    expect(only(valuation).notes).toContainEqual({
      code: "no_market_price",
      message: "EURJPY: no visible price converts its quote currency to USD",
    });
  });

  it("flags a stale mark and a stale conversion step, naming each pair", () => {
    const valuation = marked({
      view: forexView({
        candles: [
          forexCandle("EURUSD", "2024-06-27", "2024-06-27T21:00:00.000Z", "1.07"),
          forexCandle("GBPUSD", "2024-06-27", "2024-06-27T21:00:00.000Z", "1.26"),
        ],
      }),
      account: { currency: "GBP" },
    });
    expect(only(valuation).stale).toEqual({ session: "2024-06-27" });
    expect(only(valuation).conversion[0]?.stale).toEqual({ session: "2024-06-27" });
    expect(
      only(valuation)
        .notes.filter((n) => n.code === "stale_price")
        .map((n) => n.message),
    ).toEqual([
      "EURUSD: priced from session 2024-06-27, and a later forex session has closed since",
      "GBPUSD: priced from session 2024-06-27, and a later forex session has closed since",
    ]);
  });

  it("ignores rows after `at`", () => {
    const valuation = marked({
      view: forexView({
        quotes: [mid("EURUSD", "1.1010"), mid("EURUSD", "1.5", "2024-07-02T12:00:00.001Z")],
      }),
    });
    expect(only(valuation).price).toBe("1.10100");
    expect(valuation.provenance.truncated).toEqual([
      { collection: "quotes", ticker: "EURUSD", dropped: 1, reason: "after_at" },
    ]);
  });

  it("rolls one note per distinct code up from the operations, in noteCodes order", () => {
    const valuation = marked({
      view: forexView({ quotes: [mid("EURUSD", "1.1")] }),
      operations: [
        operation({ id: "a" }),
        operation({ id: "b", instrument: instrument("GBPUSD"), entry: decimalString("1.27") }),
      ],
    });
    expect(valuation.notes).toEqual([
      {
        code: "no_market_price",
        message: "operation b carries no_market_price; see its own notes",
      },
      {
        code: "swap_not_modeled",
        message: "operations a, b carry swap_not_modeled; see their own notes",
      },
    ]);
  });
});

describe("markForexAccount: the account", () => {
  it("has no margin level and no stop-out with no operation", () => {
    const valuation = marked({ operations: [] });
    expect(valuation.totals).toEqual({
      cash: usd(1000000),
      unrealizedPnl: usd(0),
      equity: usd(1000000),
      usedMargin: usd(0),
      freeMargin: usd(1000000),
      marginLevel: null,
    });
    expect(valuation.stopOut).toBe(false);
    expect(valuation.notes).toEqual([]);
    expect(valuation.currency).toBe("USD");
    expect(valuation.at).toBe(AT);
  });

  it("has no margin level and no stop-out when the used margin rounds to zero", () => {
    const valuation = marked({
      view: forexView({ quotes: [mid("EURUSD", "1.1")] }),
      operations: [
        operation({
          units: units(1),
          instrument: instrument("EURUSD", {
            margin: { kind: "rate", rate: decimalString("0.001") },
          }),
        }),
      ],
    });
    expect(valuation.totals.usedMargin).toEqual(usd(0));
    expect(valuation.totals.marginLevel).toBeNull();
    expect(valuation.stopOut).toBe(false);
  });

  it("counts a JPY account in whole yen", () => {
    const valuation = marked({
      view: forexView({ quotes: [mid("USDJPY", "160.5")] }),
      account: { currency: "JPY" },
      cash: minorUnits(1000000),
      operations: [
        operation({
          instrument: instrument("USDJPY"),
          units: units(1000),
          entry: decimalString("160"),
        }),
      ],
    });
    expect(only(valuation).pricePnl).toEqual({ currency: "JPY", minorUnits: 500 });
    expect(valuation.totals.equity).toEqual({ currency: "JPY", minorUnits: 1000500 });
  });

  it("ignores a reciprocal row an hour older than the own pair's mark", () => {
    const usdjpy = mid("USDJPY", "155", "2024-07-02T11:00:00.000Z");
    const jpyusd = mid("JPYUSD", "0.0064", "2024-07-02T10:00:00.000Z");
    for (const quotes of [[usdjpy], [usdjpy, jpyusd]]) {
      const valuation = marked({
        view: forexView({ quotes }),
        operations: [operation({ instrument: instrument("USDJPY"), entry: decimalString("160") })],
      });
      // (155 - 160) x 100,000 / 155 = USD -3,225.81
      expect(only(valuation).pricePnl).toEqual(usd(-322581));
    }
  });

  it("converts a held USD/JPY at its own mark", () => {
    const valuation = marked({
      view: forexView({ quotes: [mid("USDJPY", "160")] }),
      operations: [operation({ instrument: instrument("USDJPY"), entry: decimalString("150") })],
    });
    // (160 - 150) x 100,000 / 160 = USD 6,250.00
    expect(only(valuation).pricePnl).toEqual(usd(625000));
    expect(only(valuation).conversion).toEqual([
      { pair: "USDJPY", price: "160.000", inverted: true, stale: null },
    ]);
  });
});

describe("markForexAccount: date bounds", () => {
  it("accepts an at on 2099-12-31 and books the rollovers up to it", () => {
    const valuation = marked({
      at: "2099-12-31T23:59:59.999Z",
      view: forexView({ quotes: [mid("EURUSD", "1.1", "2099-12-30T10:00:00.000Z")] }),
      operations: [
        operation({
          instrument: instrument("EURUSD", {
            swap: { kind: "pips_per_night", long: decimalString("-1"), short: decimalString("0") },
          }),
          openedAt: "2099-12-29T12:00:00.000Z",
        }),
      ],
    });
    expect(only(valuation).swap?.nights).toBeGreaterThan(0);
  });
});

describe("markForexAccount: whole-call errors", () => {
  it.each<[string, Partial<MarkForexAccountInput>, string]>([
    ["an at before 1987", { at: "1986-06-01T00:00:00.000Z", operations: [] }, "at"],
    ["an at after 2099", { at: "2100-01-01T00:00:00.000Z", operations: [] }, "at"],
    [
      "an operation opened at a malformed instant",
      { operations: [operation({ openedAt: "2024-07-02" })] },
      "operations[0].openedAt",
    ],
    [
      "a stop-out level outside (0, 1]",
      { account: { currency: "USD", stopOutLevel: decimalString("0") } },
      "account.stopOutLevel",
    ],
    ["a cash amount that is not a safe integer", { cash: minorUnits(0.5) }, "cash"],
    ["a repeated operation id", { operations: [operation(), operation()] }, "operations"],
    [
      "an operation opened after at",
      { operations: [operation({ openedAt: "2024-07-02T12:00:00.001Z" })] },
      "operations[0].openedAt",
    ],
    [
      "an operation opened before 1987",
      { operations: [operation({ openedAt: "1986-06-01T00:00:00.000Z" })] },
      "operations[0].openedAt",
    ],
    [
      "a non-positive entry",
      { operations: [operation({ entry: decimalString("0") })] },
      "operations[0].entry",
    ],
    [
      "a unit count of zero",
      { operations: [operation({ units: units(0) })] },
      "operations[0].units",
    ],
    [
      "a zero pip size",
      {
        operations: [
          operation({ instrument: instrument("EURUSD", { pipSize: decimalString("0") }) }),
        ],
      },
      "operations[0].instrument.pipSize",
    ],
    [
      "a leverage below 1",
      {
        operations: [
          operation({
            instrument: instrument("EURUSD", {
              margin: { kind: "leverage", ratio: decimalString("0") },
            }),
          }),
        ],
      },
      "operations[0].instrument.margin.ratio",
    ],
    [
      "a duplicated quote",
      { view: forexView({ quotes: [mid("EURUSD", "1.1"), mid("EURUSD", "1.2")] }) },
      "view.quotes",
    ],
    [
      "a duplicated candle",
      {
        view: forexView({
          candles: [
            forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.1"),
            forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.2"),
          ],
        }),
      },
      "view.candles",
    ],
    [
      "a visible non-positive price of a referenced pair",
      {
        view: forexView({
          candles: [forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "0")],
        }),
      },
      "view.candles[0].open",
    ],
  ])("returns invalid_input for %s", (_name, overrides, path) => {
    expect(failure(overrides)).toMatchObject({ code: "invalid_input", path });
  });

  it.each<[string, Partial<MarkForexAccountInput>, string, string]>([
    [
      "an operation's money figure beyond a safe integer of minor units",
      {
        view: forexView({ quotes: [mid("EURUSD", "1000000000000")] }),
        operations: [operation({ units: units(100_000_000) })],
      },
      "operations[0]",
      "notional",
    ],
    [
      "a swap beyond a safe integer of minor units",
      {
        at: "2024-07-02T22:00:00.000Z",
        view: forexView({ quotes: [mid("EURUSD", "1.1")] }),
        operations: [
          operation({
            units: units(100_000_000),
            instrument: instrument("EURUSD", {
              swap: {
                kind: "pips_per_night",
                long: decimalString("-1000000000000"),
                short: decimalString("0"),
              },
            }),
          }),
        ],
      },
      "operations[0]",
      "swap",
    ],
    [
      "a price P&L and swap whose sum is beyond a safe integer of minor units",
      {
        at: "2024-07-02T22:00:00.000Z",
        view: forexView({ quotes: [mid("EURUSD", "500001")] }),
        operations: [
          operation({
            units: units(100_000_000),
            entry: decimalString("1"),
            instrument: instrument("EURUSD", {
              margin: { kind: "rate", rate: decimalString("0.01") },
              swap: {
                kind: "pips_per_night",
                long: decimalString("5000000000"),
                short: decimalString("0"),
              },
            }),
          }),
        ],
      },
      "operations[0]",
      "unrealizedPnl",
    ],
    [
      "a total beyond a safe integer of minor units",
      {
        view: forexView({ quotes: [mid("EURUSD", "1.2")] }),
        cash: minorUnits(Number.MAX_SAFE_INTEGER),
      },
      "operations",
      "equity",
    ],
  ])("names the figure for %s", (_name, overrides, path, figure) => {
    expect(failure(overrides)).toEqual({
      code: "invalid_input",
      path,
      message: `${figure} exceeds a safe integer of minor units`,
    });
  });
});
