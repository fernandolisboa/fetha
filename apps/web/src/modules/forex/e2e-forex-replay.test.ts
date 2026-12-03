import { describe, expect, it, vi } from "vitest";

import { forexTradingHourSet } from "./forex-calendar";
import { createReplayForexProvider, replayHourlyBar } from "./e2e-forex-replay";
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

  it("rises steadily, each hour opening at the previous close", () => {
    const first = replayHourlyBar("EURUSD", new Date("2026-11-30T14:00:00Z"), "twelve_data");
    const next = replayHourlyBar("EURUSD", new Date("2026-11-30T15:00:00Z"), "twelve_data");
    expect(next.mid.open).toBe(first.mid.close);
    expect(Number(next.mid.close)).toBeGreaterThan(Number(first.mid.close));
    expect(Number(next.mid.high)).toBeGreaterThan(Number(next.mid.close));
    expect(Number(next.mid.low)).toBeLessThan(Number(next.mid.open));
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
