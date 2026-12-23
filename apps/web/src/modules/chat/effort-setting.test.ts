import { afterEach, describe, expect, it, vi } from "vitest";

import { effortSnapshot, setEffort } from "./effort-setting";

function stubStorage(stored: string | null) {
  let value = stored;
  vi.stubGlobal("window", {
    localStorage: {
      getItem: () => value,
      setItem: (_key: string, next: string) => {
        value = next;
      },
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the effort choice", () => {
  it.each([null, "max", "xhigh", "{}"])("reads %s as medium", (stored) => {
    stubStorage(stored);
    expect(effortSnapshot()).toBe("medium");
  });

  it("remembers the level chosen", () => {
    stubStorage(null);
    setEffort("high");
    expect(effortSnapshot()).toBe("high");
  });
});
