import { describe, expect, it } from "vitest";
import type {
  Condition,
  ForexExitRule,
  ForexSideRules,
  ForexStrategyDefinition,
  IndicatorSpec,
} from "@fetha/contracts";
import { decimalString } from "../../test/support";
import { forexDefinitionError } from "./forex-definition";

const closeAbove: Condition = {
  kind: "compare",
  left: { kind: "price", field: "close" },
  comparator: ">",
  right: { kind: "constant", value: decimalString("1") },
};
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
const side = (...exit: ForexExitRule[]): ForexSideRules => ({ entry: closeAbove, exit });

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
      { kind: "condition", condition: closeAbove },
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
            () => ({ kind: "condition", condition: closeAbove }) as const,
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
