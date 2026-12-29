export const SESSION_RENEWAL_INTERVAL_MS = 60 * 60 * 1000;

export type RenewalRequest = (url: string, init: RequestInit) => Promise<{ ok: boolean }>;

export function createSessionRenewal(
  request: RenewalRequest = (url, init) => fetch(url, init),
): () => Promise<void> {
  let renewedAt: number | undefined;
  let pending = false;

  return async () => {
    if (pending || (renewedAt && Date.now() - renewedAt < SESSION_RENEWAL_INTERVAL_MS)) {
      return;
    }
    pending = true;
    try {
      const response = await request("/api/auth/get-session", {
        cache: "no-store",
        keepalive: true,
      });
      if (response.ok) {
        renewedAt = Date.now();
      }
    } catch {
      return;
    } finally {
      pending = false;
    }
  };
}
