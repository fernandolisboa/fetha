import { describe, expect, it } from "vitest";
import { MAX_CONDITION_NODES } from "./condition";
import {
  MAX_STRATEGY_DECIMAL_LENGTH,
  strategyDefinitionInputSchema,
  strategyDefinitionSchema,
} from "./strategy-definition";

const strategy = {
  name: "Trava de alta on pullback",
  timeframe: "D1",
  entry: {
    kind: "and",
    conditions: [
      {
        kind: "compare",
        left: { kind: "price", field: "close" },
        comparator: ">",
        right: { kind: "indicator", indicator: { kind: "sma", length: 50 } },
      },
      {
        kind: "compare",
        left: { kind: "indicator", indicator: { kind: "rsi", length: 14 } },
        comparator: "<",
        right: { kind: "constant", value: "40" },
      },
    ],
  },
  structureId: "bull-call-spread",
  strikes: [
    { kind: "moneyness", percent: "0" },
    { kind: "moneyness", percent: "0.05" },
  ],
  expiry: { kind: "business_days", min: 20, max: 45 },
  sizing: { kind: "fixed_risk", fraction: "0.01" },
  exit: [
    { kind: "profit_target", fractionOfPremium: "0.5" },
    { kind: "days_before_expiry", businessDays: 3 },
  ],
  adjustments: [],
};

const stockOnly = {
  name: "Trend following on stock",
  timeframe: "D1",
  entry: strategy.entry,
  structureId: "stock",
  strikes: [],
  sizing: { kind: "fixed_fractional", fraction: "0.10" },
  exit: [
    {
      kind: "condition",
      condition: {
        kind: "compare",
        left: { kind: "price", field: "close" },
        comparator: "<",
        right: { kind: "indicator", indicator: { kind: "sma", length: 50 } },
      },
    },
  ],
  adjustments: [],
};

const roll = {
  kind: "roll",
  when: { kind: "days_before_expiry", businessDays: 5 },
  expiry: { kind: "business_days", min: 20, max: 45 },
  strikes: [{ kind: "delta", target: "0.30" }],
};

describe("strategyDefinitionSchema", () => {
  it("refuses 240m on a B3 definition", () => {
    const parsed = strategyDefinitionSchema.safeParse({ ...stockOnly, timeframe: "240m" });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(["timeframe"]);
  });

  // docs/adr/0089 section 1, "Refusal in both directions": a forex field or
  // exit kind on a B3 definition fails here, since the B3 schema is a
  // strict object with its own exit-rule union.
  it("refuses instrument: fx_pair on a B3 definition", () => {
    const parsed = strategyDefinitionSchema.safeParse({ ...stockOnly, instrument: "fx_pair" });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["instrument"],
    });
  });

  it("refuses a long side on a B3 definition", () => {
    const parsed = strategyDefinitionSchema.safeParse({
      ...stockOnly,
      long: { entry: stockOnly.entry, exit: [] },
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["long"] });
  });

  it("refuses a short side on a B3 definition", () => {
    const parsed = strategyDefinitionSchema.safeParse({
      ...stockOnly,
      short: { entry: stockOnly.entry, exit: [] },
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["short"] });
  });

  it("refuses a forex exit kind in a B3 definition's exit", () => {
    const stop = strategyDefinitionSchema.safeParse({
      ...stockOnly,
      exit: [{ kind: "stop", level: { kind: "pips", pips: "50" } }],
    });
    expect(stop.success).toBe(false);
    expect(stop.error?.issues[0]?.path).toEqual(["exit", 0, "kind"]);

    const oppositeSignal = strategyDefinitionSchema.safeParse({
      ...stockOnly,
      exit: [{ kind: "opposite_signal" }],
    });
    expect(oppositeSignal.success).toBe(false);
    expect(oppositeSignal.error?.issues[0]?.path).toEqual(["exit", 0, "kind"]);
  });

  it("accepts a complete daily options strategy", () => {
    expect(strategyDefinitionSchema.parse(strategy)).toEqual(strategy);
  });

  it("accepts a stock-only strategy without strikes, expiry, expiry-based exits or rolls", () => {
    expect(strategyDefinitionSchema.parse(stockOnly)).toEqual(stockOnly);
  });

  it("cannot reject expiry-based exits or rolls on a stock-only strategy: the engine does, as invalid_input against the structure (ADR-0013)", () => {
    expect(
      strategyDefinitionSchema.safeParse({
        ...stockOnly,
        exit: [{ kind: "days_before_expiry", businessDays: 3 }],
      }).success,
    ).toBe(true);
    expect(strategyDefinitionSchema.safeParse({ ...stockOnly, adjustments: [roll] }).success).toBe(
      true,
    );
  });

  it("accepts every timeframe and a roll adjustment", () => {
    for (const timeframe of ["15m", "30m", "60m", "D1"]) {
      expect(strategyDefinitionSchema.safeParse({ ...strategy, timeframe }).success).toBe(true);
    }
    expect(strategyDefinitionSchema.safeParse({ ...strategy, adjustments: [roll] }).success).toBe(
      true,
    );
  });

  it("rejects strikes without an expiry", () => {
    const withoutExpiry = Object.fromEntries(
      Object.entries(strategy).filter(([key]) => key !== "expiry"),
    );
    expect(strategyDefinitionSchema.safeParse(withoutExpiry).success).toBe(false);
  });

  it("rejects a strategy without an entry condition or a structure", () => {
    const withoutEntry = Object.fromEntries(
      Object.entries(strategy).filter(([key]) => key !== "entry"),
    );
    expect(strategyDefinitionSchema.safeParse(withoutEntry).success).toBe(false);
    expect(strategyDefinitionSchema.safeParse({ ...strategy, structureId: "" }).success).toBe(
      false,
    );
  });

  it("rejects code, unknown keys and unknown timeframes", () => {
    expect(
      strategyDefinitionSchema.safeParse({ ...strategy, entry: "close > sma(50)" }).success,
    ).toBe(false);
    expect(
      strategyDefinitionSchema.safeParse({ ...strategy, onEntry: "function() {}" }).success,
    ).toBe(false);
    expect(strategyDefinitionSchema.safeParse({ ...strategy, timeframe: "5m" }).success).toBe(
      false,
    );
  });
});

describe("strategyDefinitionInputSchema", () => {
  function withEntryIndicator(indicator: unknown) {
    return {
      ...stockOnly,
      entry: {
        kind: "not",
        condition: {
          kind: "compare",
          left: { kind: "price", field: "close" },
          comparator: ">",
          right: { kind: "indicator", indicator },
        },
      },
    };
  }

  function withExitIndicator(indicator: unknown) {
    return {
      ...stockOnly,
      exit: [
        {
          kind: "condition",
          condition: {
            kind: "or",
            conditions: [
              {
                kind: "compare",
                left: { kind: "indicator", indicator },
                comparator: "<",
                right: { kind: "constant", value: "30" },
              },
            ],
          },
        },
      ],
    };
  }

  it("accepts indicator parameters at their bounds", () => {
    expect(
      strategyDefinitionInputSchema.safeParse(withEntryIndicator({ kind: "ema", length: 500 }))
        .success,
    ).toBe(true);
    expect(
      strategyDefinitionInputSchema.safeParse(
        withExitIndicator({ kind: "iv_rank", lookbackSessions: 1260 }),
      ).success,
    ).toBe(true);
  });

  it.each(["sma", "ema", "rsi", "atr"] as const)(
    "rejects a %s length above 500 in the entry or an exit condition",
    (kind) => {
      expect(
        strategyDefinitionInputSchema.safeParse(withEntryIndicator({ kind, length: 501 })).success,
      ).toBe(false);
      expect(
        strategyDefinitionInputSchema.safeParse(withExitIndicator({ kind, length: 501 })).success,
      ).toBe(false);
    },
  );

  it("rejects an indicator above its bound in a roll adjustment's trigger", () => {
    const overBound = {
      ...strategy,
      adjustments: [
        {
          ...roll,
          when: {
            kind: "condition",
            condition: {
              kind: "compare",
              left: { kind: "indicator", indicator: { kind: "rsi", length: 501 } },
              comparator: "<",
              right: { kind: "constant", value: "30" },
            },
          },
        },
      ],
    };
    expect(strategyDefinitionSchema.safeParse(overBound).success).toBe(true);
    expect(strategyDefinitionInputSchema.safeParse(overBound).success).toBe(false);
  });

  it("rejects an iv_rank lookback above 1260 sessions", () => {
    expect(
      strategyDefinitionInputSchema.safeParse(
        withEntryIndicator({ kind: "iv_rank", lookbackSessions: 1261 }),
      ).success,
    ).toBe(false);
  });

  it("keeps the stored-definition schema readable above the bounds", () => {
    const stored = withExitIndicator({ kind: "rsi", length: 100_000 });
    expect(strategyDefinitionSchema.safeParse(stored).success).toBe(true);
    expect(strategyDefinitionInputSchema.safeParse(stored).success).toBe(false);
  });

  it("still enforces the stored-definition rules", () => {
    expect(
      strategyDefinitionInputSchema.safeParse({ ...strategy, expiry: undefined }).success,
    ).toBe(false);
  });
});

describe("strategyDefinitionInputSchema size caps", () => {
  const rsiBelow = (value: string) => ({
    kind: "compare",
    left: { kind: "indicator", indicator: { kind: "rsi", length: 14 } },
    comparator: "<",
    right: { kind: "constant", value },
  });

  function longDecimal(length: number): string {
    return `0.${"1".repeat(length - 2)}`;
  }

  // Every slot a B3 definition carries a decimal string in.
  const decimalSlots: [string, (value: string) => unknown][] = [
    ["an entry constant", (value) => ({ ...stockOnly, entry: rsiBelow(value) })],
    [
      "a Bollinger deviation",
      (value) => ({
        ...stockOnly,
        entry: {
          kind: "compare",
          left: { kind: "price", field: "close" },
          comparator: ">",
          right: {
            kind: "indicator",
            indicator: { kind: "bollinger_upper", length: 20, deviations: `1${value.slice(1)}` },
          },
        },
      }),
    ],
    [
      "the sizing fraction",
      (value) => ({ ...stockOnly, sizing: { kind: "fixed_risk", fraction: value } }),
    ],
    ["a strike", (value) => ({ ...strategy, strikes: [{ kind: "moneyness", percent: value }] })],
    [
      "a profit target",
      (value) => ({ ...strategy, exit: [{ kind: "profit_target", fractionOfPremium: value }] }),
    ],
    [
      "a stop loss",
      (value) => ({ ...strategy, exit: [{ kind: "stop_loss", multipleOfMaxLoss: value }] }),
    ],
    [
      "an exit condition",
      (value) => ({ ...stockOnly, exit: [{ kind: "condition", condition: rsiBelow(value) }] }),
    ],
    [
      "a roll trigger",
      (value) => ({
        ...strategy,
        adjustments: [{ ...roll, when: { kind: "profit_target", fractionOfPremium: value } }],
      }),
    ],
    [
      "a roll strike",
      (value) => ({
        ...strategy,
        adjustments: [{ ...roll, strikes: [{ kind: "delta", target: value }] }],
      }),
    ],
  ];

  it.each(decimalSlots)(
    "accepts a 32-character decimal in %s, refuses a 33-character one, and still reads it as stored",
    (_slot, build) => {
      expect(MAX_STRATEGY_DECIMAL_LENGTH).toBe(32);
      expect(strategyDefinitionInputSchema.safeParse(build(longDecimal(32))).success).toBe(true);
      const tooLong = build(longDecimal(33));
      const parsed = strategyDefinitionInputSchema.safeParse(tooLong);
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toBe("decimal values must be at most 32 characters");
      expect(strategyDefinitionSchema.safeParse(tooLong).success).toBe(true);
    },
  );

  describe("condition nodes, counted across the entry, every condition exit and every roll trigger", () => {
    // An `or` of n compares is n + 1 nodes.
    const orOf = (compares: number) => ({
      kind: "or",
      conditions: Array.from({ length: compares }, () => rsiBelow("30")),
    });
    const spread = (total: number) => ({
      ...strategy,
      entry: orOf(total - 101),
      exit: [{ kind: "condition", condition: orOf(49) }],
      adjustments: [{ ...roll, when: { kind: "condition", condition: orOf(49) } }],
    });

    it(`admits ${String(MAX_CONDITION_NODES)} nodes`, () => {
      expect(MAX_CONDITION_NODES).toBe(200);
      expect(strategyDefinitionInputSchema.safeParse(spread(200)).success).toBe(true);
    });

    it("refuses one node more at the write edge, and still reads it", () => {
      const parsed = strategyDefinitionInputSchema.safeParse(spread(201));
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toBe("a strategy holds at most 200 condition nodes");
      expect(strategyDefinitionSchema.safeParse(spread(201)).success).toBe(true);
    });
  });

  it("refuses a not chain thousands of levels deep as a typed failure instead of overflowing the stack", () => {
    let entry: unknown = rsiBelow("30");
    for (let level = 0; level < 20_000; level += 1) entry = { kind: "not", condition: entry };
    expect(() => strategyDefinitionInputSchema.safeParse({ ...stockOnly, entry })).not.toThrow();
    expect(strategyDefinitionInputSchema.safeParse({ ...stockOnly, entry }).success).toBe(false);
  });
});
