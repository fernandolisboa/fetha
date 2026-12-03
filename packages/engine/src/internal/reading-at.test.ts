import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import type { Candle, TradingSession } from "../api";
import { decimalString } from "../test/support";
import { tradingCalendar } from "./data-window";
import { lastRecursiveValue } from "./indicators-computation";
import { readingAt } from "./reading-at";

const sessions: TradingSession[] = Array.from({ length: 40 }, (_, i) => {
  const date = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
  return { date, open: `${date}T13:00:00.000Z`, close: `${date}T20:00:00.000Z` };
});
const calendar = tradingCalendar(sessions);

const candles: Candle[] = sessions.map((session, i) => {
  const close = String(10 + i + ((i * 5) % 3));
  return {
    ticker: "PETR4",
    timeframe: "D1",
    session: session.date,
    asOf: session.close,
    open: decimalString(close),
    high: decimalString(String(11 + i + ((i * 7) % 5))),
    low: decimalString(String(9 + i - ((i * 3) % 4))),
    close: decimalString(close),
    tradedQuantity: 1000,
  };
});

function read(indicator: Parameters<typeof readingAt>[0], evaluated: number, firstLoaded: number) {
  const loaded = candles.slice(firstLoaded);
  const at = (sessions[evaluated] as TradingSession).close;
  return readingAt(
    indicator,
    loaded.map((c) => c.close),
    loaded,
    evaluated - firstLoaded,
    calendar,
    "D1",
    at,
    () => [],
  );
}

const deviations = decimalString("2");

describe("readingAt on the windowed channels (ADR-0050)", () => {
  it("reads a Donchian channel only when the view holds the N sessions before the evaluated one and the evaluated one", () => {
    const indicator = { kind: "donchian_high", length: 3 } as const;
    expect(read(indicator, 8, 5)).not.toBeNull();
    expect(read(indicator, 8, 6)).toBeNull();
    expect(read({ kind: "donchian_low", length: 3 }, 8, 6)).toBeNull();
  });

  it("reads a Bollinger band only when the view holds its N closes", () => {
    const upper = { kind: "bollinger_upper", length: 4, deviations } as const;
    expect(read(upper, 8, 5)).not.toBeNull();
    expect(read(upper, 8, 6)).toBeNull();
    expect(read({ kind: "bollinger_lower", length: 4, deviations }, 8, 6)).toBeNull();
  });

  it("needs one candle more for a Donchian channel than for a Bollinger band of the same length", () => {
    expect(read({ kind: "bollinger_upper", length: 4, deviations }, 8, 5)).not.toBeNull();
    expect(read({ kind: "donchian_high", length: 4 }, 8, 5)).toBeNull();
    expect(read({ kind: "donchian_high", length: 4 }, 8, 4)).not.toBeNull();
  });
});

describe("readingAt on adx (ADR-0048)", () => {
  const indicator = { kind: "adx", length: 2 } as const;

  it("reads over the fixed 12N-candle trailing window, whatever history the view holds before it", () => {
    const full = read(indicator, 39, 0);
    expect(full).toMatch(/^\d+\.\d{6}$/);
    expect(read(indicator, 39, 10)).toBe(full);
    const wholeView = lastRecursiveValue(
      "adx",
      2,
      candles.map((c) => ({
        high: new Decimal(c.high),
        low: new Decimal(c.low),
        close: new Decimal(c.close),
      })),
    );
    expect(full).not.toBe(wholeView);
  });

  it("reads the same over a view holding exactly 12N candles as over a longer history", () => {
    const longer = read(indicator, 39, 0);
    expect(read(indicator, 39, 16)).toBe(longer);
    expect(longer).toBe(
      lastRecursiveValue(
        "adx",
        2,
        candles.slice(16).map((c) => ({
          high: new Decimal(c.high),
          low: new Decimal(c.low),
          close: new Decimal(c.close),
        })),
      ),
    );
  });

  it("is null while the window is too short to seed it", () => {
    expect(read({ kind: "adx", length: 3 }, 4, 0)).toBeNull();
  });
});
