export const SHELL_STALE_AFTER_MS = 5 * 60 * 1000;

export interface ShellRefresh {
  rendered: () => void;
  refreshIfStale: (refresh: () => void) => void;
}

export function createShellRefresh(now: () => number = () => Date.now()): ShellRefresh {
  let renderedAt = now();

  return {
    rendered() {
      renderedAt = now();
    },
    refreshIfStale(refresh) {
      if (now() - renderedAt <= SHELL_STALE_AFTER_MS) {
        return;
      }
      renderedAt = now();
      refresh();
    },
  };
}
