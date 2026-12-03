import type { ForexHourlyBar, ForexInstrumentSpec, ForexPair, ForexSource } from "./forex-types";

// Both providers cap one request at 5000 bars: a first fetch asks for that many hourly bars,
// about ten months of forex hours.
export const MAX_BARS_PER_REQUEST = 5000;

// `newest`: at most `count` of the newest bars. `range`: the bars opening from `from` up to `to`.
export type HourlyBarsRequest =
  { kind: "newest"; count: number } | { kind: "range"; from: Date; to: Date };

export interface QuotaLimits {
  perMinute: number;
  perDay: number;
}

export type ProviderFailure =
  "key_invalid" | "not_found" | "unexpected_shape" | "no_response" | "provider_error";

// Provider errors and limits are values, never thrown (docs/adr/0084).
export type ProviderResult<T> =
  { kind: "ok"; value: T } | { kind: "rate_limited" } | { kind: "failed"; reason: ProviderFailure };

export type KeyCheck =
  { ok: true } | { ok: false; error: "key_invalid" | "key_unreachable" | "no_account" };

// The per-user forex seam of ADR-0007's `MarketDataProvider`: one adapter per provider, built
// with the user's own key, and nothing else in the app talks to a forex provider.
export interface ForexDataProvider {
  source: ForexSource;
  limits: QuotaLimits | null;
  // Credits a `checkKey` call spends against `limits`.
  checkKeyCredits: number;
  checkKey(): Promise<KeyCheck>;
  // Closed hourly bars only, oldest first; an empty list is the provider saying it has no bar for
  // the request. A range's end bound may be inclusive or exclusive: a backfill page with no bar
  // strictly older than its `to` marks the pair's history exhausted (`backfillExhausted`).
  hourlyBars(
    pair: ForexPair,
    request: HourlyBarsRequest,
    now: Date,
  ): Promise<ProviderResult<ForexHourlyBar[]>>;
  // Per-instrument rules, from a provider that publishes them; null otherwise.
  instrumentSpecs:
    ((pairs: readonly ForexPair[]) => Promise<ProviderResult<ForexInstrumentSpec[]>>) | null;
}

export const PROVIDER_TIMEOUT_MS = 15_000;

export async function fetchJson(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: unknown } | null> {
  try {
    const response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      cache: "no-store",
    });
    const body: unknown = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch {
    return null;
  }
}
