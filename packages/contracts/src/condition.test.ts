import { describe, expect, expectTypeOf, it } from "vitest";
import {
  comparators,
  conditionDepth,
  conditionKinds,
  conditionDecimals,
  conditionSchema,
  exceedsConditionNodes,
  MAX_CONDITION_DEPTH,
  MAX_CONDITION_NESTING,
  operandSchema,
  priceFields,
  type Condition,
} from "./condition";
import { decimalStringSchema } from "./scalars";

const closeAboveSma20: Condition = {
  kind: "compare",
  left: { kind: "price", field: "close" },
  comparator: ">",
  right: { kind: "indicator", indicator: { kind: "sma", length: 20 } },
};

const rsiOversold: Condition = {
  kind: "compare",
  left: { kind: "indicator", indicator: { kind: "rsi", length: 14 } },
  comparator: "<",
  right: { kind: "constant", value: decimalStringSchema.parse("30") },
};

describe("operandSchema", () => {
  it("accepts indicator, price and constant operands", () => {
    expect(
      operandSchema.safeParse({ kind: "indicator", indicator: { kind: "ema", length: 9 } }).success,
    ).toBe(true);
    for (const field of priceFields) {
      expect(operandSchema.safeParse({ kind: "price", field }).success).toBe(true);
    }
    expect(operandSchema.safeParse({ kind: "constant", value: "50" }).success).toBe(true);
  });

  it("rejects unknown price fields and numeric constants", () => {
    expect(operandSchema.safeParse({ kind: "price", field: "vwap" }).success).toBe(false);
    expect(operandSchema.safeParse({ kind: "constant", value: 50 }).success).toBe(false);
  });
});

describe("conditionSchema", () => {
  it("lists every condition kind and comparator", () => {
    expect(conditionKinds).toEqual(["compare", "and", "or", "not"]);
    expect(comparators).toEqual([">", ">=", "<", "<=", "==", "!="]);
  });

  it("accepts a comparison with every comparator", () => {
    for (const comparator of comparators) {
      expect(conditionSchema.safeParse({ ...closeAboveSma20, comparator }).success).toBe(true);
    }
  });

  it("accepts nested and/or/not trees", () => {
    const tree: Condition = {
      kind: "and",
      conditions: [
        closeAboveSma20,
        { kind: "or", conditions: [rsiOversold, { kind: "not", condition: rsiOversold }] },
      ],
    };
    expect(conditionSchema.parse(tree)).toEqual(tree);
  });

  it("accepts a single-child and/or", () => {
    expect(conditionSchema.safeParse({ kind: "and", conditions: [rsiOversold] }).success).toBe(
      true,
    );
    expect(conditionSchema.safeParse({ kind: "or", conditions: [rsiOversold] }).success).toBe(true);
  });

  it("types and/or children as non-empty tuples, matching the schema's minimum of one", () => {
    expectTypeOf<Extract<Condition, { kind: "and" }>["conditions"]>().toEqualTypeOf<
      [Condition, ...Condition[]]
    >();
    expectTypeOf<Extract<Condition, { kind: "or" }>["conditions"]>().toEqualTypeOf<
      [Condition, ...Condition[]]
    >();
  });

  it("accepts iv_rank in a comparison", () => {
    const ivRankHigh: Condition = {
      kind: "compare",
      left: { kind: "indicator", indicator: { kind: "iv_rank", lookbackSessions: 252 } },
      comparator: ">",
      right: { kind: "constant", value: decimalStringSchema.parse("50") },
    };
    expect(conditionSchema.safeParse(ivRankHigh).success).toBe(true);
  });

  it("rejects empty and/or, unknown kinds and comparators", () => {
    expect(conditionSchema.safeParse({ kind: "and", conditions: [] }).success).toBe(false);
    expect(conditionSchema.safeParse({ kind: "or", conditions: [] }).success).toBe(false);
    expect(conditionSchema.safeParse({ kind: "xor", conditions: [rsiOversold] }).success).toBe(
      false,
    );
    expect(conditionSchema.safeParse({ ...closeAboveSma20, comparator: "crosses" }).success).toBe(
      false,
    );
  });

  it("rejects a malformed nested condition", () => {
    const tree = {
      kind: "not",
      condition: { kind: "compare", left: { kind: "price", field: "close" } },
    };
    expect(conditionSchema.safeParse(tree).success).toBe(false);
  });

  it("rejects free-form expressions", () => {
    expect(conditionSchema.safeParse("close > sma(20)").success).toBe(false);
  });

  it("accepts a condition tree at the maximum depth and rejects one level deeper", () => {
    let tree: Condition = closeAboveSma20;
    for (let depth = 1; depth < MAX_CONDITION_DEPTH; depth += 1) {
      tree = { kind: "not", condition: tree };
    }
    expect(conditionDepth(tree)).toBe(MAX_CONDITION_DEPTH);
    expect(conditionSchema.safeParse(tree).success).toBe(true);

    const tooDeep: Condition = { kind: "not", condition: tree };
    expect(conditionDepth(tooDeep)).toBe(MAX_CONDITION_DEPTH + 1);
    expect(conditionSchema.safeParse(tooDeep).success).toBe(false);
  });
});

describe("conditionSchema nesting guard", () => {
  function notChain(levels: number): unknown {
    let tree: unknown = closeAboveSma20;
    for (let level = 0; level < levels; level += 1) {
      tree = { kind: "not", condition: tree };
    }
    return tree;
  }

  it("refuses a not chain thousands of levels deep as a typed failure instead of overflowing the stack", () => {
    const parsed = conditionSchema.safeParse(notChain(20_000));
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBe(
      `condition must nest at most ${String(MAX_CONDITION_NESTING)} levels of JSON and hold at most 100000 objects and arrays`,
    );
  });

  it("never refuses a condition at the maximum depth built from the deepest nodes", () => {
    let tree: Condition = {
      kind: "compare",
      left: {
        kind: "indicator",
        indicator: {
          kind: "bollinger_upper",
          length: 20,
          deviations: decimalStringSchema.parse("2"),
        },
      },
      comparator: ">",
      right: { kind: "constant", value: decimalStringSchema.parse("1") },
    };
    for (let depth = 1; depth < MAX_CONDITION_DEPTH; depth += 1) {
      tree = { kind: depth % 2 === 0 ? "and" : "or", conditions: [rsiOversold, tree] };
    }
    expect(conditionDepth(tree)).toBe(MAX_CONDITION_DEPTH);
    expect(conditionSchema.safeParse(tree).success).toBe(true);
  });

  it("refuses non-condition JSON nested past the cap without walking it recursively", () => {
    let deep: unknown = 1;
    for (let level = 0; level < MAX_CONDITION_NESTING; level += 1) deep = [deep];
    expect(
      conditionSchema.safeParse({ ...closeAboveSma20, left: deep }).error?.issues[0]?.message,
    ).toMatch(/levels of JSON/);
  });
});

describe("conditionSchema size guard", () => {
  // What a React Flight body with `$<id>` references decodes to: every child slot is the same
  // object, so a few kilobytes on the wire become 100^4 = 10^8 logical leaves.
  function aliasedTree(width: number, levels: number): unknown {
    let node: unknown = rsiOversold;
    for (let level = 0; level < levels; level += 1) {
      node = { kind: "or", conditions: Array.from({ length: width }, () => node) };
    }
    return node;
  }

  it("refuses a tree of shared references quickly, before any recursive walk", () => {
    const started = Date.now();
    const parsed = conditionSchema.safeParse(aliasedTree(100, 4));
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toMatch(/at most 100000 objects and arrays/);
  });

  it("still reads one `or` of a thousand compares", () => {
    expect(conditionSchema.safeParse(aliasedTree(1_000, 1)).success).toBe(true);
  });
});

describe("exceedsConditionNodes", () => {
  function orOf(compares: number): Condition {
    return {
      kind: "or",
      conditions: [rsiOversold, ...Array.from({ length: compares - 1 }, () => rsiOversold)],
    };
  }

  it("counts every node across the trees it is given and stops past the cap", () => {
    expect(exceedsConditionNodes([orOf(9)], 10)).toBe(false);
    expect(exceedsConditionNodes([orOf(10)], 10)).toBe(true);
    expect(exceedsConditionNodes([orOf(4), { kind: "not", condition: orOf(3) }], 10)).toBe(false);
    expect(exceedsConditionNodes([orOf(4), { kind: "not", condition: orOf(4) }], 10)).toBe(true);
  });
});

describe("very wide condition trees", () => {
  it("are counted and measured without spreading their children onto the stack", () => {
    const wide: Condition = {
      kind: "or",
      conditions: [rsiOversold, ...Array.from({ length: 300_000 }, () => rsiOversold)],
    };
    expect(exceedsConditionNodes([wide], 200)).toBe(true);
    expect(conditionDepth(wide)).toBe(2);
  });
});

describe("conditionDecimals", () => {
  it("collects constants and Bollinger deviations from every branch", () => {
    const tree: Condition = {
      kind: "and",
      conditions: [
        { kind: "not", condition: rsiOversold },
        {
          kind: "compare",
          left: {
            kind: "indicator",
            indicator: {
              kind: "bollinger_lower",
              length: 20,
              deviations: decimalStringSchema.parse("2.5"),
            },
          },
          comparator: "<",
          right: { kind: "price", field: "close" },
        },
      ],
    };
    expect(conditionDecimals(tree)).toEqual(["30", "2.5"]);
  });
});
