import { describe, expect, it } from "vitest";
import type {
  Condition,
  ForexExitRule,
  ForexSideRules,
  ForexStrategyDefinition,
  IndicatorSpec,
} from "@fetha/contracts";
import { closeAbove } from "../../test/forex-support";
import { decimalString } from "../../test/support";
import { forexDefinitionError, MAX_FOREX_CONDITION_NODES } from "./forex-definition";

const closeAboveOne: Condition = closeAbove("1");
const pipsStop: ForexExitRule = {
  kind: "stop",
  level: { kind: "pips", pips: decimalString("50") },
};
const pipsTarget: ForexExitRule = {
  kind: "target",
  level: { kind: "pips", pips: decimalString("50") },
};
const levelOn = (role: "stop" | "target", indicator: IndicatorSpec): ForexExitRule => ({
  kind: role,
  level: { kind: "indicator", indicator },
});
const side = (...exit: ForexExitRule[]): ForexSideRules => ({ entry: closeAboveOne, exit });

function definition(
  sides: { long?: ForexSideRules; short?: ForexSideRules },
  timeframe: string = "D1",
): ForexStrategyDefinition {
  return {
    instrument: "fx_pair",
    name: "test",
    timeframe: timeframe as ForexStrategyDefinition["timeframe"],
    ...sides,
    sizing: { kind: "fixed_risk", fraction: decimalString("0.01") },
  };
}

const PATH = "config.strategy.definition";

describe("forexDefinitionError: the coherence contracts' superRefine checks (ADR-0089 section 1)", () => {
  it("accepts a coherent definition with both sides and every exit kind once", () => {
    const full = side(
      pipsStop,
      pipsTarget,
      { kind: "time", bars: 500 },
      { kind: "opposite_signal" },
      { kind: "condition", condition: closeAboveOne },
      levelOn("stop", { kind: "sma", length: 5 }),
    );
    expect(
      forexDefinitionError(
        definition({
          long: { ...full, exit: full.exit.slice(0, 5) },
          short: side(levelOn("stop", { kind: "donchian_high", length: 5 })),
        }),
      ),
    ).toBeNull();
  });

  it.each([
    {
      name: "a definition with neither side",
      value: definition({}),
      path: PATH,
      message: "a forex strategy needs at least one of long or short",
    },
    {
      name: "a side with no stop",
      value: definition({ long: side(pipsTarget) }),
      path: `${PATH}.long.exit`,
      message: "long requires exactly one stop",
    },
    {
      name: "a side with two stops",
      value: definition({ short: side(pipsStop, pipsStop) }),
      path: `${PATH}.short.exit`,
      message: "short requires exactly one stop",
    },
    {
      name: "a side with two targets",
      value: definition({ long: side(pipsStop, pipsTarget, pipsTarget) }),
      path: `${PATH}.long.exit`,
      message: "long allows at most one target rule",
    },
    {
      name: "a side with two time exits",
      value: definition({
        long: side(pipsStop, { kind: "time", bars: 2 }, { kind: "time", bars: 3 }),
      }),
      path: `${PATH}.long.exit`,
      message: "long allows at most one time rule",
    },
    {
      name: "a side with two opposite_signal exits",
      value: definition({
        long: side(pipsStop, { kind: "opposite_signal" }, { kind: "opposite_signal" }),
        short: side(pipsStop),
      }),
      path: `${PATH}.long.exit`,
      message: "long allows at most one opposite_signal rule",
    },
    {
      name: "opposite_signal with no other side",
      value: definition({ short: side(pipsStop, { kind: "opposite_signal" }) }),
      path: `${PATH}.short.exit`,
      message: "opposite_signal on short requires the other side to be defined",
    },
    {
      name: "an indicator level reading rsi",
      value: definition({ long: side(pipsStop, levelOn("target", { kind: "rsi", length: 14 })) }),
      path: `${PATH}.long.exit[1].level.indicator`,
      message: "an indicator level must read a price-unit indicator",
    },
    {
      name: "an indicator level reading atr",
      value: definition({ long: side(levelOn("stop", { kind: "atr", length: 14 })) }),
      path: `${PATH}.long.exit[0].level.indicator`,
      message: "an indicator level must read a price-unit indicator",
    },
    {
      name: "iv_rank in an entry condition",
      value: definition({
        long: {
          entry: {
            kind: "compare",
            left: { kind: "indicator", indicator: { kind: "iv_rank", lookbackSessions: 20 } },
            comparator: ">",
            right: { kind: "constant", value: decimalString("50") },
          },
          exit: [pipsStop],
        },
      }),
      path: PATH,
      message: "iv_rank has no meaning for a forex pair",
    },
  ])("refuses $name at $path, with the contracts' message", ({ value, path, message }) => {
    expect(forexDefinitionError(value)).toEqual({ code: "invalid_input", path, message });
  });

  it("reports the first issue in the order the contracts report them: the long side before the short, the count rules before the levels", () => {
    const error = forexDefinitionError(
      definition({
        long: side(pipsStop, levelOn("target", { kind: "adx", length: 14 }), pipsTarget),
        short: side(),
      }),
    );
    expect(error).toMatchObject({
      path: `${PATH}.long.exit`,
      message: "long allows at most one target rule",
    });
  });
});

describe("forexDefinitionError: the schema's own bounds the engine does not trust", () => {
  it.each([
    {
      name: "a timeframe outside the forex set",
      value: definition({ long: side(pipsStop) }, "15m"),
      path: `${PATH}.timeframe`,
    },
    {
      name: "more than ten exits on a side",
      value: definition({
        long: side(
          pipsStop,
          ...Array.from(
            { length: 10 },
            () => ({ kind: "condition", condition: closeAboveOne }) as const,
          ),
        ),
      }),
      path: `${PATH}.long.exit`,
    },
    {
      name: "a time exit of zero bars",
      value: definition({ long: side(pipsStop, { kind: "time", bars: 0 }) }),
      path: `${PATH}.long.exit[1].bars`,
    },
    {
      name: "a time exit of 501 bars",
      value: definition({ long: side(pipsStop, { kind: "time", bars: 501 }) }),
      path: `${PATH}.long.exit[1].bars`,
    },
    {
      name: "a time exit of a fractional number of bars",
      value: definition({ short: side(pipsStop, { kind: "time", bars: 1.5 }) }),
      path: `${PATH}.short.exit[1].bars`,
    },
    {
      name: "a pips level of zero",
      value: definition({
        long: side({ kind: "stop", level: { kind: "pips", pips: decimalString("0") } }),
      }),
      path: `${PATH}.long.exit[0].level.pips`,
    },
    {
      name: "a pips level that is not a decimal",
      value: definition({
        long: side(
          { kind: "stop", level: { kind: "pips", pips: decimalString("1") } },
          {
            kind: "target",
            level: { kind: "pips", pips: "1e3" as never },
          },
        ),
      }),
      path: `${PATH}.long.exit[1].level.pips`,
    },
    {
      name: "an atr level with a non-positive multiple",
      value: definition({
        long: side({
          kind: "stop",
          level: { kind: "atr", length: 14, multiple: decimalString("-2") },
        }),
      }),
      path: `${PATH}.long.exit[0].level.multiple`,
    },
    {
      name: "an atr level of length zero",
      value: definition({
        long: side({
          kind: "stop",
          level: { kind: "atr", length: 0, multiple: decimalString("2") },
        }),
      }),
      path: `${PATH}.long.exit[0].level.length`,
    },
    {
      name: "an atr level of a fractional length",
      value: definition({
        long: side({
          kind: "stop",
          level: { kind: "atr", length: 2.5, multiple: decimalString("2") },
        }),
      }),
      path: `${PATH}.long.exit[0].level.length`,
    },
  ])("refuses $name at $path", ({ value, path }) => {
    expect(forexDefinitionError(value)).toMatchObject({ code: "invalid_input", path });
  });

  const entryOn = (indicator: IndicatorSpec): Condition => ({
    kind: "compare",
    left: { kind: "indicator", indicator },
    comparator: ">",
    right: { kind: "constant", value: decimalString("1") },
  });

  it.each([
    {
      name: "an entry on a bollinger band of length 1",
      value: definition({
        long: {
          entry: entryOn({ kind: "bollinger_upper", length: 1, deviations: decimalString("2") }),
          exit: [pipsStop],
        },
      }),
      path: `${PATH}.long.entry`,
    },
    {
      name: "an entry on a bollinger band of zero deviations",
      value: definition({
        short: {
          entry: entryOn({ kind: "bollinger_lower", length: 20, deviations: decimalString("0") }),
          exit: [pipsStop],
        },
      }),
      path: `${PATH}.short.entry`,
    },
    {
      name: "a condition exit on an sma of length 0",
      value: definition({
        long: side(pipsStop, { kind: "condition", condition: entryOn({ kind: "sma", length: 0 }) }),
      }),
      path: `${PATH}.long.exit[1].condition`,
    },
    {
      name: "an indicator level on an ema of a fractional length",
      value: definition({ long: side(levelOn("stop", { kind: "ema", length: 1.5 })) }),
      path: `${PATH}.long.exit[0].level.indicator`,
    },
    {
      name: "an entry on an iv_rank of one session",
      value: definition({
        long: { entry: entryOn({ kind: "iv_rank", lookbackSessions: 1 }), exit: [pipsStop] },
      }),
      path: `${PATH}.long.entry`,
    },
  ])("refuses $name below the indicator schema's minimums, at $path", ({ value, path }) => {
    expect(forexDefinitionError(value)).toMatchObject({ code: "invalid_input", path });
  });

  it("checks the bounds before the coherence, as the schema parses before it refines", () => {
    expect(
      forexDefinitionError(definition({ long: side({ kind: "time", bars: 0 }) })),
    ).toMatchObject({ path: `${PATH}.long.exit[0].bars` });
  });
});

describe("forexDefinitionError: the document's own fields and its decimal strings", () => {
  const longDecimal = (length: number): string => `1.${"0".repeat(length - 2)}`;
  const constantEntry = (value: string): Condition => ({
    kind: "compare",
    left: { kind: "price", field: "close" },
    comparator: ">",
    right: { kind: "constant", value: value as never },
  });
  const withFraction = (fraction: string): ForexStrategyDefinition => ({
    ...definition({ long: side(pipsStop) }),
    sizing: { kind: "fixed_risk", fraction: fraction as never },
  });

  it.each([
    {
      name: "an instrument other than fx_pair",
      value: { ...definition({ long: side(pipsStop) }), instrument: "stock" as never },
      path: `${PATH}.instrument`,
    },
    {
      name: "an empty name",
      value: { ...definition({ long: side(pipsStop) }), name: "" },
      path: `${PATH}.name`,
    },
    {
      name: "a name of 121 characters",
      value: { ...definition({ long: side(pipsStop) }), name: "n".repeat(121) },
      path: `${PATH}.name`,
    },
    {
      name: "a constant that is not a decimal",
      value: definition({ long: { entry: constantEntry("abc"), exit: [pipsStop] } }),
      path: `${PATH}.long.entry`,
    },
    {
      name: "a constant of 33 characters",
      value: definition({ long: { entry: constantEntry(longDecimal(33)), exit: [pipsStop] } }),
      path: `${PATH}.long.entry`,
    },
    {
      name: "a constant of 33 characters inside an `and`",
      value: definition({
        long: {
          entry: { kind: "and", conditions: [closeAboveOne, constantEntry(longDecimal(33))] },
          exit: [pipsStop],
        },
      }),
      path: `${PATH}.long.entry`,
    },
    {
      name: "an `and` seven levels deep",
      value: definition({
        long: {
          entry: Array.from({ length: 6 }).reduce<Condition>(
            (condition) => ({ kind: "and", conditions: [closeAboveOne, condition] }),
            closeAboveOne,
          ),
          exit: [pipsStop],
        },
      }),
      path: `${PATH}.long.entry`,
    },
    {
      name: "a constant of 33 characters in a condition exit",
      value: definition({
        short: side(pipsStop, { kind: "condition", condition: constantEntry(longDecimal(33)) }),
      }),
      path: `${PATH}.short.exit[1].condition`,
    },
    {
      name: "bollinger deviations of 33 characters",
      value: definition({
        long: side(
          pipsStop,
          levelOn("target", {
            kind: "bollinger_upper",
            length: 20,
            deviations: longDecimal(33) as never,
          }),
        ),
      }),
      path: `${PATH}.long.exit[1].level.indicator`,
    },
    {
      name: "pips of 33 characters",
      value: definition({
        long: side({ kind: "stop", level: { kind: "pips", pips: longDecimal(33) as never } }),
      }),
      path: `${PATH}.long.exit[0].level.pips`,
    },
    {
      name: "an atr multiple of 33 characters",
      value: definition({
        long: side({
          kind: "stop",
          level: { kind: "atr", length: 14, multiple: longDecimal(33) as never },
        }),
      }),
      path: `${PATH}.long.exit[0].level.multiple`,
    },
    {
      name: "a fraction above 1",
      value: withFraction("1.5"),
      path: `${PATH}.sizing.fraction`,
    },
    {
      name: "a fraction of 33 characters",
      value: withFraction(`0.${"1".repeat(31)}`),
      path: `${PATH}.sizing.fraction`,
    },
  ])("refuses $name at $path", ({ value, path }) => {
    expect(forexDefinitionError(value)).toMatchObject({ code: "invalid_input", path });
  });

  it("refuses a condition deeper than six levels, the contracts' MAX_CONDITION_DEPTH, and admits six", () => {
    const nested = (depth: number): Condition => {
      let condition = closeAboveOne;
      for (let level = 1; level < depth; level += 1) condition = { kind: "not", condition };
      return condition;
    };
    expect(
      forexDefinitionError(definition({ long: { entry: nested(7), exit: [pipsStop] } })),
    ).toMatchObject({ path: `${PATH}.long.entry` });
    expect(
      forexDefinitionError(definition({ long: { entry: nested(6), exit: [pipsStop] } })),
    ).toBeNull();
  });

  describe("condition nodes, counted across both sides' entries and every condition exit", () => {
    const orOf = (compares: number): Condition => ({
      kind: "or",
      conditions: Array.from({ length: compares }, () => closeAboveOne) as [
        Condition,
        ...Condition[],
      ],
    });
    // 100 + 99 nodes in the entries, plus the condition exit's.
    const withExitCondition = (exitCondition: Condition) =>
      definition({
        long: { entry: orOf(99), exit: [pipsStop] },
        short: {
          entry: orOf(98),
          exit: [{ kind: "condition", condition: exitCondition }, pipsStop],
        },
      });
    const tooMany = {
      code: "invalid_input",
      path: PATH,
      message: "a forex strategy holds at most 200 condition nodes",
    };

    it("admits 200, the contracts' MAX_FOREX_CONDITION_NODES", () => {
      expect(MAX_FOREX_CONDITION_NODES).toBe(200);
      expect(forexDefinitionError(withExitCondition(closeAboveOne))).toBeNull();
    });

    it("refuses 201", () => {
      expect(
        forexDefinitionError(withExitCondition({ kind: "not", condition: closeAboveOne })),
      ).toEqual(tooMany);
    });

    it("refuses a million-wide `or` and a 50,000-deep `not` chain without walking them", () => {
      let deep = closeAboveOne;
      for (let level = 1; level < 50_000; level += 1) deep = { kind: "not", condition: deep };
      expect(forexDefinitionError(definition({ long: { entry: deep, exit: [pipsStop] } }))).toEqual(
        tooMany,
      );
      expect(
        forexDefinitionError(definition({ long: { entry: orOf(1_000_000), exit: [pipsStop] } })),
      ).toEqual(tooMany);
    });
  });

  it("accepts decimal strings of 32 characters", () => {
    expect(
      forexDefinitionError({
        ...definition({
          long: {
            entry: constantEntry(longDecimal(32)),
            exit: [{ kind: "stop", level: { kind: "pips", pips: longDecimal(32) as never } }],
          },
        }),
        sizing: { kind: "fixed_risk", fraction: `0.${"1".repeat(30)}` as never },
      }),
    ).toBeNull();
  });

  it("checks the fraction before the coherence, as the schema reports sizing before it refines", () => {
    expect(forexDefinitionError({ ...withFraction("0"), long: side() })).toMatchObject({
      path: `${PATH}.sizing.fraction`,
    });
  });

  it("refuses an over-long name without echoing it", () => {
    const error = forexDefinitionError({
      ...definition({ long: side(pipsStop) }),
      name: "x".repeat(10_000),
    });
    expect(JSON.stringify(error).length).toBeLessThan(200);
  });

  describe("the name counts Unicode code points, as the contracts' z.string().max(120) does", () => {
    const named = (name: string) => ({ ...definition({ long: side(pipsStop) }), name });

    it.each([
      { label: "119 letters and an emoji (121 UTF-16 units)", name: `${"a".repeat(119)}😀` },
      { label: "120 emoji (240 UTF-16 units)", name: "😀".repeat(120) },
      { label: "120 lone high surrogates, one code point each", name: "\uD800".repeat(120) },
    ])("admits $label", ({ name }) => {
      expect(forexDefinitionError(named(name))).toBeNull();
    });

    it.each(["😀".repeat(121), "\uD800".repeat(121), `${"😀".repeat(119)}\uD800\uD800`])(
      "refuses 121 code points",
      (name) => {
        expect(forexDefinitionError(named(name))).toMatchObject({ path: `${PATH}.name` });
      },
    );

    it("refuses a name of 10,000,000 characters without counting it", () => {
      const started = Date.now();
      expect(forexDefinitionError(named("😀".repeat(5_000_000)))).toMatchObject({
        path: `${PATH}.name`,
      });
      expect(Date.now() - started).toBeLessThan(50);
    });
  });
});
