import { describe, expect, it } from "vitest";
import { decimalStringSchema } from "@fetha/contracts";

import { indicatorSpecKey } from "./match";

describe("indicatorSpecKey", () => {
  it("keys the length indicators by kind and length", () => {
    expect(indicatorSpecKey({ kind: "sma", length: 20 })).toBe("sma:20");
    expect(indicatorSpecKey({ kind: "adx", length: 14 })).toBe("adx:14");
    expect(indicatorSpecKey({ kind: "donchian_high", length: 20 })).toBe("donchian_high:20");
    expect(indicatorSpecKey({ kind: "iv_rank", lookbackSessions: 252 })).toBe("iv_rank:252");
  });

  it("keys a Bollinger band by its deviations in canonical decimal form", () => {
    const key = (deviations: string) =>
      indicatorSpecKey({
        kind: "bollinger_lower",
        length: 20,
        deviations: decimalStringSchema.parse(deviations),
      });
    expect(key("2")).toBe("bollinger_lower:20:2");
    expect(key("2.0")).toBe("bollinger_lower:20:2");
    expect(key("2.50")).toBe("bollinger_lower:20:2.5");
  });
});
