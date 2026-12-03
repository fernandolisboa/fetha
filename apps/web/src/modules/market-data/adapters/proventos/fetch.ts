import { parseCashDividends, type ParseCashDividendsResult } from "./parser";

export class ProventosFetchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly contentType?: string,
  ) {
    super(message);
    this.name = "ProventosFetchError";
  }
}

const RETRY_DELAY_MS = 1_000;
// Mirrors b3-indexes/fetch.ts's own budget (docs/adr/0091): well under the
// cron's maxDuration, so a stalled issuer still leaves time for the retry
// and every issuer after it.
const REQUEST_TIMEOUT_MS = 15_000;

function mediaTypeOf(response: Response): string {
  const mediaType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    ?.trim()
    .toLowerCase();
  return mediaType !== undefined && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mediaType)
    ? mediaType
    : "unknown";
}

function isTransient(error: unknown): boolean {
  return (
    error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")
  );
}

interface ProventosAnswer {
  status: number;
  ok: boolean;
  contentType: string;
  text: string;
}

async function requestOnce(url: string, fetchImpl: typeof fetch): Promise<ProventosAnswer> {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return {
    status: response.status,
    ok: response.ok,
    contentType: mediaTypeOf(response),
    text: await response.text(),
  };
}

async function fetchWithOneRetry(
  issuer: string,
  url: string,
  fetchImpl: typeof fetch,
  retryDelayMs: number,
): Promise<ProventosAnswer> {
  try {
    const answer = await requestOnce(url, fetchImpl);
    if (answer.status < 500) {
      return answer;
    }
  } catch (error) {
    if (!isTransient(error)) {
      throw error;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  try {
    return await requestOnce(url, fetchImpl);
  } catch (error) {
    if (!isTransient(error)) {
      throw error;
    }
    throw new ProventosFetchError(
      `B3 listed-company service request failed for ${issuer} (network error)`,
    );
  }
}

function jsonBodyOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

// `GetListedSupplementCompany/<base64 of {"issuingCompany":"PETR","language":"pt-br"}>`
// (docs/adr/0091).
export function listedSupplementCompanyUrl(issuer: string): string {
  const payload = JSON.stringify({ issuingCompany: issuer, language: "pt-br" });
  const encoded = Buffer.from(payload, "utf8").toString("base64");
  return `https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/${encoded}`;
}

export async function fetchIssuerDistributions(
  issuer: string,
  fetchImpl: typeof fetch = fetch,
  retryDelayMs = RETRY_DELAY_MS,
): Promise<ParseCashDividendsResult> {
  const url = listedSupplementCompanyUrl(issuer);
  const answer = await fetchWithOneRetry(issuer, url, fetchImpl, retryDelayMs);
  const detail = `(HTTP ${String(answer.status)}, ${answer.contentType})`;
  if (!answer.ok) {
    throw new ProventosFetchError(
      `B3 listed-company service fetch failed for ${issuer} ${detail}`,
      answer.status,
      answer.contentType,
    );
  }
  const body = jsonBodyOf(answer.text);
  if (body === undefined) {
    throw new ProventosFetchError(
      `B3 listed-company service returned a non-JSON response for ${issuer} ${detail}`,
      answer.status,
      answer.contentType,
    );
  }
  return parseCashDividends(issuer, body);
}
