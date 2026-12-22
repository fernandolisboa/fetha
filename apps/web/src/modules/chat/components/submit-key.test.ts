import { describe, expect, it } from "vitest";

import { isSubmitKey } from "./submit-key";

describe("isSubmitKey", () => {
  it("submits on Enter alone", () => {
    expect(isSubmitKey({ key: "Enter", shiftKey: false, isComposing: false })).toBe(true);
  });

  it.each([
    ["Shift+Enter, which starts a new line", { key: "Enter", shiftKey: true, isComposing: false }],
    ["Enter that ends an IME composition", { key: "Enter", shiftKey: false, isComposing: true }],
    ["any other key", { key: "a", shiftKey: false, isComposing: false }],
  ])("ignores %s", (_name, event) => {
    expect(isSubmitKey(event)).toBe(false);
  });
});
