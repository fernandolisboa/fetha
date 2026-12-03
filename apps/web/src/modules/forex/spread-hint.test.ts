import { afterEach, describe, expect, it, vi } from "vitest";
import { engine } from "@fetha/engine";
import type { DecimalString } from "@fetha/contracts";

import type { ForexHourlyBar, ForexOhlc } from "./forex-types";
import { oandaSpreadHint } from "./spread-hint";

const ohlc = (close: string): ForexOhlc =>
  ({ open: close, high: close, low: close, close }) as ForexOhlc;

function bar(time: string, bid: string, ask: string): ForexHourlyBar {
  return { time, mid: ohlc(bid), bid: ohlc(bid), ask: ohlc(ask), volume: 10 };
}

const bars = [
  bar("2026-12-02T12:00:00.000Z", "1.08490", "1.08520"),
  bar("2026-12-02T13:00:00.000Z", "1.08500", "1.08514"),
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("oandaSpreadHint", () => {
  it("is the engine's quote spread on the newest bar's bid and ask close", async () => {
    const hint = await oandaSpreadHint("EURUSD", bars, { pair: "EURUSD" });
    expect(hint).toEqual({ pips: "1.4", asOf: "2026-12-02T14:00:00.000Z" });
  });

  it("reports whatever the engine prices, never a subtraction of its own", async () => {
    const real = engine.priceForexOperation.bind(engine);
    const spy = vi.spyOn(engine, "priceForexOperation").mockImplementation(async (input) => {
      const priced = await real(input);
      if (!priced.ok || priced.value.spread === null) return priced;
      return {
        ok: true,
        value: {
          ...priced.value,
          spread: { ...priced.value.spread, pips: "9.9" as DecimalString },
        },
      };
    });
    const hint = await oandaSpreadHint("EURUSD", bars, { pair: "EURUSD" });
    expect(spy).toHaveBeenCalledOnce();
    const input = spy.mock.calls[0]?.[0];
    expect(input?.view.quotes).toEqual([
      {
        ticker: "EURUSD",
        asOf: "2026-12-02T14:00:00.000Z",
        last: null,
        bid: "1.08500",
        ask: "1.08514",
      },
    ]);
    expect(hint?.pips).toBe("9.9");
  });

  it("has no hint for bars without both sides (Twelve Data)", async () => {
    const midOnly = bars.map((row) => ({ ...row, bid: null, ask: null }));
    expect(await oandaSpreadHint("EURUSD", midOnly, { pair: "EURUSD" })).toBeNull();
    expect(await oandaSpreadHint("EURUSD", [], { pair: "EURUSD" })).toBeNull();
  });

  it("has no hint when the engine reads no spread (bid equal to ask)", async () => {
    const flat = [bar("2026-12-02T13:00:00.000Z", "1.08500", "1.08500")];
    expect(await oandaSpreadHint("EURUSD", flat, { pair: "EURUSD" })).toBeNull();
  });
});
