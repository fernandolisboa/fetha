export const RETRY_DELAY_MS = 1_000;
// Well under the cron's maxDuration, so a stalled connection still leaves
// time for the retry and every source after this one.
const REQUEST_TIMEOUT_MS = 15_000;

export interface HttpAnswer {
  status: number;
  ok: boolean;
  contentType: string;
  text: string;
}

// The header is server-controlled text that ends up in the nightly report
// (ADR-0045), so only a well-formed media type is kept.
function mediaTypeOf(response: Response): string {
  const mediaType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    ?.trim()
    .toLowerCase();
  return mediaType !== undefined && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mediaType)
    ? mediaType
    : "unknown";
}

// Node's fetch rejects with a TypeError ("fetch failed", "terminated") for
// DNS, connect, reset and mid-body failures, and the timeout signal with a
// TimeoutError; any other rejection is a bug, not a transient fault.
function isTransient(error: unknown): boolean {
  return (
    error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")
  );
}

async function requestOnce(url: string, fetchImpl: typeof fetch): Promise<HttpAnswer> {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return {
    status: response.status,
    ok: response.ok,
    contentType: mediaTypeOf(response),
    text: await response.text(),
  };
}

export function jsonBodyOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export async function fetchWithOneRetry(
  url: string,
  fetchImpl: typeof fetch,
  retryDelayMs: number,
  networkError: () => Error,
): Promise<HttpAnswer> {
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
    throw networkError();
  }
}
