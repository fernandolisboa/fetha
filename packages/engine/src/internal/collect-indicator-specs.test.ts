import { describe, expect, it } from "vitest";
import { decimalString } from "../test/support";
import { dedupeIndicatorSpecs, indicatorSpecKey } from "./collect-indicator-specs";

describe("indicatorSpecKey", () => {
  it("keeps the key of the existing kinds", () => {
    expect(indicatorSpecKey({ kind: "sma", length: 20 })).toBe("sma:20");
    expect(indicatorSpecKey({ kind: "iv_rank", lookbackSessions: 252 })).toBe("iv_rank:252");
  });

  it.each(["donchian_high", "donchian_low", "adx"] as const)("keys %s by its length", (kind) => {
    expect(indicatorSpecKey({ kind, length: 14 })).toBe(`${kind}:14`);
  });

  it("keys a Bollinger band by length and deviations in canonical decimal form", () => {
    const key = (deviations: string) =>
      indicatorSpecKey({
        kind: "bollinger_lower",
        length: 20,
        deviations: decimalString(deviations),
      });
    expect(key("2")).toBe("bollinger_lower:20:2");
    expect(key("2.0")).toBe("bollinger_lower:20:2");
    expect(key("2.50")).toBe("bollinger_lower:20:2.5");
    expect(key("0.50")).toBe("bollinger_lower:20:0.5");
  });

  it("deduplicates two spellings of the same Bollinger band and keeps distinct deviations apart", () => {
    const band = (deviations: string) => ({
      kind: "bollinger_upper" as const,
      length: 20,
      deviations: decimalString(deviations),
    });
    expect(dedupeIndicatorSpecs([band("2"), band("2.0"), band("2.5")])).toHaveLength(2);
  });
});
