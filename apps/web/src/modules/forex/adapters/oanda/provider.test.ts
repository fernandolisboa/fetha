import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  createOandaProvider,
  oandaCandlesUrl,
  parseOandaCandles,
  parseOandaInstruments,
} from "./provider";

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
}

const now = new Date("2026-12-02T22:56:00Z");

describe("oandaCandlesUrl", () => {
  it("asks the chosen environment for hourly mid, bid and ask bars", () => {
    const url = new URL(oandaCandlesUrl("practice", "EURUSD", { kind: "newest", count: 6000 }));
    expect(url.origin + url.pathname).toBe(
      "https://api-fxpractice.oanda.com/v3/instruments/EUR_USD/candles",
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      price: "MBA",
      granularity: "H1",
      count: "5000",
    });
    expect(new URL(oandaCandlesUrl("live", "USDJPY", { kind: "newest", count: 2 })).host).toBe(
      "api-fxtrade.oanda.com",
    );
  });

  it("asks a range with from and to in RFC 3339, without a count", () => {
    const url = new URL(
      oandaCandlesUrl("practice", "EURUSD", {
        kind: "range",
        from: new Date("2026-02-15T22:00:00Z"),
        to: new Date("2026-12-02T09:00:00Z"),
      }),
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      price: "MBA",
      granularity: "H1",
      from: "2026-02-15T22:00:00.000Z",
      to: "2026-12-02T09:00:00.000Z",
    });
  });
});

describe("parseOandaCandles", () => {
  it("drops a bar dated outside the engine's calendar instead of throwing", () => {
    const payload = fixture("candles-eur-usd-h1.json") as { candles: { time: string }[] };
    const [first] = payload.candles;
    if (first) first.time = "2100-06-01T10:00:00.000000000Z";
    const result = parseOandaCandles(200, payload, now);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.value.map((bar) => bar.time)).toEqual(["2026-12-02T20:00:00.000Z"]);
  });

  it("reads an empty candle list as no bar", () => {
    expect(
      parseOandaCandles(200, { instrument: "EUR_USD", granularity: "H1", candles: [] }, now),
    ).toEqual({ kind: "ok", value: [] });
  });

  it("keeps complete bars with both sides and tick volume", () => {
    const result = parseOandaCandles(200, fixture("candles-eur-usd-h1.json"), now);
    expect(result).toEqual({
      kind: "ok",
      value: [
        {
          time: "2026-12-02T19:00:00.000Z",
          mid: { open: "1.08360", high: "1.08394", low: "1.08347", close: "1.08390" },
          bid: { open: "1.08352", high: "1.08387", low: "1.08340", close: "1.08382" },
          ask: { open: "1.08368", high: "1.08401", low: "1.08354", close: "1.08398" },
          volume: 2112,
        },
        {
          time: "2026-12-02T20:00:00.000Z",
          mid: { open: "1.08389", high: "1.08409", low: "1.08355", close: "1.08402" },
          bid: { open: "1.08381", high: "1.08402", low: "1.08347", close: "1.08394" },
          ask: { open: "1.08397", high: "1.08416", low: "1.08363", close: "1.08410" },
          volume: 1874,
        },
      ],
    });
  });

  it("reads errors as typed results and refuses a malformed payload", () => {
    expect(parseOandaCandles(401, fixture("insufficient-authorization.json"), now)).toEqual({
      kind: "failed",
      reason: "key_invalid",
    });
    expect(parseOandaCandles(400, fixture("invalid-instrument.json"), now)).toEqual({
      kind: "failed",
      reason: "not_found",
    });
    expect(parseOandaCandles(429, null, now)).toEqual({ kind: "rate_limited" });
    const candles = fixture("candles-eur-usd-h1.json") as { candles: { bid?: unknown }[] };
    const [first] = candles.candles;
    if (first) delete first.bid;
    expect(parseOandaCandles(200, candles, now)).toEqual({
      kind: "failed",
      reason: "unexpected_shape",
    });
  });
});

describe("parseOandaInstruments", () => {
  it("turns OANDA's instrument rules into specs, pip location into pip size", () => {
    expect(parseOandaInstruments(200, fixture("instruments.json"))).toEqual({
      kind: "ok",
      value: [
        {
          pair: "EURUSD",
          pipSize: "0.0001",
          displayPrecision: 5,
          minimumTradeSize: "1",
          marginRate: "0.0333",
          financing: {
            longRate: "-0.0388",
            shortRate: "0.0144",
            daysOfWeek: [
              { day: "MONDAY", daysCharged: 1 },
              { day: "TUESDAY", daysCharged: 1 },
              { day: "WEDNESDAY", daysCharged: 3 },
              { day: "THURSDAY", daysCharged: 1 },
              { day: "FRIDAY", daysCharged: 1 },
              { day: "SATURDAY", daysCharged: 0 },
              { day: "SUNDAY", daysCharged: 0 },
            ],
          },
        },
        {
          pair: "USDJPY",
          pipSize: "0.01",
          displayPrecision: 3,
          minimumTradeSize: "1",
          marginRate: "0.0333",
          financing: null,
        },
      ],
    });
  });
});

describe("createOandaProvider", () => {
  it("checks a token by listing its accounts", async () => {
    const ok = createOandaProvider("t", "practice", () =>
      Promise.resolve(Response.json(fixture("accounts.json"))),
    );
    expect(await ok.checkKey()).toEqual({ ok: true });
    const none = createOandaProvider("t", "practice", () =>
      Promise.resolve(Response.json({ accounts: [] })),
    );
    expect(await none.checkKey()).toEqual({ ok: false, error: "no_account" });
    const rejected = createOandaProvider("t", "practice", () =>
      Promise.resolve(Response.json(fixture("insufficient-authorization.json"), { status: 401 })),
    );
    expect(await rejected.checkKey()).toEqual({ ok: false, error: "key_invalid" });
  });

  it("looks the account up, then asks for the pairs' rules with the bearer token", async () => {
    const fetchImpl = vi.fn<typeof fetch>((input) =>
      Promise.resolve(
        Response.json(
          (input instanceof Request ? input.url : input.toString()).endsWith("/v3/accounts")
            ? fixture("accounts.json")
            : fixture("instruments.json"),
        ),
      ),
    );
    const provider = createOandaProvider("oanda-token-0001", "practice", fetchImpl);
    const result = await provider.instrumentSpecs?.(["EURUSD", "USDJPY"]);
    expect(result?.kind).toBe("ok");
    const [, second] = fetchImpl.mock.calls;
    expect(second?.[0]).toBe(
      "https://api-fxpractice.oanda.com/v3/accounts/101-004-1234567-001/instruments?instruments=EUR_USD%2CUSD_JPY",
    );
    expect(second?.[1]?.headers).toMatchObject({ Authorization: "Bearer oanda-token-0001" });
  });
});
