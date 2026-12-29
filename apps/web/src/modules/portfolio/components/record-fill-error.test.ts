import { describe, expect, it } from "vitest";

import { errorAfterDefaults } from "./record-fill-error";

describe("errorAfterDefaults", () => {
  it("shows the quantity error when the defaults refuse the quantity", () => {
    expect(errorAfterDefaults(null, true, "quantity")).toBe("quantity");
  });

  it("clears the quantity error on any other answer", () => {
    expect(errorAfterDefaults("quantity", false, "quantity")).toBeNull();
  });

  it("keeps an unrelated error", () => {
    expect(errorAfterDefaults("other", false, "quantity")).toBe("other");
  });
});
