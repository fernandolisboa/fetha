import { describe, expect, it } from "vitest";

import { formatQuantity, parseQuantity } from "./quantity";

describe("formatQuantity", () => {
  it("adds the pt-BR thousands separator", () => {
    expect(formatQuantity(1100)).toBe("1.100");
  });

  it("leaves a number under a thousand unchanged", () => {
    expect(formatQuantity(300)).toBe("300");
  });

  it("separates millions with another dot", () => {
    expect(formatQuantity(1_234_567)).toBe("1.234.567");
  });

  it("formats zero plainly", () => {
    expect(formatQuantity(0)).toBe("0");
  });
});

describe("parseQuantity", () => {
  it("reads a thousands dot as a thousand, never as a decimal point", () => {
    expect(parseQuantity("1.000")).toBe(1000);
    expect(parseQuantity(" 200 ")).toBe(200);
  });

  it.each(["", "1,5", "1.5", "10.0", "-3", "1e3"])("refuses %j", (raw) => {
    expect(parseQuantity(raw)).toBeNaN();
  });
});
