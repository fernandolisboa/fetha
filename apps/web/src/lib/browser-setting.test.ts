import { afterEach, describe, expect, it, vi } from "vitest";

import { createBrowserSetting } from "./browser-setting";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

function stubStorage(localStorage: Storage) {
  vi.stubGlobal("window", {
    localStorage,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

const blocked = () => {
  throw new Error("blocked");
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createBrowserSetting", () => {
  it("keeps a value under its key, forgets it and tells its subscribers", () => {
    const storage = memoryStorage();
    stubStorage(storage);
    const setting = createBrowserSetting("fetha.test");
    const listener = vi.fn();
    const unsubscribe = setting.subscribe(listener);

    expect(setting.snapshot()).toBe("");
    setting.set("one");
    expect(storage.getItem("fetha.test")).toBe("one");
    expect(setting.snapshot()).toBe("one");
    setting.clear();
    expect(storage.getItem("fetha.test")).toBeNull();
    expect(setting.snapshot()).toBe("");
    unsubscribe();
    setting.set("two");

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("holds the choice for the tab when the browser blocks the store", () => {
    stubStorage({ getItem: blocked, setItem: blocked, removeItem: blocked });
    const setting = createBrowserSetting("fetha.test");

    expect(setting.snapshot()).toBe("");
    setting.set("one");
    expect(setting.snapshot()).toBe("one");
    setting.clear();
    expect(setting.snapshot()).toBe("");
  });

  it("does not let a value it could not remove come back", () => {
    stubStorage({ getItem: () => "old", setItem: blocked, removeItem: blocked });
    const setting = createBrowserSetting("fetha.test");

    setting.clear();

    expect(setting.snapshot()).toBe("");
  });
});
