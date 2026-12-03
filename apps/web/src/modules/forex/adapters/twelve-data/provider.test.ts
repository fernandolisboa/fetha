import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  createTwelveDataProvider,
  parseTwelveDataTimeSeries,
  twelveDataTimeSeriesUrl,
} from "./provider";

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
}

const now = new Date("2026-12-02T22:56:00Z");

describe("twelveDataTimeSeriesUrl", () => {
  it("asks for UTC hourly bars, oldest first, with no key in the address", () => {
    const url = new URL(twelveDataTimeSeriesUrl("EURUSD", { kind: "newest", count: 6 }));
    expect(url.origin + url.pathname).toBe("https://api.twelvedata.com/time_series");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      symbol: "EUR/USD",
      interval: "1h",
      outputsize: "6",
      timezone: "UTC",
      order: "asc",
    });
  });

  it("asks a range with start_date and end_date in UTC, and no outputsize", () => {
    const url = new URL(
      twelveDataTimeSeriesUrl("USDJPY", {
        kind: "range",
        from: new Date("2026-02-15T22:00:00Z"),
        to: new Date("2026-12-02T09:00:00.000Z"),
      }),
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      symbol: "USD/JPY",
      interval: "1h",
      timezone: "UTC",
      order: "asc",
      start_date: "2026-02-15T22:00:00",
      end_date: "2026-12-02T09:00:00",
    });
  });
});

describe("parseTwelveDataTimeSeries", () => {
  it("keeps closed hours as mid bars and drops the one still forming", () => {
    const result = parseTwelveDataTimeSeries(200, fixture("time-series-eurusd-1h.json"), now);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.value.map((bar) => bar.time)).toEqual([
      "2026-12-02T17:00:00.000Z",
      "2026-12-02T18:00:00.000Z",
      "2026-12-02T19:00:00.000Z",
      "2026-12-02T20:00:00.000Z",
      "2026-12-02T21:00:00.000Z",
    ]);
    expect(result.value[0]).toEqual({
      time: "2026-12-02T17:00:00.000Z",
      mid: { open: "1.08358", high: "1.08446", low: "1.08346", close: "1.08416" },
      bid: null,
      ask: null,
      volume: null,
    });
  });

  it("reads errors as typed results", () => {
    expect(parseTwelveDataTimeSeries(401, fixture("invalid-api-key.json"), now)).toEqual({
      kind: "failed",
      reason: "key_invalid",
    });
    expect(parseTwelveDataTimeSeries(429, fixture("minute-credits-exhausted.json"), now)).toEqual({
      kind: "rate_limited",
    });
    expect(parseTwelveDataTimeSeries(200, fixture("minute-credits-exhausted.json"), now)).toEqual({
      kind: "rate_limited",
    });
    expect(parseTwelveDataTimeSeries(404, fixture("symbol-not-found.json"), now)).toEqual({
      kind: "failed",
      reason: "not_found",
    });
    expect(parseTwelveDataTimeSeries(502, null, now)).toEqual({
      kind: "failed",
      reason: "provider_error",
    });
  });

  it("reads Twelve Data's no-data answer as no bar, apart from every failure", () => {
    const noData = {
      code: 400,
      message:
        "No data is available on the specified dates. Try setting different start/end dates.",
      status: "error",
    };
    expect(parseTwelveDataTimeSeries(400, noData, now)).toEqual({ kind: "ok", value: [] });
    expect(parseTwelveDataTimeSeries(200, noData, now)).toEqual({ kind: "ok", value: [] });
    expect(
      parseTwelveDataTimeSeries(
        400,
        { code: 400, message: "**start_date** parameter is invalid.", status: "error" },
        now,
      ),
    ).toEqual({ kind: "failed", reason: "not_found" });
    expect(
      parseTwelveDataTimeSeries(
        200,
        { meta: { symbol: "EUR/USD", interval: "1h" }, values: [], status: "ok" },
        now,
      ),
    ).toEqual({ kind: "ok", value: [] });
  });

  it("drops a bar dated outside the engine's calendar instead of throwing", () => {
    const series = fixture("time-series-eurusd-1h.json") as { values: { datetime: string }[] };
    const [first, second] = series.values;
    if (first) first.datetime = "1986-06-02 10:00:00";
    if (second) second.datetime = "2100-06-01 10:00:00";
    const result = parseTwelveDataTimeSeries(200, series, now);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.value.map((bar) => bar.time)).toEqual([
      "2026-12-02T19:00:00.000Z",
      "2026-12-02T20:00:00.000Z",
      "2026-12-02T21:00:00.000Z",
    ]);
  });

  it("refuses a malformed payload", () => {
    const series = fixture("time-series-eurusd-1h.json") as { values: { close: string }[] };
    const [first] = series.values;
    if (first) first.close = "-1";
    expect(parseTwelveDataTimeSeries(200, series, now)).toEqual({
      kind: "failed",
      reason: "unexpected_shape",
    });
  });
});

describe("createTwelveDataProvider", () => {
  it("sends the key in the Authorization header only", async () => {
    const fetchImpl = vi.fn<typeof fetch>(() =>
      Promise.resolve(Response.json(fixture("time-series-eurusd-1h.json"))),
    );
    const provider = createTwelveDataProvider("td-secret-key-0001", fetchImpl);
    await provider.hourlyBars("EURUSD", { kind: "newest", count: 6 }, now);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).not.toContain("td-secret-key-0001");
    expect(init?.headers).toEqual({ Authorization: "apikey td-secret-key-0001" });
  });

  it("checks a key with the usage endpoint", async () => {
    const ok = createTwelveDataProvider("k", () =>
      Promise.resolve(Response.json(fixture("api-usage-basic.json"))),
    );
    expect(await ok.checkKey()).toEqual({ ok: true });
    const rejected = createTwelveDataProvider("k", () =>
      Promise.resolve(Response.json(fixture("invalid-api-key.json"), { status: 401 })),
    );
    expect(await rejected.checkKey()).toEqual({ ok: false, error: "key_invalid" });
    const down = createTwelveDataProvider("k", () => Promise.reject(new Error("network")));
    expect(await down.checkKey()).toEqual({ ok: false, error: "key_unreachable" });
  });

  it("fails without throwing when the answer is not JSON", async () => {
    const provider = createTwelveDataProvider("k", () =>
      Promise.resolve(new Response("<html>", { status: 200 })),
    );
    expect(await provider.hourlyBars("EURUSD", { kind: "newest", count: 2 }, now)).toEqual({
      kind: "failed",
      reason: "unexpected_shape",
    });
  });
});
