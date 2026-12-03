import { describe, expect, it } from "vitest";
import type { Condition } from "./condition";
import {
  forexStrategyCatalogEntrySchema,
  forexStrategyCatalogSchema,
  forexStrategyDefinitionInputSchema,
  forexStrategyDefinitionSchema,
  MAX_FOREX_CONDITION_NODES,
  type ForexExitRule,
  type ForexStrategyDefinition,
} from "./forex-strategy";
import { MAX_INDICATOR_LENGTH } from "./indicator-spec";
import type { DecimalString } from "./scalars";

function decimal(value: string): DecimalString {
  return value as DecimalString;
}

function smaAboveClose(length: number): Condition {
  return {
    kind: "compare",
    left: { kind: "indicator", indicator: { kind: "sma", length } },
    comparator: ">",
    right: { kind: "price", field: "close" },
  };
}

function atrStop(length = 20, multiple = "2"): ForexExitRule {
  return { kind: "stop", level: { kind: "atr", length, multiple: decimal(multiple) } };
}

function baseDefinition(overrides: Partial<ForexStrategyDefinition> = {}): ForexStrategyDefinition {
  return {
    instrument: "fx_pair",
    name: "Cruzamento de médias",
    timeframe: "D1",
    long: { entry: smaAboveClose(50), exit: [atrStop()] },
    short: {
      entry: {
        kind: "compare",
        left: { kind: "indicator", indicator: { kind: "sma", length: 50 } },
        comparator: "<",
        right: { kind: "price", field: "close" },
      },
      exit: [atrStop()],
    },
    sizing: { kind: "fixed_risk", fraction: decimal("0.02") },
    ...overrides,
  };
}

describe("forexStrategyDefinitionSchema", () => {
  it("accepts a long-only definition with exactly one stop", () => {
    const definition = baseDefinition({ short: undefined });
    expect(forexStrategyDefinitionSchema.safeParse(definition).success).toBe(true);
  });

  it("accepts a long and short definition", () => {
    expect(forexStrategyDefinitionSchema.safeParse(baseDefinition()).success).toBe(true);
  });

  it("refuses a definition with neither long nor short", () => {
    const result = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({ long: undefined, short: undefined }),
    );
    expect(result.success).toBe(false);
  });

  it("requires exactly one stop per side", () => {
    const noStop = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({ short: undefined, long: { entry: smaAboveClose(50), exit: [] } }),
    );
    expect(noStop.success).toBe(false);

    const twoStops = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: { entry: smaAboveClose(50), exit: [atrStop(), atrStop(10, "1")] },
      }),
    );
    expect(twoStops.success).toBe(false);
  });

  it("allows at most one target, one time and one opposite_signal rule", () => {
    const twoTargets = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: {
          entry: smaAboveClose(50),
          exit: [
            atrStop(),
            { kind: "target", level: { kind: "pips", pips: decimal("50") } },
            { kind: "target", level: { kind: "pips", pips: decimal("80") } },
          ],
        },
      }),
    );
    expect(twoTargets.success).toBe(false);

    const twoTimeRules = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: {
          entry: smaAboveClose(50),
          exit: [atrStop(), { kind: "time", bars: 5 }, { kind: "time", bars: 10 }],
        },
      }),
    );
    expect(twoTimeRules.success).toBe(false);

    const twoOppositeSignals = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({
        long: {
          entry: smaAboveClose(50),
          exit: [atrStop(), { kind: "opposite_signal" }, { kind: "opposite_signal" }],
        },
      }),
    );
    expect(twoOppositeSignals.success).toBe(false);
  });

  it("refuses opposite_signal on a side when the other side is not defined", () => {
    const result = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: { entry: smaAboveClose(50), exit: [atrStop(), { kind: "opposite_signal" }] },
      }),
    );
    expect(result.success).toBe(false);
  });

  it("accepts an indicator level reading a price-unit indicator", () => {
    const result = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: {
          entry: smaAboveClose(50),
          exit: [
            atrStop(),
            {
              kind: "target",
              level: { kind: "indicator", indicator: { kind: "sma", length: 20 } },
            },
          ],
        },
      }),
    );
    expect(result.success).toBe(true);
  });

  it.each(["rsi", "adx", "atr"] as const)("refuses an indicator level reading %s", (kind) => {
    const indicator = kind === "atr" ? { kind, length: 20 } : { kind, length: 14 };
    const result = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: {
          entry: smaAboveClose(50),
          exit: [atrStop(), { kind: "target", level: { kind: "indicator", indicator } }],
        },
      }),
    );
    expect(result.success).toBe(false);
  });

  it("refuses iv_rank anywhere, including inside an entry condition", () => {
    const result = forexStrategyDefinitionSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: {
          entry: {
            kind: "compare",
            left: { kind: "indicator", indicator: { kind: "iv_rank", lookbackSessions: 252 } },
            comparator: ">",
            right: { kind: "constant", value: decimal("50") },
          },
          exit: [atrStop()],
        },
      }),
    );
    expect(result.success).toBe(false);
  });

  it("refuses a B3 exit kind inside a forex exit rule", () => {
    const result = forexStrategyDefinitionSchema.safeParse({
      ...baseDefinition(),
      short: undefined,
      long: {
        entry: smaAboveClose(50),
        exit: [atrStop(), { kind: "profit_target", fractionOfPremium: decimal("0.5") }],
      },
    });
    expect(result.success).toBe(false);
  });

  it("refuses fixed_fractional sizing", () => {
    const result = forexStrategyDefinitionSchema.safeParse({
      ...baseDefinition(),
      sizing: { kind: "fixed_fractional", fraction: decimal("0.1") },
    });
    expect(result.success).toBe(false);
  });

  it("refuses an option leg on an fx_pair", () => {
    const result = forexStrategyDefinitionSchema.safeParse({
      ...baseDefinition(),
      structureId: "stock",
    });
    expect(result.success).toBe(false);
  });

  it("refuses a B3-shaped definition at the instrument field", () => {
    const result = forexStrategyDefinitionSchema.safeParse({
      name: "Estratégia B3",
      timeframe: "D1",
      entry: smaAboveClose(50),
      structureId: "stock",
      strikes: [],
      sizing: { kind: "fixed_fractional", fraction: decimal("0.1") },
      exit: [],
      adjustments: [],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === "instrument")).toBe(true);
    }
  });

  it("keeps the order of exit exactly as written", () => {
    const exit: ForexExitRule[] = [
      {
        kind: "condition",
        condition: {
          kind: "compare",
          left: { kind: "price", field: "close" },
          comparator: "<",
          right: { kind: "indicator", indicator: { kind: "donchian_low", length: 10 } },
        },
      },
      { kind: "time", bars: 5 },
      atrStop(),
    ];
    const definition = baseDefinition({
      short: undefined,
      long: { entry: smaAboveClose(50), exit },
    });
    const parsed = forexStrategyDefinitionSchema.parse(definition);
    expect(parsed.long?.exit.map((rule) => rule.kind)).toEqual(["condition", "time", "stop"]);
  });
});

describe("forexStrategyDefinitionInputSchema", () => {
  it("refuses an indicator length over the write-edge bound", () => {
    const result = forexStrategyDefinitionInputSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: {
          entry: smaAboveClose(MAX_INDICATOR_LENGTH + 1),
          exit: [atrStop()],
        },
      }),
    );
    expect(result.success).toBe(false);
  });

  it("refuses an atr level length over the write-edge bound", () => {
    const result = forexStrategyDefinitionInputSchema.safeParse(
      baseDefinition({
        short: undefined,
        long: { entry: smaAboveClose(50), exit: [atrStop(MAX_INDICATOR_LENGTH + 1)] },
      }),
    );
    expect(result.success).toBe(false);
  });

  it("accepts a definition within bounds", () => {
    expect(forexStrategyDefinitionInputSchema.safeParse(baseDefinition()).success).toBe(true);
  });

  const longDecimal = (length: number): DecimalString => decimal(`1.${"0".repeat(length - 2)}`);
  const closeAboveConstant = (value: DecimalString): Condition => ({
    kind: "compare",
    left: { kind: "price", field: "close" },
    comparator: ">",
    right: { kind: "constant", value },
  });

  it.each([
    {
      name: "a condition constant",
      definition: baseDefinition({
        short: undefined,
        long: { entry: closeAboveConstant(longDecimal(33)), exit: [atrStop()] },
      }),
    },
    {
      name: "bollinger deviations",
      definition: baseDefinition({
        short: undefined,
        long: {
          entry: {
            kind: "compare",
            left: { kind: "price", field: "close" },
            comparator: ">",
            right: {
              kind: "indicator",
              indicator: { kind: "bollinger_upper", length: 20, deviations: longDecimal(33) },
            },
          },
          exit: [atrStop()],
        },
      }),
    },
    {
      name: "a pips level",
      definition: baseDefinition({
        short: undefined,
        long: {
          entry: smaAboveClose(50),
          exit: [{ kind: "stop", level: { kind: "pips", pips: longDecimal(33) } }],
        },
      }),
    },
    {
      name: "an atr multiple",
      definition: baseDefinition({
        short: undefined,
        long: { entry: smaAboveClose(50), exit: [atrStop(20, longDecimal(33))] },
      }),
    },
    {
      name: "the sizing fraction",
      definition: baseDefinition({
        sizing: { kind: "fixed_risk", fraction: decimal(`0.${"1".repeat(31)}`) },
      }),
    },
  ])("refuses $name of 33 characters at the write edge, and still reads it", ({ definition }) => {
    expect(forexStrategyDefinitionSchema.safeParse(definition).success).toBe(true);
    expect(forexStrategyDefinitionInputSchema.safeParse(definition).success).toBe(false);
  });

  it("accepts decimal strings of 32 characters", () => {
    const definition = baseDefinition({
      short: undefined,
      long: {
        entry: closeAboveConstant(longDecimal(32)),
        exit: [atrStop(20, longDecimal(32))],
      },
      sizing: { kind: "fixed_risk", fraction: decimal(`0.${"1".repeat(30)}`) },
    });
    expect(forexStrategyDefinitionInputSchema.safeParse(definition).success).toBe(true);
  });

  describe("condition nodes, counted across both sides' entries and every condition exit", () => {
    // `or` of `compares` compares: 1 + compares nodes.
    const orOf = (compares: number): Condition => ({
      kind: "or",
      conditions: Array.from({ length: compares }, () => smaAboveClose(20)) as [
        Condition,
        ...Condition[],
      ],
    });
    const withExitCondition = (exitCondition: Condition) =>
      baseDefinition({
        long: { entry: orOf(99), exit: [atrStop()] },
        short: {
          entry: orOf(98),
          exit: [{ kind: "condition", condition: exitCondition }, atrStop()],
        },
      });

    it(`admits ${String(MAX_FOREX_CONDITION_NODES)} nodes`, () => {
      expect(MAX_FOREX_CONDITION_NODES).toBe(200);
      const definition = withExitCondition(smaAboveClose(10));
      expect(forexStrategyDefinitionInputSchema.safeParse(definition).success).toBe(true);
    });

    it("refuses one node more at the write edge, and still reads it", () => {
      const definition = withExitCondition({ kind: "not", condition: smaAboveClose(10) });
      expect(forexStrategyDefinitionSchema.safeParse(definition).success).toBe(true);
      const parsed = forexStrategyDefinitionInputSchema.safeParse(definition);
      expect(parsed.error?.issues.map((issue) => issue.message)).toEqual([
        "a forex strategy holds at most 200 condition nodes",
      ]);
    });
  });

  it("keeps a stored definition over bounds readable by the plain schema", () => {
    const oversized = baseDefinition({
      short: undefined,
      long: { entry: smaAboveClose(50), exit: [atrStop(MAX_INDICATOR_LENGTH + 1)] },
    });
    expect(forexStrategyDefinitionSchema.safeParse(oversized).success).toBe(true);
    expect(forexStrategyDefinitionInputSchema.safeParse(oversized).success).toBe(false);
  });
});

const reference = {
  title: "The Original Turtle Trading Rules",
  url: "https://www.tradingblox.com/originalturtles/originalturtlerules.pdf",
  section: "chapter 4, System 1",
  readOn: "2026-12-03",
};

function catalogEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: "fx-trend-sma-50-200",
    definition: baseDefinition(),
    evidence: "documented",
    references: [reference],
    notes: "Always positioned; re-enters at the next open if the averages still agree.",
    ...overrides,
  };
}

describe("forexStrategyCatalogEntrySchema", () => {
  it("accepts an entry with a documented https reference", () => {
    expect(forexStrategyCatalogEntrySchema.safeParse(catalogEntry()).success).toBe(true);
  });

  it("refuses a reference URL that is not https", () => {
    const result = forexStrategyCatalogEntrySchema.safeParse(
      catalogEntry({ references: [{ ...reference, url: "http://example.com" }] }),
    );
    expect(result.success).toBe(false);
  });

  it("refuses a javascript: reference URL", () => {
    const result = forexStrategyCatalogEntrySchema.safeParse(
      catalogEntry({ references: [{ ...reference, url: "javascript:alert(1)" }] }),
    );
    expect(result.success).toBe(false);
  });

  it.each([
    "https:example.com",
    "HTTPS://example.com",
    "https:///x",
    "https://user:pw@example.com",
    "https://@example.com",
  ])("refuses the reference URL %s", (url) => {
    const result = forexStrategyCatalogEntrySchema.safeParse(
      catalogEntry({ references: [{ ...reference, url }] }),
    );
    expect(result.success).toBe(false);
  });

  it.each([
    "https://www.tradingblox.com/originalturtles/originalturtlerules.pdf",
    "https://w4.stern.nyu.edu/facdir/lpederse/papers/TimeSeriesMomentum.pdf",
    "https://chartschool.stockcharts.com/",
    "https://www.bollingerbands.com/bollinger-band-rules",
  ])("accepts the catalog's reference URL %s", (url) => {
    const result = forexStrategyCatalogEntrySchema.safeParse(
      catalogEntry({ references: [{ ...reference, url }] }),
    );
    expect(result.success).toBe(true);
  });

  it("accepts a reference with no URL", () => {
    const withoutUrl = {
      title: reference.title,
      section: reference.section,
      readOn: reference.readOn,
    };
    expect(
      forexStrategyCatalogEntrySchema.safeParse(catalogEntry({ references: [withoutUrl] })).success,
    ).toBe(true);
  });

  it("refuses an entry with an incoherent definition", () => {
    const result = forexStrategyCatalogEntrySchema.safeParse(
      catalogEntry({ definition: baseDefinition({ long: undefined, short: undefined }) }),
    );
    expect(result.success).toBe(false);
  });
});

describe("forexStrategyCatalogSchema", () => {
  it("accepts a catalog with unique ids", () => {
    expect(forexStrategyCatalogSchema.safeParse([catalogEntry()]).success).toBe(true);
  });

  it("refuses two entries with the same id", () => {
    expect(forexStrategyCatalogSchema.safeParse([catalogEntry(), catalogEntry()]).success).toBe(
      false,
    );
  });

  it("refuses an empty catalog", () => {
    expect(forexStrategyCatalogSchema.safeParse([]).success).toBe(false);
  });
});
