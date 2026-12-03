import { describe, expect, it } from "vitest";
import {
  indicatorKinds,
  indicatorSpecKey,
  indicatorSpecSchema,
  isWithinIndicatorBounds,
  MAX_INDICATOR_LENGTH,
} from "./indicator-spec";

describe("indicatorSpecSchema", () => {
  it("lists every indicator kind exactly once", () => {
    expect(indicatorKinds).toEqual([
      "sma",
      "ema",
      "rsi",
      "atr",
      "iv_rank",
      "donchian_high",
      "donchian_low",
      "bollinger_upper",
      "bollinger_lower",
      "adx",
    ]);
  });

  it.each(["sma", "ema", "rsi", "atr"] as const)("accepts %s with a length", (kind) => {
    expect(indicatorSpecSchema.parse({ kind, length: 20 })).toEqual({ kind, length: 20 });
  });

  it("accepts iv_rank with lookbackSessions", () => {
    expect(indicatorSpecSchema.parse({ kind: "iv_rank", lookbackSessions: 252 })).toEqual({
      kind: "iv_rank",
      lookbackSessions: 252,
    });
  });

  it("parses every listed kind with its own parameter", () => {
    for (const kind of indicatorKinds) {
      const sample =
        kind === "iv_rank"
          ? { kind, lookbackSessions: 20 }
          : kind === "bollinger_upper" || kind === "bollinger_lower"
            ? { kind, length: 20, deviations: "2" }
            : { kind, length: 14 };
      expect(indicatorSpecSchema.safeParse(sample).success).toBe(true);
    }
  });

  it("rejects an unknown kind", () => {
    expect(indicatorSpecSchema.safeParse({ kind: "macd", length: 12 }).success).toBe(false);
  });

  it("rejects length below one or non-integer", () => {
    expect(indicatorSpecSchema.safeParse({ kind: "sma", length: 0 }).success).toBe(false);
    expect(indicatorSpecSchema.safeParse({ kind: "sma", length: 2.5 }).success).toBe(false);
  });

  it("rejects iv_rank with fewer than two sessions or with a length", () => {
    expect(indicatorSpecSchema.safeParse({ kind: "iv_rank", lookbackSessions: 1 }).success).toBe(
      false,
    );
    expect(indicatorSpecSchema.safeParse({ kind: "iv_rank", length: 20 }).success).toBe(false);
  });

  it("rejects unknown keys", () => {
    expect(
      indicatorSpecSchema.safeParse({ kind: "sma", length: 20, source: "close" }).success,
    ).toBe(false);
  });

  it.each(["donchian_high", "donchian_low", "adx"] as const)("accepts %s with a length", (kind) => {
    expect(indicatorSpecSchema.parse({ kind, length: 20 })).toEqual({ kind, length: 20 });
    expect(indicatorSpecSchema.safeParse({ kind, length: 0 }).success).toBe(false);
  });

  it.each(["bollinger_upper", "bollinger_lower"] as const)(
    "accepts %s with a length of at least two and a positive deviations",
    (kind) => {
      const spec = { kind, length: 20, deviations: "2.5" };
      expect(indicatorSpecSchema.parse(spec)).toEqual(spec);
      expect(indicatorSpecSchema.safeParse({ ...spec, length: 1 }).success).toBe(false);
      expect(indicatorSpecSchema.safeParse({ ...spec, deviations: "0" }).success).toBe(false);
      expect(indicatorSpecSchema.safeParse({ ...spec, deviations: "-1" }).success).toBe(false);
      expect(indicatorSpecSchema.safeParse({ kind, length: 20 }).success).toBe(false);
      expect(indicatorSpecSchema.safeParse({ ...spec, deviations: 2 }).success).toBe(false);
    },
  );

  it("rejects deviations on a kind that has none", () => {
    expect(
      indicatorSpecSchema.safeParse({ kind: "adx", length: 14, deviations: "2" }).success,
    ).toBe(false);
  });
});

describe("isWithinIndicatorBounds", () => {
  it.each(["donchian_high", "donchian_low", "adx"] as const)("caps the length of %s", (kind) => {
    expect(isWithinIndicatorBounds({ kind, length: MAX_INDICATOR_LENGTH })).toBe(true);
    expect(isWithinIndicatorBounds({ kind, length: MAX_INDICATOR_LENGTH + 1 })).toBe(false);
  });

  it.each(["bollinger_upper", "bollinger_lower"] as const)(
    "caps the length and deviations of %s",
    (kind) => {
      const spec = (length: number, deviations: string) =>
        indicatorSpecSchema.parse({ kind, length, deviations });
      expect(isWithinIndicatorBounds(spec(MAX_INDICATOR_LENGTH, "5"))).toBe(true);
      expect(isWithinIndicatorBounds(spec(MAX_INDICATOR_LENGTH + 1, "5"))).toBe(false);
      expect(isWithinIndicatorBounds(spec(20, "5.01"))).toBe(false);
    },
  );
});

describe("isWithinIndicatorBounds on the Bollinger cap", () => {
  const within = (deviations: string) =>
    isWithinIndicatorBounds(
      indicatorSpecSchema.parse({ kind: "bollinger_upper", length: 20, deviations }),
    );

  it.each(["5", "5.0", "4.999", "0.5"])("accepts %s", (deviations) => {
    expect(within(deviations)).toBe(true);
  });

  it.each(["5.000000000000000001", "5.1", "10", "100"])("rejects %s", (deviations) => {
    expect(within(deviations)).toBe(false);
  });
});

describe("indicatorSpecKey", () => {
  it("keys each kind by its parameters", () => {
    expect(indicatorSpecKey({ kind: "sma", length: 20 })).toBe("sma:20");
    expect(indicatorSpecKey({ kind: "ema", length: 9 })).toBe("ema:9");
    expect(indicatorSpecKey({ kind: "rsi", length: 14 })).toBe("rsi:14");
    expect(indicatorSpecKey({ kind: "atr", length: 14 })).toBe("atr:14");
    expect(indicatorSpecKey({ kind: "adx", length: 14 })).toBe("adx:14");
    expect(indicatorSpecKey({ kind: "donchian_high", length: 20 })).toBe("donchian_high:20");
    expect(indicatorSpecKey({ kind: "donchian_low", length: 20 })).toBe("donchian_low:20");
    expect(indicatorSpecKey({ kind: "iv_rank", lookbackSessions: 252 })).toBe("iv_rank:252");
    expect(
      indicatorSpecKey(
        indicatorSpecSchema.parse({ kind: "bollinger_upper", length: 20, deviations: "2" }),
      ),
    ).toBe("bollinger_upper:20:2");
  });

  const band = (deviations: string) =>
    indicatorSpecKey(
      indicatorSpecSchema.parse({ kind: "bollinger_lower", length: 20, deviations }),
    );

  it("gives the three spellings of two the same key", () => {
    expect(band("2.0")).toBe(band("2"));
    expect(band("2.00")).toBe(band("2"));
  });

  it("strips trailing zeros of the fraction only", () => {
    expect(band("2.50")).toBe("bollinger_lower:20:2.5");
    expect(band("2.5")).toBe(band("2.50"));
    expect(band("10.0")).toBe("bollinger_lower:20:10");
    expect(band("2")).not.toBe(band("2.5"));
  });
});
