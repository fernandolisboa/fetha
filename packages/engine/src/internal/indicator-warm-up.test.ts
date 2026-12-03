import { describe, expect, it } from "vitest";
import { decimalString } from "../test/support";
import { warmUpCandleCount } from "./indicator-warm-up";

describe("warmUpCandleCount", () => {
  it("keeps the existing kinds", () => {
    expect(warmUpCandleCount({ kind: "sma", length: 20 })).toBe(20);
    expect(warmUpCandleCount({ kind: "ema", length: 20 })).toBe(60);
    expect(warmUpCandleCount({ kind: "rsi", length: 14 })).toBe(84);
    expect(warmUpCandleCount({ kind: "atr", length: 14 })).toBe(84);
    expect(warmUpCandleCount({ kind: "iv_rank", lookbackSessions: 252 })).toBe(1);
  });

  it("needs N + 1 candles for a Donchian channel, which excludes the evaluated one", () => {
    expect(warmUpCandleCount({ kind: "donchian_high", length: 20 })).toBe(21);
    expect(warmUpCandleCount({ kind: "donchian_low", length: 20 })).toBe(21);
  });

  it("needs N candles for a Bollinger band", () => {
    const deviations = decimalString("2");
    expect(warmUpCandleCount({ kind: "bollinger_upper", length: 20, deviations })).toBe(20);
    expect(warmUpCandleCount({ kind: "bollinger_lower", length: 20, deviations })).toBe(20);
  });

  it("needs 12N candles for adx, which is smoothed twice", () => {
    expect(warmUpCandleCount({ kind: "adx", length: 14 })).toBe(168);
  });
});
