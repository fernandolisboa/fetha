export const SESSION_RENEWAL_INTERVAL_MS = 60 * 60 * 1000;
export const SESSION_RENEWAL_RETRY_MS = 60 * 1000;

export type RenewalRequest = (url: string, init: RequestInit) => Promise<{ ok: boolean }>;

export function createSessionRenewal(
  request: RenewalRequest = (url, init) => fetch(url, init),
): () => Promise<void> {
  let nextAttemptAt = 0;
  let pending = false;

  return async () => {
    if (pending || Date.now() < nextAttemptAt) {
      return;
    }
    pending = true;
    const renewed = await request("/api/auth/get-session", {
      cache: "no-store",
      keepalive: true,
    }).then(
      (response) => response.ok,
      () => false,
    );
    nextAttemptAt = Date.now() + (renewed ? SESSION_RENEWAL_INTERVAL_MS : SESSION_RENEWAL_RETRY_MS);
    pending = false;
  };
}
