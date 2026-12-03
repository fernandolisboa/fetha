import { describe, expect, it, vi } from "vitest";

import { scheduleQuotaRetry, type QuotaRetryClock } from "./quota-retry";

function fakeClock(startAt: number) {
  let now = startAt;
  const pending: { delay: number; callback: () => void }[] = [];
  const clock: QuotaRetryClock = {
    now: () => now,
    setTimeout: (callback, delay) => {
      pending.push({ delay, callback });
      return pending.length;
    },
    clearTimeout: () => {
      pending.length = 0;
    },
  };
  return {
    clock,
    advanceTo: (at: number) => {
      now = at;
      const due = [...pending];
      pending.length = 0;
      for (const timer of due) timer.callback();
    },
    scheduledDelay: (): number | undefined => pending.at(-1)?.delay,
  };
}

describe("scheduleQuotaRetry", () => {
  it("fires once the retry instant is reached", () => {
    const { clock, advanceTo } = fakeClock(0);
    const onReady = vi.fn();
    scheduleQuotaRetry(1000, onReady, clock);

    advanceTo(1000);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("re-arms itself instead of going silent when the timer fires a hair early", () => {
    const { clock, advanceTo, scheduledDelay } = fakeClock(0);
    const onReady = vi.fn();
    scheduleQuotaRetry(1000, onReady, clock);

    advanceTo(999);
    expect(onReady).not.toHaveBeenCalled();
    expect(scheduledDelay()).toBe(1);

    advanceTo(1000);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("stops rearming once cancelled", () => {
    const { clock, advanceTo } = fakeClock(0);
    const onReady = vi.fn();
    const cancel = scheduleQuotaRetry(1000, onReady, clock);

    cancel();
    advanceTo(1000);
    expect(onReady).not.toHaveBeenCalled();
  });
});
