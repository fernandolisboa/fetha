import { describe, expect, it } from "vitest";
import { forexCandle, forexQuote, forexView } from "../../test/forex-support";
import { forexViewError } from "./forex-view";

const AT = "2024-07-02T12:00:00.000Z";
const REFERENCED = new Set(["EURUSD"]);
const pathOf = (error: ReturnType<typeof forexViewError>): string | null =>
  error?.code === "invalid_input" ? error.path : null;

describe("forexViewError (ADR-0083 section 5 and whole-call errors)", () => {
  it("accepts a clean view, whatever its calendar holds", () => {
    const view = {
      ...forexView({
        candles: [forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.08")],
        quotes: [forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { bid: "1.08", ask: "1.08" })],
      }),
      calendar: [
        { date: "2024-07-01", open: "x", close: "x" },
        { date: "2024-07-01", open: "x", close: "x" },
      ],
    };
    expect(forexViewError(view, REFERENCED, AT)).toBeNull();
  });

  it("rejects a candle repeated on (ticker, timeframe, asOf)", () => {
    const candle = forexCandle("GBPUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.27");
    expect(pathOf(forexViewError(forexView({ candles: [candle, candle] }), REFERENCED, AT))).toBe(
      "view.candles",
    );
  });

  it("rejects a quote repeated on (ticker, asOf)", () => {
    const quote = forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { last: "1.08" });
    expect(
      pathOf(forexViewError(forexView({ quotes: [quote, { ...quote }] }), REFERENCED, AT)),
    ).toBe("view.quotes");
  });

  it("rejects a visible non-positive candle price of a referenced pair, naming the field", () => {
    const bad = {
      ...forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.08"),
      low: "0",
    };
    expect(pathOf(forexViewError(forexView({ candles: [bad as never] }), REFERENCED, AT))).toBe(
      "view.candles[0].low",
    );
  });

  it("rejects a visible non-positive quote price and an ask below the bid", () => {
    const zero = forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { last: "0" });
    expect(pathOf(forexViewError(forexView({ quotes: [zero] }), REFERENCED, AT))).toBe(
      "view.quotes[0].last",
    );
    const crossed = forexQuote("EURUSD", "2024-07-02T10:00:00.000Z", { bid: "1.09", ask: "1.08" });
    expect(pathOf(forexViewError(forexView({ quotes: [crossed] }), REFERENCED, AT))).toBe(
      "view.quotes[0].ask",
    );
  });

  it("ignores a bad price that is invisible at `at` or on an unreferenced pair", () => {
    const later = forexQuote("EURUSD", "2024-07-02T13:00:00.000Z", { last: "0" });
    const other = forexCandle("GBPUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "0");
    expect(
      forexViewError(forexView({ quotes: [later], candles: [other] }), REFERENCED, AT),
    ).toBeNull();
  });

  it("refuses a visible D1 candle stamped before its session closes", () => {
    const early = forexCandle("EURUSD", "2024-07-03", "2024-07-02T21:00:00.001Z", "1.08");
    const view = forexView({ candles: [early] });
    expect(pathOf(forexViewError(view, REFERENCED, "2024-07-03T12:00:00.000Z"))).toBe(
      "view.candles[0].asOf",
    );
    expect(forexViewError(view, REFERENCED, "2024-07-02T21:00:00.000Z")).toBeNull();
  });

  it("refuses a visible intraday candle stamped before its session's open plus its length", () => {
    const early = forexCandle("EURUSD", "2024-07-02", "2024-07-01T21:30:00.000Z", "1.08", "60m");
    expect(pathOf(forexViewError(forexView({ candles: [early] }), REFERENCED, AT))).toBe(
      "view.candles[0].asOf",
    );
  });

  it.each(["2024-07-06", "2024-12-25", "2024-02-30", "not a date"])(
    "refuses a visible candle whose session %s is not a session of the rule",
    (session) => {
      const candle = forexCandle("EURUSD", session, "2024-07-01T21:00:00.000Z", "1.08");
      expect(pathOf(forexViewError(forexView({ candles: [candle] }), REFERENCED, AT))).toBe(
        "view.candles[0].session",
      );
    },
  );

  it("accepts conformant candles of every timeframe, and a restated daily close", () => {
    const view = forexView({
      candles: [
        forexCandle("EURUSD", "2024-07-01", "2024-07-01T21:00:00.000Z", "1.08"),
        forexCandle("EURUSD", "2024-07-01", "2024-07-02T03:00:00.000Z", "1.081"),
        forexCandle("EURUSD", "2024-07-02", "2024-07-01T22:00:00.000Z", "1.08", "60m"),
        forexCandle("EURUSD", "2024-07-02", "2024-07-01T21:30:00.000Z", "1.08", "30m"),
        forexCandle("EURUSD", "2024-07-02", "2024-07-01T21:15:00.000Z", "1.08", "15m"),
      ],
    });
    expect(forexViewError(view, REFERENCED, AT)).toBeNull();
  });

  it("does not hold an invisible or unreferenced candle to the rule", () => {
    const view = forexView({
      candles: [
        forexCandle("EURUSD", "2024-07-03", "2024-07-02T12:00:00.001Z", "1.08"),
        forexCandle("GBPUSD", "2024-07-06", "2024-07-01T21:00:00.000Z", "1.27"),
      ],
    });
    expect(forexViewError(view, REFERENCED, AT)).toBeNull();
  });

  it("refuses a visible quote stamped before 1987 or at a non-canonical instant", () => {
    for (const asOf of ["1986-12-31T12:00:00.000Z", "2024-07-02T10:00:00Z"]) {
      const quote = forexQuote("EURUSD", asOf, { last: "1.08" });
      expect(pathOf(forexViewError(forexView({ quotes: [quote] }), REFERENCED, AT))).toBe(
        "view.quotes[0].asOf",
      );
    }
  });
});
