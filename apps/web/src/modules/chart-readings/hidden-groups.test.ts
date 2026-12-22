import { afterEach, describe, expect, it, vi } from "vitest";

import {
  hiddenGroupsSnapshot,
  parseHiddenGroups,
  serverHiddenGroupsSnapshot,
  setGroupHidden,
  subscribeToHiddenGroups,
} from "./hidden-groups";

function stubStorage(storage: {
  getItem: () => string | null;
  setItem: (...args: string[]) => void;
}) {
  vi.stubGlobal("window", {
    localStorage: storage,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
}

function memoryStorage() {
  let value: string | null = null;
  return {
    getItem: () => value,
    setItem: (...args: string[]) => {
      value = args[1] ?? null;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("hidden chart groups", () => {
  it("shows everything on the server and with a corrupt or unknown value", () => {
    expect(parseHiddenGroups(serverHiddenGroupsSnapshot())).toEqual([]);
    expect(parseHiddenGroups("{not json")).toEqual([]);
    expect(parseHiddenGroups('{"levels":true}')).toEqual([]);
    expect(parseHiddenGroups('["levels","moon",3]')).toEqual(["levels"]);
  });

  it("remembers what is off and tells its subscribers", () => {
    stubStorage(memoryStorage());
    const listener = vi.fn();
    const unsubscribe = subscribeToHiddenGroups(listener);

    setGroupHidden("levels", true);
    setGroupHidden("double", true);
    setGroupHidden("levels", false);
    unsubscribe();

    expect(parseHiddenGroups(hiddenGroupsSnapshot())).toEqual(["double"]);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("still toggles when the browser blocks the store", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    stubStorage({ getItem: blocked, setItem: blocked });

    expect(hiddenGroupsSnapshot()).toBe("");
    setGroupHidden("breakout", true);

    expect(parseHiddenGroups(hiddenGroupsSnapshot())).toEqual(["breakout"]);
  });
});
