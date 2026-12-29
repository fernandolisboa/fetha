import { describe, expect, it, vi } from "vitest";

import { createShellRefresh, SHELL_STALE_AFTER_MS } from "./shell-refresh";

function setup() {
  let time = 1_000;
  const shell = createShellRefresh(() => time);
  const refresh = vi.fn();
  return {
    shell,
    refresh,
    pass: (ms: number) => {
      time += ms;
    },
    check: () => {
      shell.refreshIfStale(refresh);
    },
  };
}

describe("createShellRefresh", () => {
  it("leaves a shell rendered up to five minutes ago alone", () => {
    const { refresh, pass, check } = setup();
    pass(SHELL_STALE_AFTER_MS);
    check();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes an older shell once, not on every check after it", () => {
    const { refresh, pass, check } = setup();
    pass(SHELL_STALE_AFTER_MS + 1);
    check();
    check();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("counts again from a render that came from elsewhere", () => {
    const { shell, refresh, pass, check } = setup();
    pass(SHELL_STALE_AFTER_MS);
    shell.rendered();
    pass(SHELL_STALE_AFTER_MS);
    check();
    expect(refresh).not.toHaveBeenCalled();
    pass(1);
    check();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
