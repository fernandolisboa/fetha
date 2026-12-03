import { describe, expect, it } from "vitest";
import {
  forexStrategyDefinitionInputSchema,
  forexStrategyDefinitionSchema,
  MAX_FOREX_CONDITION_NODES,
  type Condition,
  type DecimalString,
  type ForexExitRule,
  type ForexSideRules,
  type ForexStrategyDefinition,
  type IndicatorSpec,
  type MinorUnits,
} from "@fetha/contracts";
import { engine, type MarketView } from "@fetha/engine";

import { forexStrategyCatalog } from "./strategy-catalog";

// ADR-0089 section 1: `forexStrategyDefinitionSchema`'s superRefine (contracts)
// and the engine's own copy of the same coherence rules are two implementations,
// because the engine imports contracts as types only. This keeps them in step,
// as `coherence-conformance.test.ts` does for B3: every fixture runs through both,
// and an incoherent one must be refused by the engine at the path and with the
// message of the first issue the schema reports, under `config.strategy.definition`.

const PREFIX = "config.strategy.definition";

const emptyView: MarketView = {
  calendar: [],
  candles: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

const decimal = (value: string) => value as DecimalString;

const closeAbove = (indicator: IndicatorSpec): Condition => ({
  kind: "compare",
  left: { kind: "price", field: "close" },
  comparator: ">",
  right: { kind: "indicator", indicator },
});

const SMA_20: IndicatorSpec = { kind: "sma", length: 20 };
const STOP: ForexExitRule = { kind: "stop", level: { kind: "pips", pips: decimal("50") } };
const ATR_STOP: ForexExitRule = {
  kind: "stop",
  level: { kind: "atr", length: 14, multiple: decimal("2") },
};
const TARGET: ForexExitRule = { kind: "target", level: { kind: "pips", pips: decimal("80") } };
const TIME: ForexExitRule = { kind: "time", bars: 10 };
const OPPOSITE: ForexExitRule = { kind: "opposite_signal" };
const levelOn = (role: "stop" | "target", indicator: IndicatorSpec): ForexExitRule => ({
  kind: role,
  level: { kind: "indicator", indicator },
});
const side = (...exit: ForexExitRule[]): ForexSideRules => ({ entry: closeAbove(SMA_20), exit });

function definition(sides: { long?: ForexSideRules; short?: ForexSideRules }) {
  return {
    instrument: "fx_pair",
    name: "conformance",
    timeframe: "D1",
    ...sides,
    sizing: { kind: "fixed_risk", fraction: decimal("0.02") },
  } as ForexStrategyDefinition;
}

const IV_RANK: IndicatorSpec = { kind: "iv_rank", lookbackSessions: 20 };

const fixtures: { name: string; definition: ForexStrategyDefinition }[] = [
  // Coherent.
  { name: "a long side with only its stop", definition: definition({ long: side(STOP) }) },
  {
    name: "a short side with one of every exit but opposite_signal",
    definition: definition({
      short: side(TIME, { kind: "condition", condition: closeAbove(SMA_20) }, TARGET, ATR_STOP),
    }),
  },
  {
    name: "both sides reversing on opposite_signal, on price-unit indicator levels",
    definition: definition({
      long: side(
        OPPOSITE,
        levelOn("stop", { kind: "donchian_low", length: 10 }),
        levelOn("target", { kind: "bollinger_upper", length: 20, deviations: decimal("2") }),
      ),
      short: side(
        OPPOSITE,
        levelOn("stop", { kind: "ema", length: 20 }),
        levelOn("target", { kind: "bollinger_lower", length: 20, deviations: decimal("2") }),
      ),
    }),
  },
  ...forexStrategyCatalog.map((entry) => ({
    name: `the catalog's ${entry.id}`,
    definition: entry.definition,
  })),

  // Neither side.
  { name: "a definition with neither side", definition: definition({}) },

  // Exactly one stop.
  { name: "a long side with no stop", definition: definition({ long: side(TARGET) }) },
  { name: "a short side with no stop", definition: definition({ short: side(TIME) }) },
  { name: "a long side with two stops", definition: definition({ long: side(STOP, ATR_STOP) }) },
  { name: "a short side with two stops", definition: definition({ short: side(STOP, STOP) }) },

  // At most one target, time and opposite_signal.
  {
    name: "a long side with two targets",
    definition: definition({ long: side(STOP, TARGET, TARGET) }),
  },
  {
    name: "a short side with two targets",
    definition: definition({ short: side(TARGET, STOP, TARGET) }),
  },
  {
    name: "a long side with two time exits",
    definition: definition({ long: side(TIME, STOP, TIME) }),
  },
  {
    name: "a short side with two time exits",
    definition: definition({ short: side(STOP, TIME, { kind: "time", bars: 3 }) }),
  },
  {
    name: "a long side with two opposite_signal exits",
    definition: definition({ long: side(OPPOSITE, OPPOSITE, STOP), short: side(STOP) }),
  },
  {
    name: "a short side with two opposite_signal exits",
    definition: definition({ long: side(STOP), short: side(STOP, OPPOSITE, OPPOSITE) }),
  },

  // opposite_signal needs the other side.
  {
    name: "opposite_signal on a long side with no short",
    definition: definition({ long: side(OPPOSITE, STOP) }),
  },
  {
    name: "opposite_signal on a short side with no long",
    definition: definition({ short: side(STOP, OPPOSITE) }),
  },

  // An indicator level reads a price-unit indicator.
  {
    name: "a long target on rsi",
    definition: definition({ long: side(STOP, levelOn("target", { kind: "rsi", length: 14 })) }),
  },
  {
    name: "a short stop on adx",
    definition: definition({ short: side(TIME, levelOn("stop", { kind: "adx", length: 14 })) }),
  },
  {
    name: "a long stop on atr as an indicator level",
    definition: definition({ long: side(levelOn("stop", { kind: "atr", length: 14 })) }),
  },
  {
    name: "a short target on iv_rank, refused as a level before as iv_rank",
    definition: definition({ short: side(STOP, levelOn("target", IV_RANK)) }),
  },

  // iv_rank has no meaning for a pair.
  {
    name: "iv_rank in a long entry",
    definition: definition({ long: { entry: closeAbove(IV_RANK), exit: [STOP] } }),
  },
  {
    name: "iv_rank in a short condition exit",
    definition: definition({
      short: side(STOP, { kind: "condition", condition: closeAbove(IV_RANK) }),
    }),
  },

  // Several issues: the first the schema reports is the one compared.
  {
    name: "a long side with two targets and opposite_signal with no short, plus an rsi level",
    definition: definition({
      long: side(OPPOSITE, STOP, TARGET, levelOn("target", { kind: "rsi", length: 14 })),
    }),
  },
  {
    name: "a long side with an adx level and a short side with no stop",
    definition: definition({
      long: side(STOP, levelOn("target", { kind: "adx", length: 14 })),
      short: side(TARGET),
    }),
  },
  {
    name: "a coherent long side, a short side with no stop, and iv_rank in the long entry",
    definition: definition({
      long: { entry: closeAbove(IV_RANK), exit: [STOP] },
      short: side(TIME),
    }),
  },
];

function prefixed(path: readonly PropertyKey[]): string {
  return (
    PREFIX +
    path
      .map((segment) =>
        typeof segment === "number" ? `[${String(segment)}]` : `.${String(segment)}`,
      )
      .join("")
  );
}

async function engineDefinitionError(value: ForexStrategyDefinition) {
  const result = await engine.runForexBacktest({
    view: emptyView,
    config: {
      strategy: { id: "conformance", definition: value },
      instrument: { pair: "EURUSD", spreadPips: decimal("1") },
      account: { currency: "USD" },
      period: { from: "2025-06-02", to: "2025-06-06" },
      initialCapital: 10_000_000 as MinorUnits,
      slippagePips: decimal("0.5"),
      walkForward: null,
    },
  });
  if (result.ok) return { result, definitionError: null };
  const { error } = result;
  const aboutDefinition =
    error.code === "invalid_input" &&
    (error.path === PREFIX || error.path.startsWith(`${PREFIX}.`));
  return { result, definitionError: aboutDefinition ? error : null };
}

describe("forex coherence conformance: contracts vs engine (ADR-0089 section 1)", () => {
  it("covers coherent and incoherent definitions alike", () => {
    const outcomes = fixtures.map(
      ({ definition: value }) => forexStrategyDefinitionSchema.safeParse(value).success,
    );
    expect(outcomes.filter(Boolean).length).toBeGreaterThanOrEqual(6);
    expect(outcomes.filter((ok) => !ok).length).toBeGreaterThanOrEqual(20);
  });

  it.each(fixtures)("$name: contracts and engine agree", async ({ definition: value }) => {
    const contracts = forexStrategyDefinitionSchema.safeParse(value);
    const { result, definitionError } = await engineDefinitionError(value);

    if (contracts.success) {
      expect(definitionError).toBeNull();
      // Past the definition check, the empty view is what the run refuses.
      expect(result.ok).toBe(false);
      return;
    }
    const [first] = contracts.error.issues;
    expect(first?.code).toBe("custom");
    expect(definitionError).toEqual({
      code: "invalid_input",
      path: prefixed(first?.path ?? []),
      message: first?.message,
    });
  });
});

// The schema's own bounds, which the engine does not trust either. Contracts and engine both
// refuse; the messages are each side's own, and the paths agree up to a prefix: a bound inside a
// condition is reported at the condition by the engine, and a write-edge refine at the document
// by the schema.
// `accepted` marks a fixture at a bound that both sides must admit; every other one both refuse.
const boundFixtures: { name: string; definition: ForexStrategyDefinition; accepted?: true }[] = [
  {
    name: "an indicator of length 0 inside an entry condition",
    definition: definition({
      long: { entry: closeAbove({ kind: "sma", length: 0 }), exit: [STOP] },
    }),
  },
  {
    name: "a time exit of 0 bars",
    definition: definition({ long: side(STOP, { kind: "time", bars: 0 }) }),
  },
  {
    name: "an atr multiple of 0",
    definition: definition({
      short: side({ kind: "stop", level: { kind: "atr", length: 14, multiple: decimal("0") } }),
    }),
  },
  {
    name: "a pips level of 33 characters",
    definition: definition({
      long: side({ kind: "stop", level: { kind: "pips", pips: decimal(`1.${"0".repeat(31)}`) } }),
    }),
  },
  {
    name: "an empty name",
    definition: { ...definition({ long: side(STOP) }), name: "" },
  },
  {
    name: "a name of 119 letters and an emoji: 120 code points in 121 UTF-16 units",
    definition: { ...definition({ long: side(STOP) }), name: `${"a".repeat(119)}😀` },
    accepted: true,
  },
  {
    name: "a name of 120 emoji: 120 code points in 240 UTF-16 units",
    definition: { ...definition({ long: side(STOP) }), name: "😀".repeat(120) },
    accepted: true,
  },
  {
    name: "a name of 121 emoji: 121 code points",
    definition: { ...definition({ long: side(STOP) }), name: "😀".repeat(121) },
  },
  {
    name: `an \`or\` of ${String(MAX_FOREX_CONDITION_NODES)} compares, one node over the cap`,
    definition: definition({
      long: {
        entry: {
          kind: "or",
          conditions: Array.from({ length: MAX_FOREX_CONDITION_NODES }, () =>
            closeAbove({ kind: "sma", length: 5 }),
          ) as [Condition, ...Condition[]],
        },
        exit: [STOP],
      },
    }),
  },
];

describe("forex bound conformance: contracts and engine refuse or admit together (ADR-0089 section 1)", () => {
  it.each(boundFixtures)("$name", async ({ definition: value, accepted }) => {
    const contracts = forexStrategyDefinitionInputSchema.safeParse(value);
    const { definitionError } = await engineDefinitionError(value);

    if (accepted) {
      expect(contracts.success).toBe(true);
      expect(definitionError).toBeNull();
      return;
    }
    expect(contracts.success).toBe(false);
    expect(definitionError).not.toBeNull();
    const schemaPath = prefixed(contracts.error?.issues[0]?.path ?? []);
    const enginePath = definitionError?.path ?? "";
    expect(schemaPath.startsWith(enginePath) || enginePath.startsWith(schemaPath)).toBe(true);
  });
});
