import { RETRY_DELAY_MS, fetchWithOneRetry, type HttpAnswer } from "../http";
import type { SessionOpen } from "./parser";
import { parseSgsResponse, splitIntoTenYearWindows } from "./parser";
import { parsePtaxResponse } from "./ptax-parser";
import { parseRealDollarIndex, type RealDollarIndexPoint } from "./real-dollar-parser";
import type { ExchangeRatePair, ExchangeRatePoint, MacroPoint, MacroSeriesKind } from "./schema";
import {
  REAL_DOLLAR_INDEX_SGS_CODE,
  REAL_DOLLAR_INDEX_SINCE,
  ptaxSgsCodes,
  sgsNotFoundBodySchema,
  sgsSeriesCodes,
} from "./schema";

export class SgsFetchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly contentType?: string,
  ) {
    super(message);
    this.name = "SgsFetchError";
  }
}

// SGS answers a date range that holds no value yet with this 404 body
// (reproduced 2026-09-28, #216), e.g. the CDI of a session Bacen has not
// published by the time the nightly cron runs. The body is matched on a 2xx
// too: the nightly report recorded 200s carrying some JSON object around
// publication time, body not kept (#289). On any other status, or with any
// other body, it stays an error, so an outage is never read as "pending".
// `label` identifies the series in the error message only (a MacroSeriesKind
// for cdi/selic/ipca, an ExchangeRatePair for USDBRL/EURBRL): both are plain
// SGS codes under the same provider, ADR-0061.
export class SgsNotPublishedError extends SgsFetchError {
  constructor(label: string, status: number) {
    super(`SGS has no value yet for series ${label} in the requested range`, status);
    this.name = "SgsNotPublishedError";
  }
}

function jsonBodyOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function readSgsBody(label: string, answer: HttpAnswer): unknown {
  const { status, contentType } = answer;
  const body = jsonBodyOf(answer.text);
  const mayBeNotPublished = answer.ok || status === 404;
  if (mayBeNotPublished && sgsNotFoundBodySchema.safeParse(body).success) {
    throw new SgsNotPublishedError(label, status);
  }
  const detail = `(HTTP ${String(status)}, ${contentType})`;
  if (!answer.ok) {
    throw new SgsFetchError(`SGS fetch failed for series ${label} ${detail}`, status, contentType);
  }
  if (!Array.isArray(body)) {
    throw new SgsFetchError(
      `SGS returned an unexpected response for series ${label} ${detail}`,
      status,
      contentType,
    );
  }
  return body;
}

function toBrDate(isoDate: string): string {
  const [year = "", month = "", day = ""] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

// docs/research/2026-09-02-market-data-providers.md, section 5: the API
// enforces a 10-year window per request as of March 2025.
export function sgsUrlForCode(code: number, from: string, to: string): string {
  const params = new URLSearchParams({
    formato: "json",
    dataInicial: toBrDate(from),
    dataFinal: toBrDate(to),
  });
  return `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${String(code)}/dados?${params.toString()}`;
}

export function sgsUrl(series: MacroSeriesKind, from: string, to: string): string {
  return sgsUrlForCode(sgsSeriesCodes[series], from, to);
}

// The HTTP leg shared by every SGS code (macro series and PTAX pairs alike,
// ADR-0061): one request per 10-year window, one retry, the same
// not-yet-published/error classification. The caller supplies `label` only
// for error messages and owns the JSON-to-domain parse.
async function fetchSgsWindows(
  code: number,
  label: string,
  from: string,
  to: string,
  fetchImpl: typeof fetch,
  retryDelayMs: number,
): Promise<unknown[]> {
  const windows = splitIntoTenYearWindows(from, to);
  const bodies: unknown[] = [];
  for (const window of windows) {
    const url = sgsUrlForCode(code, window.from, window.to);
    bodies.push(await fetchSgsBody(url, label, fetchImpl, retryDelayMs));
  }
  return bodies;
}

async function fetchSgsBody(
  url: string,
  label: string,
  fetchImpl: typeof fetch,
  retryDelayMs: number,
): Promise<unknown> {
  const answer = await fetchWithOneRetry(
    url,
    fetchImpl,
    retryDelayMs,
    () => new SgsFetchError(`SGS request failed for series ${label} (network error)`),
  );
  return readSgsBody(label, answer);
}

export async function fetchSgsSeries(
  series: MacroSeriesKind,
  from: string,
  to: string,
  sessions: SessionOpen[],
  fetchImpl: typeof fetch = fetch,
  retryDelayMs = RETRY_DELAY_MS,
): Promise<MacroPoint[]> {
  const bodies = await fetchSgsWindows(
    sgsSeriesCodes[series],
    series,
    from,
    to,
    fetchImpl,
    retryDelayMs,
  );
  return bodies.flatMap((body) => parseSgsResponse(series, body, sessions));
}

// PTAX has no session-eligibility concept (ADR-0061): Bacen publishes it on
// its own business-day calendar, which differs from B3's, so every
// published date is kept without a `sessions` lookup.
export async function fetchPtaxSeries(
  pair: ExchangeRatePair,
  from: string,
  to: string,
  fetchImpl: typeof fetch = fetch,
  retryDelayMs = RETRY_DELAY_MS,
): Promise<ExchangeRatePoint[]> {
  const bodies = await fetchSgsWindows(ptaxSgsCodes[pair], pair, from, to, fetchImpl, retryDelayMs);
  return bodies.flatMap((body) => parsePtaxResponse(pair, body));
}

// SGS 11753 is monthly, so the 10-year window limit of the daily series does not apply: the
// whole series since the real started to float answers in one request (verified 2026-12-23).
export async function fetchRealDollarIndex(
  to: string,
  fetchImpl: typeof fetch = fetch,
  retryDelayMs = RETRY_DELAY_MS,
): Promise<RealDollarIndexPoint[]> {
  const url = sgsUrlForCode(REAL_DOLLAR_INDEX_SGS_CODE, REAL_DOLLAR_INDEX_SINCE, to);
  return parseRealDollarIndex(await fetchSgsBody(url, "usd_real_index", fetchImpl, retryDelayMs));
}
