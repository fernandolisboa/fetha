import { describe, expect, it } from "vitest";

import { formatCNPJ } from "./cnpj";

describe("formatCNPJ", () => {
  it("masks 14 digits as 00.000.000/0001-00", () => {
    expect(formatCNPJ("33000167000101")).toBe("33.000.167/0001-01");
  });

  it("returns a value that is not exactly 14 digits unchanged", () => {
    expect(formatCNPJ("123")).toBe("123");
    expect(formatCNPJ("ABC")).toBe("ABC");
  });
});
