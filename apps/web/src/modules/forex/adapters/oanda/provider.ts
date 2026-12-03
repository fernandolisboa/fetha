import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";

import {
  fetchJson,
  MAX_BARS_PER_REQUEST,
  type ForexDataProvider,
  type HourlyBarsRequest,
  type KeyCheck,
  type ProviderResult,
} from "../../forex-data-provider";
import { forexTradingHourSet } from "../../forex-calendar";
import {
  forexPairSchema,
  type ForexHourlyBar,
  type ForexInstrumentSpec,
  type ForexPair,
  type OandaEnvironment,
} from "../../forex-types";

import {
  oandaAccountsSchema,
  oandaCandlesSchema,
  oandaErrorSchema,
  oandaInstrumentsSchema,
} from "./schema";

const HOSTS: Record<OandaEnvironment, string> = {
  practice: "https://api-fxpractice.oanda.com",
  live: "https://api-fxtrade.oanda.com",
};

export function oandaInstrument(pair: ForexPair): string {
  return `${pair.slice(0, 3)}_${pair.slice(3)}`;
}

// A range sends `from` and `to` alone: OANDA's v20 reference says `count` is not to be given
// with both, the range and the granularity setting how many candles come back.
export function oandaCandlesUrl(
  environment: OandaEnvironment,
  pair: ForexPair,
  request: HourlyBarsRequest,
): string {
  const base = { price: "MBA", granularity: "H1" };
  const params = new URLSearchParams(
    request.kind === "newest"
      ? { ...base, count: String(Math.min(request.count, MAX_BARS_PER_REQUEST)) }
      : { ...base, from: request.from.toISOString(), to: request.to.toISOString() },
  );
  return `${HOSTS[environment]}/v3/instruments/${oandaInstrument(pair)}/candles?${params.toString()}`;
}

function failureOf(status: number, body: unknown): ProviderResult<never> {
  switch (status) {
    case 401:
    case 403:
      return { kind: "failed", reason: "key_invalid" };
    case 429:
      return { kind: "rate_limited" };
    case 400:
    case 404:
      return oandaErrorSchema.safeParse(body).success
        ? { kind: "failed", reason: "not_found" }
        : { kind: "failed", reason: "provider_error" };
    default:
      return { kind: "failed", reason: "provider_error" };
  }
}

export function parseOandaCandles(
  status: number,
  body: unknown,
  now: Date,
): ProviderResult<ForexHourlyBar[]> {
  if (status !== 200) return failureOf(status, body);
  const parsed = oandaCandlesSchema.safeParse(body);
  if (!parsed.success) return { kind: "failed", reason: "unexpected_shape" };
  const candles = parsed.data.candles.map((candle) => ({
    ...candle,
    at: new Date(candle.time.replace(/\.\d+Z$/, "Z")),
  }));
  const tradingHours = forexTradingHourSet(candles.map((candle) => candle.at));
  const bars = candles
    .filter(
      (candle) =>
        candle.complete &&
        candle.at.getTime() + 60 * 60 * 1000 <= now.getTime() &&
        tradingHours.has(candle.at.getTime()),
    )
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((candle): ForexHourlyBar => ({
      time: candle.at.toISOString(),
      mid: { open: candle.mid.o, high: candle.mid.h, low: candle.mid.l, close: candle.mid.c },
      bid: { open: candle.bid.o, high: candle.bid.h, low: candle.bid.l, close: candle.bid.c },
      ask: { open: candle.ask.o, high: candle.ask.h, low: candle.ask.l, close: candle.ask.c },
      volume: candle.volume,
    }));
  return { kind: "ok", value: bars };
}

export function parseOandaInstruments(
  status: number,
  body: unknown,
): ProviderResult<ForexInstrumentSpec[]> {
  if (status !== 200) return failureOf(status, body);
  const parsed = oandaInstrumentsSchema.safeParse(body);
  if (!parsed.success) return { kind: "failed", reason: "unexpected_shape" };
  const specs = parsed.data.instruments.flatMap((instrument): ForexInstrumentSpec[] => {
    const pair = forexPairSchema.safeParse(instrument.name.replace("_", ""));
    if (instrument.type !== "CURRENCY" || !pair.success) return [];
    return [
      {
        pair: pair.data,
        pipSize: new Decimal(10).pow(instrument.pipLocation).toFixed() as DecimalString,
        displayPrecision: instrument.displayPrecision,
        minimumTradeSize: instrument.minimumTradeSize,
        marginRate: instrument.marginRate,
        financing:
          instrument.financing === undefined
            ? null
            : {
                longRate: instrument.financing.longRate,
                shortRate: instrument.financing.shortRate,
                daysOfWeek: instrument.financing.financingDaysOfWeek.map((entry) => ({
                  day: entry.dayOfWeek,
                  daysCharged: entry.daysCharged,
                })),
              },
      },
    ];
  });
  return { kind: "ok", value: specs };
}

export function createOandaProvider(
  token: string,
  environment: OandaEnvironment,
  fetchImpl: typeof fetch = fetch,
): ForexDataProvider {
  const headers = {
    Authorization: `Bearer ${token}`,
    "Accept-Datetime-Format": "RFC3339",
  };
  const host = HOSTS[environment];

  async function firstAccountId(): Promise<ProviderResult<string | null>> {
    const response = await fetchJson(fetchImpl, `${host}/v3/accounts`, headers);
    if (response === null) return { kind: "failed", reason: "no_response" };
    if (response.status !== 200) return failureOf(response.status, response.body);
    const parsed = oandaAccountsSchema.safeParse(response.body);
    if (!parsed.success) return { kind: "failed", reason: "unexpected_shape" };
    return { kind: "ok", value: parsed.data.accounts[0]?.id ?? null };
  }

  return {
    source: "oanda",
    limits: null,
    checkKeyCredits: 0,

    async checkKey(): Promise<KeyCheck> {
      const account = await firstAccountId();
      if (account.kind === "ok") {
        return account.value === null ? { ok: false, error: "no_account" } : { ok: true };
      }
      return account.kind === "failed" && account.reason === "key_invalid"
        ? { ok: false, error: "key_invalid" }
        : { ok: false, error: "key_unreachable" };
    },

    async hourlyBars(pair, request, now) {
      const response = await fetchJson(
        fetchImpl,
        oandaCandlesUrl(environment, pair, request),
        headers,
      );
      if (response === null) return { kind: "failed", reason: "no_response" };
      return parseOandaCandles(response.status, response.body, now);
    },

    // The account id is looked up on each call rather than stored: it identifies the user at a
    // broker, and keeping it would be data Fetha does not need (LGPD minimization).
    async instrumentSpecs(pairs) {
      const account = await firstAccountId();
      if (account.kind !== "ok") return account;
      if (account.value === null) return { kind: "failed", reason: "key_invalid" };
      const params = new URLSearchParams({ instruments: pairs.map(oandaInstrument).join(",") });
      const response = await fetchJson(
        fetchImpl,
        `${host}/v3/accounts/${encodeURIComponent(account.value)}/instruments?${params.toString()}`,
        headers,
      );
      if (response === null) return { kind: "failed", reason: "no_response" };
      return parseOandaInstruments(response.status, response.body);
    },
  };
}
