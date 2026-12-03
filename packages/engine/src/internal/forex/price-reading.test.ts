import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { forexCandle, forexQuote, forexView } from "../../test/forex-support";
import { forexPriceString, readForexPrice, staleAt } from "./price-reading";

const AT = "2024-07-02T12:00:00.000Z";

describe("readForexPrice (ADR-0083 section 5)", () => {
  it("reads a two-sided quote at its mid, unrounded, with the spread beside it", () => {
    const view = forexView({
      quotes: [
        forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { bid: "1.08501", ask: "1.08512" }),
      ],
    });
    expect(readForexPrice(view, "EURUSD", AT)).toEqual({
      price: new Decimal("1.085065"),
      source: "mid",
      session: "2024-07-02",
      spread: new Decimal("0.00011"),
    });
  });

  it("reads a quote whose bid equals its ask as a mid with no spread", () => {
    const view = forexView({
      quotes: [forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { bid: "1.1", ask: "1.1" })],
    });
    expect(readForexPrice(view, "EURUSD", AT)).toMatchObject({
      price: new Decimal("1.1"),
      source: "mid",
      spread: null,
    });
  });

  it("reads a quote with only a last price as last, with no spread", () => {
    const view = forexView({
      quotes: [forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { last: "1.0850", bid: "1.0849" })],
    });
    expect(readForexPrice(view, "EURUSD", AT)).toMatchObject({
      price: new Decimal("1.085"),
      source: "last",
      spread: null,
    });
  });

  it("never consults an older quote when the latest has no price, and falls back to the candle", () => {
    const view = forexView({
      candles: [forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.0840")],
      quotes: [
        forexQuote("EURUSD", "2024-07-02T09:00:00.000Z", { bid: "1.0850", ask: "1.0852" }),
        forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", {}),
      ],
    });
    expect(readForexPrice(view, "EURUSD", AT)).toEqual({
      price: new Decimal("1.084"),
      source: "close",
      session: "2024-07-01",
      spread: null,
    });
  });

  it("is null when the only quote has no price and there is no candle", () => {
    const view = forexView({ quotes: [forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", {})] });
    expect(readForexPrice(view, "EURUSD", AT)).toBeNull();
  });

  it("takes the fresher of the latest quote and the latest candle", () => {
    const quote = forexQuote("EURUSD", "2024-07-02T03:00:00.000Z", { last: "1.0850" });
    const candle = forexCandle("EURUSD", "2024-07-02", "2024-07-02T05:00:00.000Z", "1.0860", "60m");
    expect(
      readForexPrice(forexView({ quotes: [quote], candles: [candle] }), "EURUSD", AT),
    ).toMatchObject({
      price: new Decimal("1.086"),
      source: "close",
    });
  });

  it("lets the quote win a tie with a candle", () => {
    const asOf = "2024-07-02T05:00:00.000Z";
    const view = forexView({
      quotes: [forexQuote("EURUSD", asOf, { last: "1.0850" })],
      candles: [forexCandle("EURUSD", "2024-07-02", asOf, "1.0860", "60m")],
    });
    expect(readForexPrice(view, "EURUSD", AT)).toMatchObject({ source: "last" });
  });

  it("breaks a candle tie on asOf by D1 first, then by the timeframe's code-unit order", () => {
    const asOf = "2024-07-01T21:00:00.000Z";
    const d1 = forexCandle("EURUSD", "2024-07-01", asOf, "1.0801", "D1");
    const h1 = forexCandle("EURUSD", "2024-07-01", asOf, "1.0802", "60m");
    const m15 = forexCandle("EURUSD", "2024-07-01", asOf, "1.0803", "15m");
    expect(readForexPrice(forexView({ candles: [h1, m15, d1] }), "EURUSD", AT)?.price).toEqual(
      new Decimal("1.0801"),
    );
    expect(readForexPrice(forexView({ candles: [h1, m15] }), "EURUSD", AT)?.price).toEqual(
      new Decimal("1.0803"),
    );
  });

  it("reads the latest candle of any timeframe and ignores rows after the instant", () => {
    const view = forexView({
      candles: [
        forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.0801", "D1"),
        forexCandle("EURUSD", "2024-07-02", "2024-07-02T05:00:00.000Z", "1.0805", "60m"),
        forexCandle("EURUSD", "2024-07-02", "2024-07-02T21:00:00.000Z", "1.0899", "D1"),
        forexCandle("GBPUSD", "2024-07-02", "2024-07-02T11:00:00.000Z", "1.2700", "60m"),
      ],
      quotes: [forexQuote("EURUSD", "2024-07-02T12:00:00.001Z", { last: "1.0999" })],
    });
    expect(readForexPrice(view, "EURUSD", AT)).toMatchObject({
      price: new Decimal("1.0805"),
      session: "2024-07-02",
    });
    expect(readForexPrice(view, "USDJPY", AT)).toBeNull();
  });

  it("dates a quote by the forex session of its asOf, so 17:00 New York opens the next one", () => {
    const view = forexView({
      quotes: [forexQuote("EURUSD", "2024-07-02T21:00:00.000Z", { last: "1.0850" })],
    });
    expect(readForexPrice(view, "EURUSD", "2024-07-02T22:00:00.000Z")?.session).toBe("2024-07-03");
  });
});

describe("staleAt (ADR-0083 section 5)", () => {
  it("keeps Friday's close fresh through the weekend and until Monday's session closes", () => {
    expect(staleAt("2024-07-05", "2024-07-07T12:00:00.000Z")).toBeNull();
    expect(staleAt("2024-07-05", "2024-07-08T20:59:59.999Z")).toBeNull();
    expect(staleAt("2024-07-05", "2024-07-08T21:00:00.000Z")).toEqual({ session: "2024-07-05" });
  });

  it("stays fresh across Christmas, which has no session to close", () => {
    expect(staleAt("2024-12-24", "2024-12-25T23:00:00.000Z")).toBeNull();
    expect(staleAt("2024-12-24", "2024-12-26T22:00:00.000Z")).toEqual({ session: "2024-12-24" });
  });
});

describe("forexPriceString (ADR-0083 section 3)", () => {
  it("reports a price at the pipette scale, or at its own scale when finer", () => {
    expect(forexPriceString(new Decimal("1.1"), new Decimal("0.0001"))).toBe("1.10000");
    expect(forexPriceString(new Decimal("1.085065"), new Decimal("0.0001"))).toBe("1.085065");
    expect(forexPriceString(new Decimal("154.01"), new Decimal("0.01"))).toBe("154.010");
  });
});
