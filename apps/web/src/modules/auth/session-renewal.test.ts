import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createSessionRenewal,
  SESSION_RENEWAL_INTERVAL_MS,
  SESSION_RENEWAL_RETRY_MS,
  type RenewalRequest,
} from "./session-renewal";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

function later(ms: number): void {
  vi.setSystemTime(Date.now() + ms);
}

describe("createSessionRenewal", () => {
  it("asks the auth route, uncached and surviving the page", async () => {
    const request = vi.fn<RenewalRequest>(() => Promise.resolve({ ok: true }));

    await createSessionRenewal(request)();

    expect(request).toHaveBeenCalledWith("/api/auth/get-session", {
      cache: "no-store",
      keepalive: true,
    });
  });

  it("asks at most once an hour", async () => {
    const request = vi.fn<RenewalRequest>(() => Promise.resolve({ ok: true }));
    const renew = createSessionRenewal(request);

    await renew();
    later(SESSION_RENEWAL_INTERVAL_MS - 1);
    await renew();
    expect(request).toHaveBeenCalledTimes(1);

    later(1);
    await renew();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a refused answer", () => Promise.resolve({ ok: false })],
    ["a network error", () => Promise.reject(new TypeError("offline"))],
  ])("waits a minute to try again after %s", async (_label, answer) => {
    const request = vi.fn<RenewalRequest>(answer);
    const renew = createSessionRenewal(request);

    await renew();
    later(SESSION_RENEWAL_RETRY_MS - 1);
    await renew();
    expect(request).toHaveBeenCalledTimes(1);

    later(1);
    await renew();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("does not ask twice while one request is in flight", async () => {
    const request = vi.fn<RenewalRequest>(() => Promise.resolve({ ok: true }));
    const renew = createSessionRenewal(request);

    await Promise.all([renew(), renew()]);

    expect(request).toHaveBeenCalledTimes(1);
  });
});
