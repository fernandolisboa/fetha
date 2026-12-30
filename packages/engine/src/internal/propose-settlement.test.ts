import { describe, expect, it } from "vitest";
import type {
  Candle,
  CorporateActionFactor,
  MarketView,
  Operation,
  OptionSeries,
  TradingSession,
} from "../api";
import { dailyCalendar, decimalString, quantity } from "../test/support";
import { OPTION_STRIKE_DERIVED_NOTE, OPTION_STRIKE_UNCONFIRMED_NOTE } from "./notes";
import { proposeSettlement } from "./propose-settlement";

const calendar = dailyCalendar(2, 20);
const expiry = "2024-01-21";
const expiryClose = "2024-01-21T21:00:00.000Z";
const provenanceBase = {
  engineVersion: "0.1.0",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

const underlyingCandle = (close: string): Candle => ({
  ticker: "PETR4",
  timeframe: "D1",
  session: expiry,
  asOf: expiryClose,
  open: decimalString(close),
  high: decimalString(close),
  low: decimalString(close),
  close: decimalString(close),
  tradedQuantity: 1000,
});

const baseView: MarketView = {
  calendar,
  candles: [underlyingCandle("30.00")],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

function optionSeries(ticker: string, right: "call" | "put", strike: string): OptionSeries {
  return {
    ticker,
    underlying: "PETR4",
    right,
    strike: decimalString(strike),
    expiry,
    style: "european",
    asOf: expiryClose,
  };
}

function operation(overrides: Partial<Operation> = {}): Operation {
  return {
    id: "op-1",
    underlying: "PETR4",
    legs: [],
    expiry,
    openedAt: "2024-01-01",
    strategyVersionId: null,
    rolledFrom: null,
    ...overrides,
  };
}

describe("proposeSettlement", () => {
  it("exercises a long call in the money and books a buy fill at the strike", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.underlyingClose).toBe(decimalString("30.00"));
    expect(result.value.legs[0]).toEqual({
      leg: op.legs[0],
      outcome: "exercised",
      intrinsicValue: decimalString("2.00"),
      fills: [
        {
          ticker: "PETR4",
          side: "buy",
          quantity: quantity(1),
          price: decimalString("28.00"),
          session: expiry,
          at: expiryClose,
          costs: 0,
        },
      ],
      residualValue: 0,
      cashSettlementValue: null,
    });
  });

  it("records a scale-8 strike's fill price at PRICE_SCALE, trailing zeros dropped (#72 review)", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C11", "call", "11.00000000")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C11",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]?.fills[0]?.price).toBe(decimalString("11.00"));
  });

  it("records a strike with 3 decimal places at its own exact value, not rounded to centavos (#72 review)", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C11", "call", "11.005")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C11",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]?.fills[0]?.price).toBe(decimalString("11.005"));
  });

  it("lets a long call expire worthless out of the money", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C40", "call", "40.00")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C40",
          quantity: quantity(1),
          entryPrice: decimalString("0.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]).toEqual({
      leg: op.legs[0],
      outcome: "expired_worthless",
      intrinsicValue: decimalString("0.00"),
      fills: [],
      residualValue: 0,
      cashSettlementValue: null,
    });
  });

  it("assigns a short call in the money and books a sell fill at the strike", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]).toEqual({
      leg: op.legs[0],
      outcome: "assigned",
      intrinsicValue: decimalString("2.00"),
      fills: [
        {
          ticker: "PETR4",
          side: "sell",
          quantity: quantity(1),
          price: decimalString("28.00"),
          session: expiry,
          at: expiryClose,
          costs: 0,
        },
      ],
      residualValue: 0,
      cashSettlementValue: null,
    });
  });

  it("lets a short call expire worthless out of the money", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C40", "call", "40.00")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C40",
          quantity: quantity(1),
          entryPrice: decimalString("0.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]?.outcome).toBe("expired_worthless");
    expect(result.value.legs[0]?.fills).toEqual([]);
  });

  it("exercises a long put in the money and books a sell fill at the strike", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4P32", "put", "32.00")],
    };
    const op = operation({
      legs: [
        {
          role: "put",
          side: "buy",
          ticker: "PETR4P32",
          quantity: quantity(2),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]).toEqual({
      leg: op.legs[0],
      outcome: "exercised",
      intrinsicValue: decimalString("2.00"),
      fills: [
        {
          ticker: "PETR4",
          side: "sell",
          quantity: quantity(2),
          price: decimalString("32.00"),
          session: expiry,
          at: expiryClose,
          costs: 0,
        },
      ],
      residualValue: 0,
      cashSettlementValue: null,
    });
  });

  it("assigns a short put in the money and books a buy fill at the strike", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4P32", "put", "32.00")],
    };
    const op = operation({
      legs: [
        {
          role: "put",
          side: "sell",
          ticker: "PETR4P32",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]).toEqual({
      leg: op.legs[0],
      outcome: "assigned",
      intrinsicValue: decimalString("2.00"),
      fills: [
        {
          ticker: "PETR4",
          side: "buy",
          quantity: quantity(1),
          price: decimalString("32.00"),
          session: expiry,
          at: expiryClose,
          costs: 0,
        },
      ],
      residualValue: 0,
      cashSettlementValue: null,
    });
  });

  it("lets a long put expire worthless out of the money", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4P20", "put", "20.00")],
    };
    const op = operation({
      legs: [
        {
          role: "put",
          side: "buy",
          ticker: "PETR4P20",
          quantity: quantity(1),
          entryPrice: decimalString("0.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]?.outcome).toBe("expired_worthless");
  });

  it("keeps a stock leg with a null intrinsicValue and no fills", () => {
    const op = operation({
      expiry: null,
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
    });
    // A stock-only operation has no expiry to settle: exercised through the invalid_input
    // path below. Kept-stock coverage for a mixed structure lives in the covered-call test.
    const result = proposeSettlement({ view: baseView, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
  });

  it("keeps a covered call's stock leg while exercising its short call", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
    };
    const op = operation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("25.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]).toEqual({
      leg: op.legs[0],
      outcome: "kept",
      intrinsicValue: null,
      fills: [],
      residualValue: 0,
      cashSettlementValue: null,
    });
    expect(result.value.legs[1]?.outcome).toBe("assigned");
  });

  it("returns invalid_input for an operation with no expiry", () => {
    const op = operation({
      expiry: null,
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(1),
          entryPrice: decimalString("10.00"),
        },
      ],
    });
    const result = proposeSettlement({ view: baseView, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operation.expiry",
      message: "an operation with no expiry has nothing to settle",
    });
  });

  it("returns insufficient_data when the calendar does not cover the expiry session", () => {
    const op = operation({
      expiry: "2099-01-01",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view: baseView, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("insufficient_data");
  });

  it("returns insufficient_data when the underlying has no candle for the expiry session", () => {
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement(
      { view: { ...baseView, candles: [] }, operation: op },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "insufficient_data",
      needed: {
        from: expiry + "T13:00:00.000Z",
        to: expiryClose,
        instruments: ["PETR4"],
        timeframes: ["D1"],
        collections: ["candles"],
      },
    });
  });

  it("returns a midnight-UTC insufficient_data window when the calendar does not cover the expiry session at all", () => {
    const op = operation({
      expiry: "2099-01-01",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view: baseView, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "insufficient_data",
      needed: {
        from: "2099-01-01T00:00:00.000Z",
        to: "2099-01-01T00:00:00.000Z",
        instruments: ["PETR4"],
        timeframes: ["D1"],
        collections: ["candles"],
      },
    });
  });

  it("notes that a settlement proposal's fills carry no costs", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notes).toContainEqual({
      code: "settlement_costs_not_modeled",
      message: "the proposed fill(s) carry no B3 fee or brokerage; costs apply once recorded",
    });
  });

  it("does not note settlement_costs_not_modeled when every leg expires worthless", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C40", "call", "40.00")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C40",
          quantity: quantity(1),
          entryPrice: decimalString("0.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notes).toEqual([]);
  });

  it("prefers the latest visible underlying candle when a session has more than one row, regardless of array order", () => {
    const staleCandle: Candle = { ...underlyingCandle("30.00"), asOf: expiry + "T13:30:00.000Z" };
    const revisedCandle: Candle = { ...underlyingCandle("31.00"), asOf: expiryClose };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const viewWith = (candles: Candle[]): MarketView => ({
      ...baseView,
      candles,
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
    });
    // MarketView.candles order is not meaningful (I3): a same-session candle revision must
    // resolve the same way whether the revision or the stale row comes first in the array.
    const forward = proposeSettlement(
      { view: viewWith([revisedCandle, staleCandle]), operation: op },
      provenanceBase,
    );
    const reversed = proposeSettlement(
      { view: viewWith([staleCandle, revisedCandle]), operation: op },
      provenanceBase,
    );
    expect(forward.ok).toBe(true);
    if (!forward.ok) return;
    expect(forward.value.underlyingClose).toBe(decimalString("31.00"));
    expect(reversed).toEqual(forward);
  });

  it("returns missing_instrument when an option leg's series is not visible in the view", () => {
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view: baseView, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({ code: "missing_instrument", ticker: "PETR4C28" });
  });

  it("returns invalid_input when a listed strike is not positive", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [
        { ...optionSeries("PETR4C28", "call", "28.00"), strike: decimalString("0.00") },
      ],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "legs[0].strike",
      message: "a listed strike must be positive (PETR4C28)",
    });
  });

  it("indexes a non-positive strike error by the leg's own position, not its ticker", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [
        optionSeries("PETR4C28", "call", "28.00"),
        { ...optionSeries("PETR4C30", "call", "30.00"), strike: decimalString("0.00") },
      ],
    };
    const op = operation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("25.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C30",
          quantity: quantity(1),
          entryPrice: decimalString("1.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "legs[2].strike",
      message: "a listed strike must be positive (PETR4C30)",
    });
  });

  it("returns invalid_input when a stock leg's ticker does not match the operation's underlying", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
    };
    const op = operation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "VALE3",
          quantity: quantity(100),
          entryPrice: decimalString("25.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operation.legs[0].ticker",
      message: "a stock leg's ticker must match the operation's underlying",
    });
  });

  it("returns invalid_input when an option leg's listed expiry does not match the operation's expiry", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [{ ...optionSeries("PETR4C28", "call", "28.00"), expiry: "2024-02-01" }],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operation.legs[0]",
      message: "an option leg's listed expiry does not match the operation's expiry",
    });
  });

  it("returns invalid_input for a duplicate calendar date", () => {
    const view: MarketView = {
      ...baseView,
      calendar: [...calendar, calendar[0] as TradingSession],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error.code === "invalid_input" && result.error.path).toBe("view.calendar");
  });

  it("returns invalid_input for two corporate-action rows sharing a (ticker, exDate)", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
      corporateActions: [
        { ticker: "PETR4", exDate: "2024-01-05", asOf: expiryClose, factor: decimalString("0.5") },
        { ticker: "PETR4", exDate: "2024-01-05", asOf: expiryClose, factor: decimalString("0.5") },
      ],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "view.corporateActions",
      message: "duplicate corporate action for PETR4|2024-01-05",
    });
  });

  it("returns invalid_input for a duplicate (ticker, timeframe, asOf) candle", () => {
    const dupCandle = { ...underlyingCandle("30.00") };
    const view: MarketView = {
      ...baseView,
      candles: [dupCandle, { ...dupCandle, close: decimalString("31.00") }],
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error.code === "invalid_input" && result.error.path).toBe("view.candles");
  });

  it("derives a strike with confidence when a factor is ex-dated exactly on the settlement session itself", () => {
    const settlementExpiry = "2024-01-08";
    const settlementClose = "2024-01-08T21:00:00.000Z";
    const view: MarketView = {
      ...baseView,
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: settlementExpiry,
          asOf: settlementClose,
          open: decimalString("20.00"),
          high: decimalString("20.00"),
          low: decimalString("20.00"),
          close: decimalString("20.00"),
          tradedQuantity: 1000,
        },
      ],
      optionSeries: [
        {
          ticker: "PETR4C14",
          underlying: "PETR4",
          right: "call",
          strike: decimalString("28.00"),
          expiry: settlementExpiry,
          style: "european",
          asOf: "2024-01-02T21:00:00.000Z",
        },
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: settlementExpiry,
          asOf: "2024-01-08T13:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
    };
    const op = operation({
      expiry: settlementExpiry,
      openedAt: "2024-01-03",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C14",
          quantity: quantity(1),
          entryPrice: decimalString("1.00"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]).toMatchObject({
      outcome: "exercised",
      intrinsicValue: decimalString("6.00"),
    });
    expect(result.value.notes).toContainEqual(OPTION_STRIKE_DERIVED_NOTE);
  });

  it("keeps a strike unadjusted and flags it unconfirmed when a factor is ex-dated before the settlement session with no epoch reflecting it yet", () => {
    const openedAt = "2024-01-03";
    const view: MarketView = {
      ...baseView,
      candles: [underlyingCandle("14.50")],
      optionSeries: [
        { ...optionSeries("BBASD350", "call", "27.19"), asOf: "2024-01-02T21:00:00.000Z" },
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-08",
          asOf: "2024-01-08T13:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
    };
    const op = operation({
      openedAt,
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "BBASD350",
          quantity: quantity(1),
          entryPrice: decimalString("1.00"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]).toMatchObject({
      outcome: "expired_worthless",
      intrinsicValue: decimalString("0.00"),
    });
    expect(result.value.notes).toContainEqual(OPTION_STRIKE_UNCONFIRMED_NOTE);
  });

  describe("#271: the exercise/assignment fill follows a split, not the nominal leg quantity", () => {
    const splitFactor = (): CorporateActionFactor => ({
      ticker: "PETR4",
      exDate: "2024-01-08",
      asOf: "2024-01-08T13:00:00.000Z",
      factor: decimalString("0.5"),
    });

    it("doubles the exercise fill's quantity across a 2:1 split and leaves no residue", () => {
      const view: MarketView = {
        ...baseView,
        optionSeries: [optionSeries("PETR4C28", "call", "14.00")],
        corporateActions: [splitFactor()],
      };
      const op = operation({
        openedAt: "2024-01-01",
        legs: [
          {
            role: "call",
            side: "buy",
            ticker: "PETR4C28",
            quantity: quantity(1),
            entryPrice: decimalString("2.50"),
          },
        ],
      });
      const result = proposeSettlement({ view, operation: op }, provenanceBase);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.legs[0]?.fills[0]).toMatchObject({
        quantity: quantity(2),
        price: decimalString("14.00"),
      });
      expect(result.value.legs[0]?.residualValue).toBe(0);
    });

    it("delivers 110 units on 100 calls across a 10% bonus stored at 8 decimals (#505)", () => {
      const view: MarketView = {
        ...baseView,
        optionSeries: [optionSeries("PETR4C28", "call", "14.00")],
        corporateActions: [{ ...splitFactor(), factor: decimalString("0.90909091") }],
      };
      const op = operation({
        openedAt: "2024-01-01",
        legs: [
          {
            role: "call",
            side: "buy",
            ticker: "PETR4C28",
            quantity: quantity(100),
            entryPrice: decimalString("2.50"),
          },
        ],
      });
      const result = proposeSettlement({ view, operation: op }, provenanceBase);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.legs[0]?.fills[0]).toMatchObject({ quantity: quantity(110) });
      expect(result.value.legs[0]?.residualValue).toBe(0);
    });

    it("floors a factor that leaves a fractional unit and cash-settles the residue", () => {
      const view: MarketView = {
        ...baseView,
        optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
        corporateActions: [
          {
            ticker: "PETR4",
            exDate: "2024-01-08",
            asOf: "2024-01-08T13:00:00.000Z",
            factor: decimalString("1.5"),
          },
        ],
      };
      const op = operation({
        openedAt: "2024-01-01",
        legs: [
          {
            role: "call",
            side: "sell",
            ticker: "PETR4C28",
            quantity: quantity(5),
            entryPrice: decimalString("2.50"),
          },
        ],
      });
      const result = proposeSettlement({ view, operation: op }, provenanceBase);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // 5 / 1.5 = 3.333...; floors to 3 whole shares, 0.333... left over at R$28.00.
      expect(result.value.legs[0]?.fills[0]).toMatchObject({ quantity: quantity(3) });
      expect(result.value.legs[0]?.residualValue).toBe(933);
      expect(result.value.notes).not.toContainEqual(
        expect.objectContaining({ code: "less_than_one_effective_unit" }),
      );
    });

    it("drops the fill entirely when the factor leaves less than one effective unit", () => {
      const view: MarketView = {
        ...baseView,
        optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
        corporateActions: [
          {
            ticker: "PETR4",
            exDate: "2024-01-08",
            asOf: "2024-01-08T13:00:00.000Z",
            factor: decimalString("5"),
          },
        ],
      };
      const op = operation({
        openedAt: "2024-01-01",
        legs: [
          {
            role: "call",
            side: "buy",
            ticker: "PETR4C28",
            quantity: quantity(1),
            entryPrice: decimalString("2.50"),
          },
        ],
      });
      const result = proposeSettlement({ view, operation: op }, provenanceBase);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.legs[0]?.fills).toEqual([]);
      expect(result.value.legs[0]?.outcome).toBe("exercised");
      expect(result.value.legs[0]?.residualValue).toBe(-560);
      expect(result.value.notes).toContainEqual({
        code: "less_than_one_effective_unit",
        message:
          "a corporate-action factor leaves at least one leg with less than one effective unit to settle; its residual value is folded into residualValue instead of a fill",
      });
    });

    it("returns invalid_input when a split factor produces a non-integer-safe effective quantity", () => {
      const view: MarketView = {
        ...baseView,
        optionSeries: [optionSeries("PETR4C28", "call", "14.00")],
        corporateActions: [
          {
            ticker: "PETR4",
            exDate: "2024-01-08",
            asOf: "2024-01-08T13:00:00.000Z",
            factor: decimalString("0.00000000000000000001"),
          },
        ],
      };
      const op = operation({
        openedAt: "2024-01-01",
        legs: [
          {
            role: "call",
            side: "buy",
            ticker: "PETR4C28",
            quantity: quantity(1),
            entryPrice: decimalString("2.50"),
          },
        ],
      });
      const result = proposeSettlement({ view, operation: op }, provenanceBase);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("invalid_input");
    });
  });
});

// ADR-0063 / #307: the real IBOVA183 row — settlement at a 185 000 index close against a
// 183 000 strike pays 2 000 points x R$ 0,01/point = R$ 20,00 per contract.
describe("proposeSettlement with an index option's priceFactor (#307)", () => {
  const ibovCandle: Candle = {
    ticker: "IBOV",
    timeframe: "D1",
    session: expiry,
    asOf: expiryClose,
    open: decimalString("185000"),
    high: decimalString("185000"),
    low: decimalString("185000"),
    close: decimalString("185000"),
    tradedQuantity: 1,
  };
  // Real B3 index options are always cash-settled (ADR-0063, #307 review round 2): a series
  // whose priceFactor is not 1 and whose settlementStyle is not "cash" is a half-populated
  // registry row settleLeg now rejects, so this fixture's default already carries both.
  const ibovaSeries: OptionSeries = {
    ticker: "IBOVA183",
    underlying: "IBOV",
    right: "call",
    strike: decimalString("183000"),
    expiry,
    style: "european",
    asOf: expiryClose,
    priceFactor: decimalString("100"),
    settlementStyle: "cash",
  };

  it("settles a long call's intrinsic at R$ 20,00 per contract, not 2 000 points", () => {
    const view: MarketView = {
      ...baseView,
      candles: [ibovCandle],
      optionSeries: [ibovaSeries],
    };
    const op = operation({
      underlying: "IBOV",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(1),
          entryPrice: decimalString("193.05"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]?.intrinsicValue).toBe(decimalString("20.00"));
  });

  it("rejects a non-positive series priceFactor as invalid_input", () => {
    const view: MarketView = {
      ...baseView,
      candles: [ibovCandle],
      optionSeries: [{ ...ibovaSeries, priceFactor: decimalString("-1") }],
    };
    const op = operation({
      underlying: "IBOV",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(1),
          entryPrice: decimalString("193.05"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error).toMatchObject({ message: "a series price factor must be positive" });
  });

  // Review round 2 (advisory): a priceFactor other than 1 on a physically-settled series is a
  // half-populated registry row, not a real B3 instrument — B3 never lists one — so it must be
  // a named error, never a phantom fill on the underlying at the factor's own scale.
  it("rejects a priceFactor other than 1 on a physically-settled series as invalid_input", () => {
    const view: MarketView = {
      ...baseView,
      candles: [ibovCandle],
      optionSeries: [{ ...ibovaSeries, settlementStyle: undefined }],
    };
    const op = operation({
      underlying: "IBOV",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(1),
          entryPrice: decimalString("193.05"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error).toMatchObject({
      message: "a series with a price factor other than 1 must be cash-settled (IBOVA183)",
    });
  });

  // Review round 1, item 2: B3 cash-settles every index option (there is no IBOV to deliver),
  // so a cash-settled leg must never carry a stock fill, in or out of the money.
  it("cash-settles a long call's intrinsic value instead of filling the underlying, when the series is cash-settled", () => {
    const view: MarketView = {
      ...baseView,
      candles: [ibovCandle],
      optionSeries: [{ ...ibovaSeries, settlementStyle: "cash" }],
    };
    const op = operation({
      underlying: "IBOV",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(1),
          entryPrice: decimalString("193.05"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const settled = result.value.legs[0];
    expect(settled?.outcome).toBe("exercised");
    expect(settled?.intrinsicValue).toBe(decimalString("20.00"));
    expect(settled?.fills).toEqual([]);
    expect(settled?.cashSettlementValue).toBe(2000);
  });

  // Review round 2 (advisory): settleLeg reports cashSettlementValue at the leg's nominal
  // quantity, the same as its own exercise/assignment fill does (#271) — proposeSettlement
  // must rebase it by the same corporate-action window, or a split moving between entry and
  // expiry leaves the reported cash flow on the wrong scale, consistent with how score.ts
  // independently rebases the same leg's pnl by its own effectiveQuantity.
  it("rebases a cash-settled leg's cash flow by a 2:1 grouping on the underlying, the same way the exercise fill is", () => {
    const grouping: CorporateActionFactor = {
      ticker: "IBOV",
      exDate: "2024-01-03",
      asOf: "2024-01-03T13:00:00.000Z",
      factor: decimalString("2"),
    };
    const view: MarketView = {
      ...baseView,
      candles: [ibovCandle],
      optionSeries: [{ ...ibovaSeries, settlementStyle: "cash" }],
      corporateActions: [grouping],
    };
    const op = operation({
      underlying: "IBOV",
      openedAt: "2024-01-01",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(2),
          entryPrice: decimalString("193.05"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const settled = result.value.legs[0];
    // Nominal: intrinsic 20.00 x 2 contracts x 100 centavos = 4 000. Effective quantity
    // 2 / 2 (the grouping) = 1: rebased cash = 4 000 / 2 = 2 000, the same single-contract
    // figure the earlier (ungrouped) test above asserts.
    expect(settled?.cashSettlementValue).toBe(2000);
  });

  it("pays a cash-settled leg on the whole units a 10% bonus stored at 8 decimals gives (#505)", () => {
    const bonus: CorporateActionFactor = {
      ticker: "IBOV",
      exDate: "2024-01-03",
      asOf: "2024-01-03T13:00:00.000Z",
      factor: decimalString("0.90909091"),
    };
    const view: MarketView = {
      ...baseView,
      candles: [ibovCandle],
      optionSeries: [{ ...ibovaSeries, settlementStyle: "cash" }],
      corporateActions: [bonus],
    };
    const op = operation({
      underlying: "IBOV",
      openedAt: "2024-01-01",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(100),
          entryPrice: decimalString("193.05"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const settled = result.value.legs[0];
    expect(settled?.cashSettlementValue).toBe(220_000);
  });

  it("returns invalid_input, never throwing, when a factor leaves a cash-settled leg's rebased cash flow past a safe integer of centavos", () => {
    const corruptSplit: CorporateActionFactor = {
      ticker: "IBOV",
      exDate: "2024-01-03",
      asOf: "2024-01-03T13:00:00.000Z",
      factor: decimalString("0.00000000001"),
    };
    const view: MarketView = {
      ...baseView,
      candles: [ibovCandle],
      optionSeries: [{ ...ibovaSeries, settlementStyle: "cash" }],
      corporateActions: [corruptSplit],
    };
    const op = operation({
      underlying: "IBOV",
      openedAt: "2024-01-01",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error).toMatchObject({ path: "operation.legs[0]" });
  });

  it("cash-settles a short call's loss as a negative cash flow, with no stock fill", () => {
    const view: MarketView = {
      ...baseView,
      candles: [ibovCandle],
      optionSeries: [{ ...ibovaSeries, settlementStyle: "cash" }],
    };
    const op = operation({
      underlying: "IBOV",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "IBOVA183",
          quantity: quantity(1),
          entryPrice: decimalString("193.05"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const settled = result.value.legs[0];
    expect(settled?.outcome).toBe("assigned");
    expect(settled?.fills).toEqual([]);
    expect(settled?.cashSettlementValue).toBe(-2000);
  });

  it("leaves a physically-settled (default), ordinary equity-option leg's cashSettlementValue null", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [optionSeries("PETR4C28", "call", "28.00")],
    };
    const op = operation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
    });
    const result = proposeSettlement({ view, operation: op }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.legs[0]?.cashSettlementValue).toBeNull();
    expect(result.value.legs[0]?.fills).not.toEqual([]);
  });
});
