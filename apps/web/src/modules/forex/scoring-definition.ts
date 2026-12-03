import type {
  Condition,
  DecimalString,
  ForexExitRule,
  ForexStrategyDefinition,
} from "@fetha/contracts";

export type ForexStrategySide = "long" | "short";

// The four prices of the signal bar as the view being scored holds them (docs/adr/0090 section 9,
// step 2): a cached hour can be rewritten, so the pin is built from whatever the cache shows at
// scoring time, never from the prices stored with the idea.
export type SignalBarPin = {
  open: DecimalString;
  high: DecimalString;
  low: DecimalString;
  close: DecimalString;
};

const DEFAULT_TIME_LIMIT_BARS = 20;

function priceEquals(field: "open" | "high" | "low" | "close", value: DecimalString): Condition {
  return {
    kind: "compare",
    left: { kind: "price", field },
    comparator: "==",
    right: { kind: "constant", value },
  };
}

function pinCondition(pin: SignalBarPin): Condition {
  return {
    kind: "and",
    conditions: [
      priceEquals("open", pin.open),
      priceEquals("high", pin.high),
      priceEquals("low", pin.low),
      priceEquals("close", pin.close),
    ],
  };
}

// docs/adr/0090 section 9, steps 1-5: an idea's own `runForexBacktest` definition, derived from
// its stored definition. Only the idea's side survives; its entry becomes a pin to the signal
// bar; `opposite_signal` becomes the other side's entry condition in the same exit position (the
// other side itself is dropped, so the reversal opposite_signal implies is removed with it); the
// side's own `time` exit is kept, or a 20-bar one is appended; the sizing fraction is the idea's
// stored one.
export function scoringDefinition(
  definition: ForexStrategyDefinition,
  side: ForexStrategySide,
  pin: SignalBarPin,
  fraction: DecimalString,
): ForexStrategyDefinition {
  const kept = definition[side];
  if (kept === undefined) {
    throw new Error(`scoringDefinition: the idea's side (${side}) is not defined`);
  }
  const otherSide = side === "long" ? "short" : "long";
  const otherEntry = definition[otherSide]?.entry;

  const exit: ForexExitRule[] = kept.exit.map((rule): ForexExitRule => {
    if (rule.kind !== "opposite_signal") return rule;
    if (otherEntry === undefined) {
      throw new Error("scoringDefinition: opposite_signal requires the other side's entry");
    }
    return { kind: "condition", condition: otherEntry };
  });
  if (!exit.some((rule) => rule.kind === "time")) {
    exit.push({ kind: "time", bars: DEFAULT_TIME_LIMIT_BARS });
  }

  return {
    instrument: "fx_pair",
    name: definition.name,
    timeframe: definition.timeframe,
    [side]: { entry: pinCondition(pin), exit },
    sizing: { kind: "fixed_risk", fraction },
  };
}
