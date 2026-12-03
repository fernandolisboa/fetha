import {
  fetchJson,
  type ForexDataProvider,
  type KeyCheck,
  type ProviderResult,
  type QuotaLimits,
} from "../../forex-data-provider";
import { forexTradingHourSet } from "../../forex-calendar";
import { forexPairLabel, type ForexHourlyBar, type ForexPair } from "../../forex-types";

import {
  twelveDataApiUsageSchema,
  twelveDataErrorSchema,
  twelveDataTimeSeriesSchema,
} from "./schema";

const BASE_URL = "https://api.twelvedata.com";

// Twelve Data Basic, the free plan: one credit per symbol per request (twelvedata.com/pricing).
export const TWELVE_DATA_BASIC_LIMITS: QuotaLimits = { perMinute: 8, perDay: 800 };
const HOUR_MS = 60 * 60 * 1000;

export function twelveDataTimeSeriesUrl(pair: ForexPair, count: number): string {
  const params = new URLSearchParams({
    symbol: forexPairLabel(pair),
    interval: "1h",
    outputsize: String(count),
    timezone: "UTC",
    order: "asc",
  });
  return `${BASE_URL}/time_series?${params.toString()}`;
}

function failureOf(status: number, body: unknown): ProviderResult<never> {
  const error = twelveDataErrorSchema.safeParse(body);
  const code = error.success ? error.data.code : status;
  switch (code) {
    case 401:
      return { kind: "failed", reason: "key_invalid" };
    case 429:
      return { kind: "rate_limited" };
    case 400:
    case 404:
      return { kind: "failed", reason: "not_found" };
    default:
      return { kind: "failed", reason: "provider_error" };
  }
}

// The key never rides in the URL (`Authorization: apikey`, Twelve Data's recommended form), so it
// cannot leak into a log line that records a request's address.
export function parseTwelveDataTimeSeries(
  status: number,
  body: unknown,
  now: Date,
): ProviderResult<ForexHourlyBar[]> {
  if (status !== 200 || twelveDataErrorSchema.safeParse(body).success) {
    return failureOf(status, body);
  }
  const parsed = twelveDataTimeSeriesSchema.safeParse(body);
  if (!parsed.success) {
    return { kind: "failed", reason: "unexpected_shape" };
  }
  const values = parsed.data.values.map((value) => ({
    time: new Date(`${value.datetime.replace(" ", "T")}Z`),
    mid: { open: value.open, high: value.high, low: value.low, close: value.close },
  }));
  const tradingHours = forexTradingHourSet(values.map((value) => value.time));
  const bars = values
    .filter(
      (bar) =>
        bar.time.getTime() + HOUR_MS <= now.getTime() && tradingHours.has(bar.time.getTime()),
    )
    .sort((a, b) => a.time.getTime() - b.time.getTime())
    .map((bar): ForexHourlyBar => ({
      time: bar.time.toISOString(),
      mid: bar.mid,
      bid: null,
      ask: null,
      volume: null,
    }));
  return { kind: "ok", value: bars };
}

export function createTwelveDataProvider(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): ForexDataProvider {
  const headers = { Authorization: `apikey ${apiKey}` };
  return {
    source: "twelve_data",
    limits: TWELVE_DATA_BASIC_LIMITS,
    checkKeyCredits: 1,

    async checkKey(): Promise<KeyCheck> {
      const response = await fetchJson(fetchImpl, `${BASE_URL}/api_usage`, headers);
      if (response === null) return { ok: false, error: "key_unreachable" };
      if (response.status === 200 && twelveDataApiUsageSchema.safeParse(response.body).success) {
        return { ok: true };
      }
      const failure = failureOf(response.status, response.body);
      return failure.kind === "failed" && failure.reason === "key_invalid"
        ? { ok: false, error: "key_invalid" }
        : { ok: false, error: "key_unreachable" };
    },

    async hourlyBars(pair, count, now) {
      const response = await fetchJson(fetchImpl, twelveDataTimeSeriesUrl(pair, count), headers);
      if (response === null) return { kind: "failed", reason: "no_response" };
      return parseTwelveDataTimeSeries(response.status, response.body, now);
    },

    instrumentSpecs: null,
  };
}
