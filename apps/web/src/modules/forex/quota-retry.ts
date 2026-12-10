// The quota's retry timer (docs/adr/0090 section 4, the resumed loop): a plain `setTimeout` keyed
// only to `retryAt` would fire once and, on an early tick (the delay-elapsed check in
// `recommendationsFlow` left the state untouched because the firing was a hair early), never
// re-arm, since nothing else would change to make the effect that scheduled it run again. This
// re-checks on every firing and reschedules the remainder itself, so the loop always resumes.
export interface QuotaRetryClock {
  now: () => number;
  setTimeout: (callback: () => void, delay: number) => number;
  clearTimeout: (id: number) => void;
}

const realClock: QuotaRetryClock = {
  now: () => Date.now(),
  setTimeout: (callback, delay) => setTimeout(callback, delay) as unknown as number,
  clearTimeout: (id) => {
    clearTimeout(id);
  },
};

export function scheduleQuotaRetry(
  retryAt: number,
  onReady: () => void,
  clock: QuotaRetryClock = realClock,
): () => void {
  let id: number;
  const arm = () => {
    const delay = Math.max(0, retryAt - clock.now());
    id = clock.setTimeout(() => {
      if (clock.now() < retryAt) {
        arm();
        return;
      }
      onReady();
    }, delay);
  };
  arm();
  return () => {
    clock.clearTimeout(id);
  };
}
