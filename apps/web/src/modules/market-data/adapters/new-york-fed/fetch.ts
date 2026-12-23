import type { DecimalString, SessionDate } from "@fetha/contracts";
import { decimalStringSchema } from "@fetha/contracts";
import Decimal from "decimal.js";

import { RETRY_DELAY_MS, fetchWithOneRetry } from "../http";
import { effrResponseSchema } from "./schema";

export const EFFR_URL = "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json";

export class NewYorkFedFetchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly contentType?: string,
  ) {
    super(message);
    this.name = "NewYorkFedFetchError";
  }
}

export interface UsOvernightRate {
  date: SessionDate;
  annualRate: DecimalString;
}

function jsonBodyOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export async function fetchUsOvernightRate(
  fetchImpl: typeof fetch = fetch,
  retryDelayMs = RETRY_DELAY_MS,
): Promise<UsOvernightRate> {
  const answer = await fetchWithOneRetry(
    EFFR_URL,
    fetchImpl,
    retryDelayMs,
    () => new NewYorkFedFetchError("New York Fed request failed for EFFR (network error)"),
  );
  const { status, contentType } = answer;
  const detail = `(HTTP ${String(status)}, ${contentType})`;
  if (!answer.ok) {
    throw new NewYorkFedFetchError(
      `New York Fed fetch failed for EFFR ${detail}`,
      status,
      contentType,
    );
  }
  const parsed = effrResponseSchema.safeParse(jsonBodyOf(answer.text));
  const [point] = parsed.success ? parsed.data.refRates : [];
  if (!point) {
    throw new NewYorkFedFetchError(
      `New York Fed returned an unexpected response for EFFR ${detail}`,
      status,
      contentType,
    );
  }
  return {
    date: point.effectiveDate,
    annualRate: decimalStringSchema.parse(new Decimal(point.percentRate).dividedBy(100).toFixed(8)),
  };
}
