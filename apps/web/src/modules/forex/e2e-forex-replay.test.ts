import { describe, expect, it, vi } from "vitest";

import { Decimal } from "decimal.js";
import { engine } from "@fetha/engine";

import { forexCandleSlots, forexTradingHourSet } from "./forex-calendar";
import {
  createReplayForexProvider,
  REPLAY_FALL_HOURS,
  REPLAY_FALL_START,
  replayHourlyBar,
} from "./e2e-forex-replay";
import { buildForexView } from "./forex-view";
import type { ForexHourlyBar } from "./forex-types";
import { createForexProvider } from "./provider-factory";

const HOUR_MS = 3_600_000;
const clock = new Date("2026-12-02T22:47:00Z");
const TWELVE_DATA_KEY = "a".repeat(32);

describe("replayHourlyBar", () => {
  it("is deterministic: the same pair and hour give the same bar", () => {
    const at = new Date("2026-11-30T14:00:00Z");
    expect(replayHourlyBar("EURUSD", at, "twelve_data")).toEqual(
      replayHourlyBar("EURUSD", at, "twelve_data"),
    );
    expect(replayHourlyBar("EURUSD", at, "twelve_data").mid).toEqual({
      open: expect.stringMatching(/^\d\.\d{5}$/) as unknown,
      high: expect.stringMatching(/^\d\.\d{5}$/) as unknown,
      low: expect.stringMatching(/^\d\.\d{5}$/) as unknown,
      close: expect.stringMatching(/^\d\.\d{5}$/) as unknown,
    });
    expect(replayHourlyBar("USDJPY", at, "twelve_data").mid.close).toMatch(/^\d{3}\.\d{3}$/);
  });

  it("opens each hour at the previous close, its wicks holding both ends", () => {
    for (const time of ["2026-11-30T15:00:00Z", REPLAY_FALL_START.toISOString()]) {
      const at = new Date(time);
      const previous = replayHourlyBar("EURUSD", new Date(at.getTime() - HOUR_MS), "twelve_data");
      const next = replayHourlyBar("EURUSD", at, "twelve_data");
      expect(next.mid.open).toBe(previous.mid.close);
      const { open, high, low, close } = next.mid;
      expect(Number(high)).toBeGreaterThan(Math.max(Number(open), Number(close)));
      expect(Number(low)).toBeLessThan(Math.min(Number(open), Number(close)));
    }
  });

  it("quotes both sides only on the OANDA side", () => {
    const at = new Date("2026-11-30T14:00:00Z");
    expect(replayHourlyBar("EURUSD", at, "twelve_data")).toMatchObject({
      bid: null,
      ask: null,
      volume: null,
    });
    const oanda = replayHourlyBar("EURUSD", at, "oanda");
    expect(Number(oanda.ask?.close)).toBeGreaterThan(Number(oanda.bid?.close));
  });
});

describe("createReplayForexProvider", () => {
  it("serves closed hours only, none after the clock", async () => {
    const provider = createReplayForexProvider("twelve_data", TWELVE_DATA_KEY);
    const result = await provider.hourlyBars("EURUSD", { kind: "newest", count: 50 }, clock);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.value).toHaveLength(50);
    const times = result.value.map((bar) => Date.parse(bar.time));
    expect(Math.max(...times) + HOUR_MS).toBeLessThanOrEqual(clock.getTime());
    expect(result.value.at(-1)?.time).toBe("2026-12-02T21:00:00.000Z");
    const trading = forexTradingHourSet(times.map((time) => new Date(time)));
    expect(times.every((time) => trading.has(time))).toBe(true);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("serves a range, cut at the clock, and no bar before the series begins", async () => {
    const provider = createReplayForexProvider("twelve_data", TWELVE_DATA_KEY);
    const range = await provider.hourlyBars(
      "EURUSD",
      {
        kind: "range",
        from: new Date("2026-12-02T18:00:00Z"),
        to: new Date("2026-12-03T06:00:00Z"),
      },
      clock,
    );
    expect(range.kind === "ok" && range.value.map((bar) => bar.time)).toEqual([
      "2026-12-02T18:00:00.000Z",
      "2026-12-02T19:00:00.000Z",
      "2026-12-02T20:00:00.000Z",
      "2026-12-02T21:00:00.000Z",
    ]);
    expect(
      await provider.hourlyBars(
        "EURUSD",
        {
          kind: "range",
          from: new Date("2018-01-01T00:00:00Z"),
          to: new Date("2018-06-01T00:00:00Z"),
        },
        clock,
      ),
    ).toEqual({ kind: "ok", value: [] });
  });

  it("checks only the key's shape, under the provider's real limits", async () => {
    const twelve = createReplayForexProvider("twelve_data", TWELVE_DATA_KEY);
    expect(twelve.limits).toEqual({ perMinute: 8, perDay: 800 });
    expect(twelve.checkKeyCredits).toBe(1);
    expect(await twelve.checkKey()).toEqual({ ok: true });
    expect(await createReplayForexProvider("twelve_data", "short").checkKey()).toEqual({
      ok: false,
      error: "key_invalid",
    });
    expect(twelve.instrumentSpecs).toBeNull();
  });

  it("gives the OANDA side one synthetic spec for every pair asked", async () => {
    const oanda = createReplayForexProvider("oanda", "o".repeat(40));
    expect(oanda.limits).toBeNull();
    const specs = await oanda.instrumentSpecs?.(["EURUSD", "USDJPY"]);
    expect(specs).toEqual({
      kind: "ok",
      value: [
        expect.objectContaining({ pair: "EURUSD", pipSize: "0.0001", displayPrecision: 5 }),
        expect.objectContaining({ pair: "USDJPY", pipSize: "0.01", displayPrecision: 3 }),
      ],
    });
  });
});

describe("createForexProvider", () => {
  it("builds the replay provider only with the switch on, and never calls out then", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const replay = createForexProvider({
      source: "twelve_data",
      key: TWELVE_DATA_KEY,
      environment: "practice",
      fetchImpl,
      replay: true,
    });
    await replay.hourlyBars("EURUSD", { kind: "newest", count: 2 }, clock);
    await replay.checkKey();
    expect(fetchImpl).not.toHaveBeenCalled();

    const live = createForexProvider({
      source: "twelve_data",
      key: TWELVE_DATA_KEY,
      environment: "practice",
      fetchImpl,
      replay: false,
    });
    await live.checkKey();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

function seriesUntil(clockAt: Date, days: number): ForexHourlyBar[] {
  return forexCandleSlots(new Date(clockAt.getTime() - days * 24 * HOUR_MS), clockAt, "60m")
    .map((slot) => new Date(Date.parse(slot.open)))
    .filter((open) => open.getTime() + HOUR_MS <= clockAt.getTime())
    .map((open) => replayHourlyBar("EURUSD", open, "twelve_data"));
}

async function dailyIndicators(clockAt: Date, days: number) {
  const view = buildForexView({
    pair: "EURUSD",
    timeframe: "D1",
    until: clockAt,
    source: "twelve_data",
    accountCurrency: "USD",
    hourly: new Map([["EURUSD", seriesUntil(clockAt, days)]]),
  });
  const result = await engine.indicators({
    view,
    ticker: "EURUSD",
    timeframe: "D1",
    indicators: [
      { kind: "rsi", length: 14 },
      { kind: "sma", length: 50 },
      { kind: "sma", length: 200 },
      { kind: "atr", length: 20 },
    ],
    at: clockAt.toISOString(),
    instrument: { pair: "EURUSD" },
  });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const [rsi, sma50, sma200, atr20] = result.value.series.map((series) => series.values);
  return { rsi: rsi ?? [], sma50: sma50 ?? [], sma200: sma200 ?? [], atr20: atr20 ?? [] };
}

// The fall's eve: the close of the D1 session before the fall's own.
const FALL_EVE = new Date("2027-01-18T22:00:00Z");

describe("the replay series", () => {
  it("keeps RSI(14) on D1 strictly inside 0 and 100, and moving, over a year", async () => {
    const { rsi } = await dailyIndicators(new Date("2026-12-03T05:30:00Z"), 600);
    const year = rsi
      .slice(-260)
      .filter((value): value is NonNullable<typeof value> => value !== null);
    expect(year.length).toBe(260);
    for (const value of year) {
      expect(new Decimal(value).greaterThan(0)).toBe(true);
      expect(new Decimal(value).lessThan(100)).toBe(true);
    }
    expect(new Set(year).size).toBeGreaterThan(10);
  });

  it("holds SMA(50) above SMA(200) on D1 at the fall's eve and on the tests' dates", async () => {
    for (const at of [FALL_EVE, new Date("2026-12-02T22:00:00Z")]) {
      const { sma50, sma200 } = await dailyIndicators(at, 400);
      const short = sma50.at(-1);
      const long = sma200.at(-1);
      if (!short || !long) throw new Error("expected both averages");
      expect(new Decimal(short).greaterThan(long)).toBe(true);
    }
  });

  it("falls, inside one session and with no gap, at least 3 x ATR(20) of D1, then rises again", async () => {
    const { atr20 } = await dailyIndicators(FALL_EVE, 400);
    const atr = atr20.at(-1);
    if (!atr) throw new Error("expected an ATR");
    const hours = Array.from(
      { length: REPLAY_FALL_HOURS },
      (_, index) => new Date(REPLAY_FALL_START.getTime() + index * HOUR_MS),
    );
    const bars = hours.map((open) => replayHourlyBar("EURUSD", open, "twelve_data"));
    const before = replayHourlyBar(
      "EURUSD",
      new Date(REPLAY_FALL_START.getTime() - HOUR_MS),
      "twelve_data",
    );
    const sessions = new Set(
      hours.map(
        (open) =>
          forexCandleSlots(open, new Date(open.getTime() + HOUR_MS), "D1").find(
            (slot) => Date.parse(slot.open) <= open.getTime(),
          )?.session,
      ),
    );
    expect(sessions.size).toBe(1);
    let previous = before;
    for (const bar of bars) {
      expect(bar.mid.open).toBe(previous.mid.close);
      expect(new Decimal(bar.mid.close).lessThan(bar.mid.open)).toBe(true);
      previous = bar;
    }
    const depth = new Decimal(before.mid.close).minus(previous.mid.close);
    expect(depth.greaterThanOrEqualTo(new Decimal(atr).times(3))).toBe(true);
    const after = replayHourlyBar(
      "EURUSD",
      new Date(REPLAY_FALL_START.getTime() + (REPLAY_FALL_HOURS + 24) * HOUR_MS),
      "twelve_data",
    );
    expect(new Decimal(after.mid.close).greaterThan(previous.mid.close)).toBe(true);
  });

  it("stays positive decades ahead", () => {
    const far = replayHourlyBar("USDJPY", new Date("2070-06-04T14:00:00Z"), "twelve_data");
    expect(new Decimal(far.mid.low).greaterThan(0)).toBe(true);
  });
});
