import { centavosSchema, decimalStringSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { amountText, multipleText, ratioColumnText, ratioText, statementText } from "./display";

const decimal = (value: string) => decimalStringSchema.parse(value);

describe("fundamentals display", () => {
  it("writes the ratios as percentages and the multiple with one decimal", () => {
    expect(ratioText(decimal("0.128571"))).toBe("12,86%");
    expect(ratioText(decimal("-0.05"))).toBe("−5%");
    expect(multipleText(decimal("7.777778"))).toBe("7,8");
  });

  it("writes the screen's ratios with two decimals and leaves the model's text as it was", () => {
    expect(ratioColumnText(decimal("0.18"))).toBe("18,00%");
    expect(ratioColumnText(null)).toBe("—");
    expect(ratioText(decimal("0.18"))).toBe("18%");
  });

  it("writes company-sized amounts compactly", () => {
    expect(amountText(centavosSchema.parse(12_340_000_000_00))).toBe("R$ 12,3 bi");
  });

  it("dashes a figure that is missing", () => {
    expect(ratioText(null)).toBe("—");
    expect(multipleText(null)).toBe("—");
    expect(amountText(null)).toBe("—");
    expect(statementText(null)).toBe("—");
  });

  it("writes the statement as its period end and its form", () => {
    expect(statementText({ periodEnd: "2026-09-30", form: "quarterly" })).toBe("30/09/2026 · ITR");
    expect(statementText({ periodEnd: "2025-12-31", form: "annual" })).toBe("31/12/2025 · DFP");
  });
});
